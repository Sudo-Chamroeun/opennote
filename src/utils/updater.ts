import { getDesktopRuntimeInfo, invokeDesktop, isTauriDesktop } from './platform';

export const APP_VERSION = '0.0.5';
export const GITHUB_REPO = 'Sudo-Chamroeun/opennote';
export const RELEASES_PAGE_URL = `https://github.com/${GITHUB_REPO}/releases`;
export const LATEST_RELEASE_API_URL = `https://api.github.com/repos/${GITHUB_REPO}/releases/latest`;

export type AppPlatform = 'windows' | 'linux' | 'macos' | 'web';

export interface ReleaseAssetInfo {
  name: string;
  size: number;
  downloadUrl: string;
  platform: 'windows' | 'linux' | 'other';
  kind: 'exe' | 'msi' | 'appimage' | 'deb' | 'other';
}

export interface UpdateCheckResult {
  currentVersion: string;
  latestVersion: string;
  updateAvailable: boolean;
  platform: AppPlatform;
  releaseUrl: string;
  releaseName: string;
  releaseNotes: string;
  publishedAt: string | null;
  primaryAsset: ReleaseAssetInfo | null;
  alternateAssets: ReleaseAssetInfo[];
  checkedAt: number;
  error?: string;
}

export interface UpdateInstallResult {
  savedPath?: string;
  launched: boolean;
  message: string;
}

function parseSemver(raw: string): [number, number, number, string] {
  const clean = raw.trim().replace(/^v/i, '');
  const [core, pre = ''] = clean.split('-', 2);
  const parts = core.split('.').map((n) => {
    const parsed = Number.parseInt(n, 10);
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
  });
  return [parts[0] ?? 0, parts[1] ?? 0, parts[2] ?? 0, pre];
}

export function compareSemver(a: string, b: string): number {
  const [aMaj, aMin, aPat, aPre] = parseSemver(a);
  const [bMaj, bMin, bPat, bPre] = parseSemver(b);
  if (aMaj !== bMaj) return aMaj > bMaj ? 1 : -1;
  if (aMin !== bMin) return aMin > bMin ? 1 : -1;
  if (aPat !== bPat) return aPat > bPat ? 1 : -1;
  if (aPre === bPre) return 0;
  // Release version is newer than pre-release of the same major.minor.patch
  if (!aPre && bPre) return 1;
  if (aPre && !bPre) return -1;
  return aPre.localeCompare(bPre);
}

export function isNewerVersion(currentVersion: string, latestVersion: string): boolean {
  return compareSemver(latestVersion, currentVersion) > 0;
}

export function classifyReleaseAsset(raw: {
  name: string;
  size?: number;
  browser_download_url?: string;
  downloadUrl?: string;
}): ReleaseAssetInfo {
  const name = raw.name || '';
  const lower = name.toLowerCase();
  const downloadUrl = raw.browser_download_url ?? raw.downloadUrl ?? '';
  const size = typeof raw.size === 'number' ? raw.size : 0;

  if (lower.endsWith('.exe')) {
    return { name, size, downloadUrl, platform: 'windows', kind: 'exe' };
  }
  if (lower.endsWith('.msi')) {
    return { name, size, downloadUrl, platform: 'windows', kind: 'msi' };
  }
  if (lower.endsWith('.appimage')) {
    return { name, size, downloadUrl, platform: 'linux', kind: 'appimage' };
  }
  if (lower.endsWith('.deb')) {
    return { name, size, downloadUrl, platform: 'linux', kind: 'deb' };
  }
  return { name, size, downloadUrl, platform: 'other', kind: 'other' };
}

export function pickPlatformAssets(
  assets: ReleaseAssetInfo[],
  platform: AppPlatform,
): { primary: ReleaseAssetInfo | null; alternates: ReleaseAssetInfo[] } {
  const downloadable = assets.filter((a) => Boolean(a.downloadUrl));
  if (platform === 'windows') {
    const win = downloadable.filter((a) => a.platform === 'windows');
    const sorted = [...win].sort((a, b) => {
      const rank = (x: ReleaseAssetInfo) => (x.kind === 'exe' ? 0 : x.kind === 'msi' ? 1 : 2);
      return rank(a) - rank(b);
    });
    return { primary: sorted[0] ?? null, alternates: sorted.slice(1) };
  }

  if (platform === 'linux') {
    const lin = downloadable.filter((a) => a.platform === 'linux');
    const sorted = [...lin].sort((a, b) => {
      const rank = (x: ReleaseAssetInfo) => (x.kind === 'appimage' ? 0 : x.kind === 'deb' ? 1 : 2);
      return rank(a) - rank(b);
    });
    return { primary: sorted[0] ?? null, alternates: sorted.slice(1) };
  }

  const installers = downloadable.filter((a) => a.platform === 'windows' || a.platform === 'linux');
  return { primary: installers[0] ?? null, alternates: installers.slice(1) };
}

