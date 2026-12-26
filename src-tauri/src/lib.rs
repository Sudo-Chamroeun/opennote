mod local_db;
mod updater;

use local_db::{LocalVaultDb, VaultLoadPayload};
use serde::Serialize;
use serde_json::Value;
use tauri::{Manager, State};
use updater::UpdateDownloadResult;

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct DesktopInfo {
    platform: String,
    version: String,
    data_dir: String,
}

#[tauri::command]
fn vault_load(db: State<'_, LocalVaultDb>, scope_key: String) -> Result<VaultLoadPayload, String> {
    db.load_vault(&scope_key)
}

#[tauri::command]
fn vault_save_batch(
    db: State<'_, LocalVaultDb>,
    scope_key: String,
    notes: Vec<Value>,
    folders: Vec<Value>,
    sync_meta: Value,
) -> Result<(), String> {
    db.save_batch(&scope_key, &notes, &folders, &sync_meta)
}

#[tauri::command]
fn vault_upsert_note(
    db: State<'_, LocalVaultDb>,
    scope_key: String,
    note: Value,
    sync_meta: Value,
) -> Result<(), String> {
    db.upsert_note(&scope_key, &note, &sync_meta)
}

#[tauri::command]
fn vault_upsert_folder(
    db: State<'_, LocalVaultDb>,
    scope_key: String,
    folder: Value,
    sync_meta: Value,
) -> Result<(), String> {
    db.upsert_folder(&scope_key, &folder, &sync_meta)
}

#[tauri::command]
fn kv_get(db: State<'_, LocalVaultDb>, key: String) -> Result<Option<String>, String> {
    db.kv_get(&key)
}

#[tauri::command]
fn kv_set(db: State<'_, LocalVaultDb>, key: String, value: String) -> Result<(), String> {
    db.kv_set(&key, &value)
}

#[tauri::command]
fn kv_delete(db: State<'_, LocalVaultDb>, key: String) -> Result<(), String> {
    db.kv_delete(&key)
}

#[tauri::command]
fn get_desktop_info(db: State<'_, LocalVaultDb>) -> DesktopInfo {
    DesktopInfo {
        platform: std::env::consts::OS.to_string(),
        version: env!("CARGO_PKG_VERSION").to_string(),
        data_dir: db.data_dir_string(),
    }
}

#[tauri::command]
async fn download_and_launch_update(
    app: tauri::AppHandle,
    url: String,
    file_name: String,
) -> Result<UpdateDownloadResult, String> {
    let base_dir = app
        .path()
        .download_dir()
        .or_else(|_| app.path().app_cache_dir())
        .map_err(|e| format!("Unable to resolve download directory: {e}"))?;
    let updates_dir = base_dir.join("opennote-updates");

    tauri::async_runtime::spawn_blocking(move || {
        updater::download_and_launch_update(&url, &file_name, &updates_dir)
    })
    .await
    .map_err(|e| format!("Update task failed: {e}"))?
}

#[tauri::command]
fn open_release_url(url: String) -> Result<(), String> {
    updater::open_external_release_url(&url)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_shell::init())
        .setup(|app| {
            let app_data_dir = app
                .path()
                .app_data_dir()
                .map_err(|e| format!("Unable to resolve app data dir: {e}"))?;
            let db = LocalVaultDb::open_in_dir(&app_data_dir)?;
            app.manage(db);
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            vault_load,
            vault_save_batch,
            vault_upsert_note,
            vault_upsert_folder,
            kv_get,
            kv_set,
            kv_delete,
            get_desktop_info,
            download_and_launch_update,
            open_release_url,
        ])
        .run(tauri::generate_context!())
        .expect("error while running opennote desktop");
}
