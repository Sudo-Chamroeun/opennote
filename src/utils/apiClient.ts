import { isTauriDesktop, platformKvGet, platformKvSet } from './platform';

const SERVER_URL_STORAGE_KEY = 'opennote_server_url_v1';

export interface ServerHealthInfo {
  ok: boolean;
  serverUrl: string;
  version?: string;
  phase?: number;
  syncProtocol?: number;
  latencyMs?: number;
  error?: string;
}

export function normalizeServerUrl(raw: string): string {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) return '';
  const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `http://${trimmed}`;
  try {
    const parsed = new URL(withScheme);
    const pathname = parsed.pathname.replace(/\/+$/, '');
    return `${parsed.protocol}//${parsed.host}${pathname}`;
  } catch {
    return trimmed.replace(/\/+$/, '');
  }
}

export function getSavedServerUrl(): string {
  try {
    if (typeof window !== 'undefined') {
      const stored = window.localStorage.getItem(SERVER_URL_STORAGE_KEY);
      if (stored !== null) {
        return normalizeServerUrl(stored);
      }
    }
  } catch {
    // ignore
  }
  return isTauriDesktop() ? 'http://localhost:10083' : '';
}

export async function loadSavedServerUrl(): Promise<string> {
  const fromKv = await platformKvGet(SERVER_URL_STORAGE_KEY);
  if (fromKv !== null) {
    const normalized = normalizeServerUrl(fromKv);
    try {
      if (typeof window !== 'undefined') {
        window.localStorage.setItem(SERVER_URL_STORAGE_KEY, normalized);
      }
    } catch {
      // ignore
    }
    return normalized;
  }
  return getSavedServerUrl();
}

export function setSavedServerUrl(rawUrl: string): string {
  const normalized = normalizeServerUrl(rawUrl);
  void platformKvSet(SERVER_URL_STORAGE_KEY, normalized);
  return normalized;
}

export function buildApiUrl(path: string, serverUrl?: string): string {
  const cleanPath = path.startsWith('/') ? path : `/${path}`;
  const base = normalizeServerUrl(serverUrl !== undefined ? serverUrl : getSavedServerUrl());
  if (!base) return cleanPath;
  return `${base}${cleanPath}`;
}

export function getPublicServerOrigin(serverUrl?: string): string {
  const base = normalizeServerUrl(serverUrl !== undefined ? serverUrl : getSavedServerUrl());
  if (base) return base;
  if (typeof window !== 'undefined' && /^https?:\/\//i.test(window.location.origin)) {
    return window.location.origin;
  }
  return 'http://localhost:10083';
}

export function makeVaultScopeKey(userId: string, serverUrl?: string): string {
  const normalized = normalizeServerUrl(serverUrl ?? '');
  if (!normalized) {
    return `user_${userId}`;
  }
  try {
    const parsed = new URL(normalized);
    const hostSlug = `${parsed.hostname}_${parsed.port || (parsed.protocol === 'https:' ? '443' : '80')}`
      .toLowerCase()
      .replace(/[^a-z0-9_]+/g, '_');
    return `user_${userId}__${hostSlug}`;
  } catch {
    return `user_${userId}`;
  }
}

export async function checkServerHealth(
  rawServerUrl: string,
  timeoutMs = 5000,
): Promise<ServerHealthInfo> {
  const serverUrl = normalizeServerUrl(rawServerUrl);
  const url = buildApiUrl('/api/health', serverUrl);
  const started = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetch(url, {
      method: 'GET',
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    });
    const latencyMs = Date.now() - started;
    if (!res.ok) {
      return {
        ok: false,
        serverUrl,
        latencyMs,
        error: `Server responded with HTTP ${res.status}`,
      };
    }
    const data = (await res.json()) as {
      status?: string;
      version?: string;
      phase?: number;
      syncProtocol?: number;
    };
    if (data.status !== 'ok') {
      return {
        ok: false,
        serverUrl,
        latencyMs,
        error: 'Unexpected health check response',
      };
    }
    return {
      ok: true,
      serverUrl,
      version: data.version ?? '0.0.0',
      phase: data.phase,
      syncProtocol: data.syncProtocol ?? 1,
      latencyMs,
    };
  } catch (err) {
    const msg =
      err instanceof Error && err.name === 'AbortError'
        ? `Connection timed out after ${Math.round(timeoutMs / 1000)}s`
        : err instanceof Error
          ? err.message
          : 'Unable to reach opennote server';
    return {
      ok: false,
      serverUrl,
      error: msg,
    };
  } finally {
    clearTimeout(timer);
  }
}
