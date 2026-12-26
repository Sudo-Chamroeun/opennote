use serde::Serialize;
use std::fs::{self, File};
use std::io;
use std::path::{Path, PathBuf};
use std::process::Command;

const ALLOWED_REPO_PREFIX: &str = "https://github.com/Sudo-Chamroeun/opennote/";

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateDownloadResult {
    pub saved_path: String,
    pub launched: bool,
    pub message: String,
}

pub fn is_allowed_release_url(url: &str) -> bool {
    let trimmed = url.trim();
    if !trimmed.starts_with("https://") {
        return false;
    }
    trimmed.starts_with(ALLOWED_REPO_PREFIX)
        || trimmed.starts_with("https://objects.githubusercontent.com/")
        || trimmed.starts_with("https://release-assets.githubusercontent.com/")
        || trimmed.starts_with("https://github-releases.githubusercontent.com/")
}

pub fn sanitize_installer_filename(raw: &str) -> Result<String, String> {
    let base = Path::new(raw)
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or("")
        .trim();

    if base.is_empty() || base.contains("..") || base.contains('/') || base.contains('\\') {
        return Err("Invalid update file name".to_string());
    }

    let safe: String = base
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | '_' | '+'))
        .collect();

    let lower = safe.to_ascii_lowercase();
    let valid_ext = lower.ends_with(".exe")
        || lower.ends_with(".msi")
        || lower.ends_with(".appimage")
        || lower.ends_with(".deb")
        || lower.ends_with(".tar.gz")
        || lower.ends_with(".zip");

    if safe.is_empty() || !valid_ext {
        return Err(format!("Unsupported installer file type: {raw}"));
    }

    Ok(safe)
}

pub fn download_and_launch_update(
    url: &str,
    file_name: &str,
    updates_dir: &Path,
) -> Result<UpdateDownloadResult, String> {
    if !is_allowed_release_url(url) {
        return Err("Update URL is not from the official opennote GitHub repository".to_string());
    }

    let safe_name = sanitize_installer_filename(file_name)?;
    fs::create_dir_all(updates_dir)
        .map_err(|e| format!("Failed to create updates directory: {e}"))?;

    let final_path: PathBuf = updates_dir.join(&safe_name);
    let part_path: PathBuf = updates_dir.join(format!("{safe_name}.part"));

    let response = ureq::get(url)
        .set("User-Agent", concat!("opennote-desktop/", env!("CARGO_PKG_VERSION")))
        .call()
        .map_err(|e| format!("Failed to download update: {e}"))?;

    {
        let mut reader = response.into_reader();
        let mut out = File::create(&part_path)
            .map_err(|e| format!("Failed to create temporary update file: {e}"))?;
        io::copy(&mut reader, &mut out)
            .map_err(|e| format!("Failed while writing downloaded installer: {e}"))?;
    }

    if final_path.exists() {
        let _ = fs::remove_file(&final_path);
    }
    fs::rename(&part_path, &final_path)
        .map_err(|e| format!("Failed to finalize update file: {e}"))?;

    #[cfg(unix)]
    {
        if safe_name.to_ascii_lowercase().ends_with(".appimage") {
            use std::os::unix::fs::PermissionsExt;
            if let Ok(meta) = fs::metadata(&final_path) {
                let mut perms = meta.permissions();
                perms.set_mode(0o755);
                let _ = fs::set_permissions(&final_path, perms);
            }
        }
    }

    let saved_str = final_path.to_string_lossy().to_string();
    let (launched, message) = launch_installer_for_os(&final_path, &safe_name);

    Ok(UpdateDownloadResult {
        saved_path: saved_str,
        launched,
        message,
    })
}

fn launch_installer_for_os(path: &Path, file_name: &str) -> (bool, String) {
    let lower = file_name.to_ascii_lowercase();

    #[cfg(target_os = "windows")]
    {
        let res = if lower.ends_with(".msi") {
            Command::new("msiexec").arg("/i").arg(path).spawn()
        } else {
            Command::new("cmd")
                .args(["/C", "start", ""])
                .arg(path)
                .spawn()
        };
        return match res {
            Ok(_) => (
                true,
                "Installer downloaded and launched. Follow the Windows setup wizard to complete the update.".to_string(),
            ),
            Err(e) => (
                false,
                format!("Downloaded to {}, but could not launch automatically ({e}). Run it manually.", path.display()),
            ),
        };
    }

    #[cfg(target_os = "linux")]
    {
        if lower.ends_with(".deb") {
            let res = Command::new("xdg-open").arg(path).spawn();
            if res.is_ok() {
                return (
                    true,
                    format!("Downloaded {} and opened with your package installer.", file_name),
                );
            }
        }
        let target_dir = path.parent().unwrap_or(path);
        let opened = Command::new("xdg-open").arg(target_dir).spawn().is_ok();
        let msg = if lower.ends_with(".appimage") {
            format!(
                "Downloaded executable AppImage to {}. Replace your existing AppImage or launch it directly.",
                path.display()
            )
        } else {
            format!("Downloaded update to {}.", path.display())
        };
        return (opened, msg);
    }

    #[cfg(not(any(target_os = "windows", target_os = "linux")))]
    {
        let _ = lower;
        let target_dir = path.parent().unwrap_or(path);
        let opened = Command::new("open").arg(target_dir).spawn().is_ok();
        (opened, format!("Downloaded update to {}.", path.display()))
    }
}

pub fn open_external_release_url(url: &str) -> Result<(), String> {
    if !is_allowed_release_url(url) {
        return Err("Only official opennote GitHub release URLs can be opened".to_string());
    }

    #[cfg(target_os = "windows")]
    let status = Command::new("cmd").args(["/C", "start", "", url]).spawn();

    #[cfg(target_os = "linux")]
    let status = Command::new("xdg-open").arg(url).spawn();

    #[cfg(target_os = "macos")]
    let status = Command::new("open").arg(url).spawn();

    status
        .map(|_| ())
        .map_err(|e| format!("Failed to open browser URL: {e}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn validates_official_release_urls_only() {
        assert!(is_allowed_release_url(
            "https://github.com/Sudo-Chamroeun/opennote/releases/download/v0.0.6/opennote_0.0.6_x64-setup.exe"
        ));
        assert!(is_allowed_release_url(
            "https://objects.githubusercontent.com/github-production-release-asset-123/test.AppImage"
        ));
        assert!(!is_allowed_release_url("http://github.com/Sudo-Chamroeun/opennote/releases"));
        assert!(!is_allowed_release_url("https://evil.example.com/opennote.exe"));
    }

    #[test]
    fn sanitizes_installer_filenames_safely() {
        assert_eq!(
            sanitize_installer_filename("opennote_0.0.6_x64-setup.exe").unwrap(),
            "opennote_0.0.6_x64-setup.exe"
        );
        assert_eq!(
            sanitize_installer_filename("opennote_0.0.6_amd64.AppImage").unwrap(),
            "opennote_0.0.6_amd64.AppImage"
        );
        assert_eq!(
            sanitize_installer_filename("opennote_0.0.6_amd64.deb").unwrap(),
            "opennote_0.0.6_amd64.deb"
        );
        assert!(sanitize_installer_filename("../evil.sh").is_err());
        assert!(sanitize_installer_filename("malware.bat").is_err());
    }
}