export async function resolveRuntimeVersionAndPlatform(): Promise<{
  version: string;
  platform: AppPlatform;
}> {
  const desktop = await getDesktopRuntimeInfo();
  if (desktop) {
    const os = desktop.platform.toLowerCase();
    const platform: AppPlatform =
      os === 'windows' ? 'windows' : os === 'linux' ? 'linux' : os === 'macos' ? 'macos' : 'web';
    return {
      version: desktop.version || APP_VERSION,
      platform,
    };
  }

  if (typeof navigator !== 'undefined') {
    const ua = navigator.userAgent.toLowerCase();
    if (ua.includes('windows')) return { version: APP_VERSION, platform: 'windows' };
    if (ua.includes('linux')) return { version: APP_VERSION, platform: 'linux' };
    if (ua.includes('mac os')) return { version: APP_VERSION, platform: 'macos' };
  }
  return { version: APP_VERSION, platform: 'web' };
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '';
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export async function checkForAppUpdate(options?: {
  currentVersion?: string;
  platform?: AppPlatform;
  timeoutMs?: number;
}): Promise<UpdateCheckResult> {
  const runtime = await resolveRuntimeVersionAndPlatform();
  const currentVersion = options?.currentVersion ?? runtime.version;
  const platform = options?.platform ?? runtime.platform;
  const timeoutMs = options?.timeoutMs ?? 8000;
  const checkedAt = Date.now();

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetch(LATEST_RELEASE_API_URL, {
      headers: {
        Accept: 'application/vnd.github+json',
      },
      signal: controller.signal,
    });

    if (res.status === 404) {
      return {
        currentVersion,
        latestVersion: currentVersion,
        updateAvailable: false,
        platform,
        releaseUrl: RELEASES_PAGE_URL,
        releaseName: `v${currentVersion}`,
        releaseNotes: 'No published GitHub release found yet.',
        publishedAt: null,
        primaryAsset: null,
        alternateAssets: [],
        checkedAt,
      };
    }

    if (!res.ok) {
      throw new Error(`GitHub Releases API returned HTTP ${res.status}`);
    }

    const data = (await res.json()) as {
      tag_name?: string;
      name?: string;
      body?: string;
      html_url?: string;
      published_at?: string;
      assets?: Array<{ name: string; size?: number; browser_download_url?: string }>;
    };

    const latestVersion = (data.tag_name || currentVersion).replace(/^v/i, '');
    const classified = (data.assets ?? []).map(classifyReleaseAsset);
    const { primary, alternates } = pickPlatformAssets(classified, platform);

    return {
      currentVersion,
      latestVersion,
      updateAvailable: isNewerVersion(currentVersion, latestVersion),
      platform,
      releaseUrl: data.html_url || RELEASES_PAGE_URL,
      releaseName: data.name || `v${latestVersion}`,
      releaseNotes: data.body || '',
      publishedAt: data.published_at ?? null,
      primaryAsset: primary,
      alternateAssets: alternates,
      checkedAt,
    };
  } catch (err) {
    const msg =
      err instanceof Error && err.name === 'AbortError'
        ? 'Update check timed out. Check your internet connection and try again.'
        : err instanceof Error
          ? err.message
          : 'Could not reach GitHub Releases.';
    return {
      currentVersion,
      latestVersion: currentVersion,
      updateAvailable: false,
      platform,
      releaseUrl: RELEASES_PAGE_URL,
      releaseName: `v${currentVersion}`,
      releaseNotes: '',
      publishedAt: null,
      primaryAsset: null,
      alternateAssets: [],
      checkedAt,
      error: msg,
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function downloadAndInstallUpdate(
  asset: ReleaseAssetInfo,
): Promise<UpdateInstallResult> {
  if (isTauriDesktop()) {
    return invokeDesktop<UpdateInstallResult>('download_and_launch_update', {
      url: asset.downloadUrl,
      fileName: asset.name,
    });
  }

  if (typeof window !== 'undefined') {
    window.open(asset.downloadUrl, '_blank', 'noopener,noreferrer');
  }
  return {
    launched: true,
    message: `Opened download for ${asset.name} in your browser.`,
  };
}

export async function openReleasesPage(url = RELEASES_PAGE_URL): Promise<void> {
  if (isTauriDesktop()) {
    try {
      await invokeDesktop<void>('open_release_url', { url });
      return;
    } catch {
      // Fallback to browser open
    }
  }
  if (typeof window !== 'undefined') {
    window.open(url, '_blank', 'noopener,noreferrer');
  }
}
