export interface DesktopRuntimeInfo {
  platform: string;
  version: string;
  dataDir: string;
}

interface TauriInternals {
  invoke: <T = unknown>(cmd: string, args?: Record<string, unknown>) => Promise<T>;
}

declare global {
  interface Window {
    __TAURI_INTERNALS__?: TauriInternals;
  }
}

export function isTauriDesktop(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.__TAURI_INTERNALS__?.invoke === 'function'
  );
}

export async function invokeDesktop<T = unknown>(
  cmd: string,
  args?: Record<string, unknown>,
): Promise<T> {
  if (!isTauriDesktop()) {
    throw new Error(`Desktop runtime unavailable for command: ${cmd}`);
  }
  return window.__TAURI_INTERNALS__!.invoke<T>(cmd, args);
}

export async function getDesktopRuntimeInfo(): Promise<DesktopRuntimeInfo | null> {
  if (!isTauriDesktop()) return null;
  try {
    return await invokeDesktop<DesktopRuntimeInfo>('get_desktop_info');
  } catch {
    return null;
  }
}

export async function platformKvGet(key: string): Promise<string | null> {
  if (isTauriDesktop()) {
    try {
      const value = await invokeDesktop<string | null>('kv_get', { key });
      if (value !== null && value !== undefined) return value;
    } catch {
      // Fall through to localStorage fallback
    }
  }
  try {
    return typeof window !== 'undefined' ? window.localStorage.getItem(key) : null;
  } catch {
    return null;
  }
}

export async function platformKvSet(key: string, value: string): Promise<void> {
  try {
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(key, value);
    }
  } catch {
    // Ignore localStorage quota/disabled errors
  }
  if (isTauriDesktop()) {
    try {
      await invokeDesktop<void>('kv_set', { key, value });
    } catch {
      // Best-effort mirror to native SQLite KV
    }
  }
}

export async function platformKvDelete(key: string): Promise<void> {
  try {
    if (typeof window !== 'undefined') {
      window.localStorage.removeItem(key);
    }
  } catch {
    // Ignore
  }
  if (isTauriDesktop()) {
    try {
      await invokeDesktop<void>('kv_delete', { key });
    } catch {
      // Best-effort delete
    }
  }
}

const CLIENT_ID_KEY = 'opennote_client_id_v1';
let cachedClientId: string | null = null;

export function getClientDeviceId(): string {
  if (cachedClientId) return cachedClientId;
  try {
    if (typeof window !== 'undefined') {
      const existing = window.localStorage.getItem(CLIENT_ID_KEY);
      if (existing && existing.trim()) {
        cachedClientId = existing.trim();
        return cachedClientId;
      }
    }
  } catch {
    // ignore
  }
  const prefix = isTauriDesktop() ? 'desktop' : 'web';
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().slice(0, 12)
      : Math.random().toString(36).slice(2, 14);
  cachedClientId = `${prefix}_${rand}`;
  void platformKvSet(CLIENT_ID_KEY, cachedClientId);
  return cachedClientId;
}
