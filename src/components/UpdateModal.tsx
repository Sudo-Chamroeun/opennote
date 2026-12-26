import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowUpCircle,
  CheckCircle2,
  Download,
  ExternalLink,
  Monitor,
  RefreshCw,
  X,
} from 'lucide-react';
import {
  APP_VERSION,
  RELEASES_PAGE_URL,
  downloadAndInstallUpdate,
  formatBytes,
  openReleasesPage,
  type ReleaseAssetInfo,
  type UpdateCheckResult,
  type UpdateInstallResult,
} from '../utils/updater';
import { isTauriDesktop } from '../utils/platform';

interface UpdateModalProps {
  isOpen: boolean;
  updateInfo: UpdateCheckResult | null;
  checking: boolean;
  onCheckNow: () => Promise<void>;
  onClose: () => void;
}

function formatPlatformLabel(platform?: string): string {
  if (platform === 'windows') return 'Windows Desktop';
  if (platform === 'linux') return 'Linux Desktop';
  if (platform === 'macos') return 'macOS';
  return isTauriDesktop() ? 'Desktop App' : 'Web UI';
}

export const UpdateModal: React.FC<UpdateModalProps> = ({
  isOpen,
  updateInfo,
  checking,
  onCheckNow,
  onClose,
}) => {
  const [installingAsset, setInstallingAsset] = useState<string | null>(null);
  const [installResult, setInstallResult] = useState<UpdateInstallResult | null>(null);
  const [installError, setInstallError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setInstallError(null);
    setInstallResult(null);
    if (!updateInfo && !checking) {
      void onCheckNow();
    }
  }, [isOpen, updateInfo, checking, onCheckNow]);

  if (!isOpen) return null;

  const currentVersion = updateInfo?.currentVersion ?? APP_VERSION;
  const latestVersion = updateInfo?.latestVersion ?? currentVersion;
  const isAvailable = Boolean(updateInfo?.updateAvailable);

  const handleInstall = async (asset: ReleaseAssetInfo) => {
    setInstallingAsset(asset.name);
    setInstallError(null);
    setInstallResult(null);
    try {
      const res = await downloadAndInstallUpdate(asset);
      setInstallResult(res);
    } catch (err) {
      setInstallError(err instanceof Error ? err.message : 'Failed to download installer');
    } finally {
      setInstallingAsset(null);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="update-modal-title"
        className="w-full max-w-lg rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 overflow-hidden shadow-2xl"
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-slate-800">
          <div className="flex items-center gap-2.5">
            <ArrowUpCircle className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
            <h2
              id="update-modal-title"
              className="text-sm font-semibold text-slate-900 dark:text-white"
            >
              Software Updates
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close update dialog"
            className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <div className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/70 px-4 py-3">
            <div className="space-y-0.5">
              <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                Installed Version
              </div>
              <div className="flex items-center gap-2">
                <span className="text-sm font-bold font-mono text-slate-900 dark:text-white">
                  v{currentVersion}
                </span>
                <span className="inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded-full bg-slate-200/80 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                  <Monitor className="w-3 h-3" />
                  {formatPlatformLabel(updateInfo?.platform)}
                </span>
              </div>
            </div>

            <button
              type="button"
              onClick={() => void onCheckNow()}
              disabled={checking || Boolean(installingAsset)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-60 text-xs font-medium text-slate-700 dark:text-slate-200 transition-colors"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${checking ? 'animate-spin' : ''}`} />
              {checking ? 'Checking...' : 'Check Now'}
            </button>
          </div>

          {updateInfo?.error ? (
            <div className="flex items-start gap-2.5 px-3.5 py-3 rounded-xl border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/40 text-xs text-rose-700 dark:text-rose-300">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <div>
                <div className="font-semibold">Unable to check for updates</div>
                <div className="mt-0.5 opacity-90">{updateInfo.error}</div>
              </div>
            </div>
          ) : isAvailable ? (
            <div className="rounded-xl border border-indigo-200 dark:border-indigo-500/40 bg-indigo-50/70 dark:bg-indigo-950/50 p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <ArrowUpCircle className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                  <span className="text-sm font-semibold text-slate-900 dark:text-white">
                    New version available: v{latestVersion}
                  </span>
                </div>
                {updateInfo?.publishedAt && (
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">
                    {new Date(updateInfo.publishedAt).toLocaleDateString()}
                  </span>
                )}
              </div>

              {updateInfo?.releaseNotes && (
                <div className="max-h-40 overflow-y-auto rounded-lg bg-white/80 dark:bg-slate-950/70 border border-slate-200/80 dark:border-slate-800 px-3 py-2 text-xs text-slate-700 dark:text-slate-300 whitespace-pre-wrap leading-relaxed">
                  {updateInfo.releaseNotes}
                </div>
              )}

              <div className="flex flex-wrap items-center gap-2 pt-1">
                {updateInfo?.primaryAsset ? (
                  <button
                    type="button"
                    disabled={Boolean(installingAsset)}
                    onClick={() => void handleInstall(updateInfo.primaryAsset!)}
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white text-xs font-semibold transition-colors"
                  >
                    <Download
                      className={`w-3.5 h-3.5 ${
                        installingAsset === updateInfo.primaryAsset.name ? 'animate-bounce' : ''
                      }`}
                    />
                    {installingAsset === updateInfo.primaryAsset.name
                      ? 'Downloading Installer...'
                      : `Download & Update (${updateInfo.primaryAsset.kind.toUpperCase()}${
                          updateInfo.primaryAsset.size
                            ? ` · ${formatBytes(updateInfo.primaryAsset.size)}`
                            : ''
                        })`}
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => void openReleasesPage(updateInfo?.releaseUrl || RELEASES_PAGE_URL)}
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold transition-colors"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    Download v{latestVersion} from GitHub
                  </button>
                )}

                {updateInfo?.alternateAssets.map((alt) => (
                  <button
                    key={alt.name}
                    type="button"
                    disabled={Boolean(installingAsset)}
                    onClick={() => void handleInstall(alt)}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-60 text-xs font-medium text-slate-700 dark:text-slate-200 transition-colors"
                  >
                    <Download className="w-3.5 h-3.5" />
                    {alt.kind.toUpperCase()}
                    {alt.size ? ` (${formatBytes(alt.size)})` : ''}
                  </button>
                ))}
              </div>
            </div>
          ) : updateInfo ? (
            <div className="flex items-start gap-2.5 px-3.5 py-3 rounded-xl border border-emerald-200 dark:border-emerald-900/70 bg-emerald-50/70 dark:bg-emerald-950/30 text-xs text-emerald-700 dark:text-emerald-300">
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              <div>
                <div className="font-semibold">You are up to date (v{currentVersion})</div>
                <div className="mt-0.5 opacity-85">
                  Latest GitHub release: v{latestVersion}
                  {updateInfo.publishedAt
                    ? ` · Released ${new Date(updateInfo.publishedAt).toLocaleDateString()}`
                    : ''}
                </div>
              </div>
            </div>
          ) : (
            <div className="text-xs text-slate-500 dark:text-slate-400 text-center py-4">
              Checking GitHub Releases for newer versions...
            </div>
          )}

          {installResult && (
            <div className="px-3.5 py-2.5 rounded-xl border border-emerald-200 dark:border-emerald-900/70 bg-emerald-50 dark:bg-emerald-950/40 text-xs text-emerald-700 dark:text-emerald-300 space-y-1">
              <div className="font-semibold">Update Ready</div>
              <div>{installResult.message}</div>
              {installResult.savedPath && (
                <div className="font-mono text-[11px] opacity-85 break-all">
                  {installResult.savedPath}
                </div>
              )}
            </div>
          )}

          {installError && (
            <div className="px-3.5 py-2.5 rounded-xl border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/40 text-xs text-rose-700 dark:text-rose-300">
              {installError}
            </div>
          )}
        </div>

        <div className="flex items-center justify-between px-5 py-3 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 text-xs">
          <button
            type="button"
            onClick={() => void openReleasesPage(updateInfo?.releaseUrl || RELEASES_PAGE_URL)}
            className="inline-flex items-center gap-1.5 text-indigo-600 dark:text-indigo-400 hover:underline font-medium"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            View all releases on GitHub
          </button>
          <button
            type="button"
            onClick={onClose}
            className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 font-medium"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
};
