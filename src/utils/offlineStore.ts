import type { EditorSettings, FolderItem, NoteItem } from '../types';
import { invokeDesktop, isTauriDesktop } from './platform';

const DB_NAME = 'folio_vault_db';
const DB_VERSION = 1;

export interface PendingSyncState {
  dirtyNoteIds: string[];
  dirtyFolderIds: string[];
  lastSyncedAt: number;
  cursor: number;
  noteBaseVersions: Record<string, number>;
  folderBaseVersions: Record<string, number>;
  pendingAckInboxIds: string[];
}

export function createDefaultPendingSyncState(
  partial?: Partial<PendingSyncState> | null,
): PendingSyncState {
  return {
    dirtyNoteIds: Array.isArray(partial?.dirtyNoteIds) ? partial!.dirtyNoteIds : [],
    dirtyFolderIds: Array.isArray(partial?.dirtyFolderIds) ? partial!.dirtyFolderIds : [],
    lastSyncedAt: typeof partial?.lastSyncedAt === 'number' ? partial.lastSyncedAt : 0,
    cursor: typeof partial?.cursor === 'number' && partial.cursor >= 0 ? partial.cursor : 0,
    noteBaseVersions:
      partial?.noteBaseVersions && typeof partial.noteBaseVersions === 'object'
        ? { ...partial.noteBaseVersions }
        : {},
    folderBaseVersions:
      partial?.folderBaseVersions && typeof partial.folderBaseVersions === 'object'
        ? { ...partial.folderBaseVersions }
        : {},
    pendingAckInboxIds: Array.isArray(partial?.pendingAckInboxIds)
      ? partial!.pendingAckInboxIds
      : [],
  };
}

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('notes')) {
        db.createObjectStore('notes', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('folders')) {
        db.createObjectStore('folders', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('meta')) {
        db.createObjectStore('meta', { keyPath: 'key' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Failed to open IndexedDB'));
  });
}

function txGetAll<T>(storeName: string, scopeKey: string): Promise<T[]> {
  return openDatabase()
    .then(
      (db) =>
        new Promise<T[]>((resolve, reject) => {
          const tx = db.transaction(storeName, 'readonly');
          const store = tx.objectStore(storeName);
          const req = store.getAll();
          req.onsuccess = () => {
            const all = (req.result as Array<T & { _scope?: string }>) ?? [];
            resolve(all.filter((item) => item._scope === scopeKey));
          };
          req.onerror = () => reject(req.error);
        }),
    )
    .catch(() => {
      try {
        const raw = localStorage.getItem(`${DB_NAME}:${scopeKey}:${storeName}`);
        return raw ? (JSON.parse(raw) as T[]) : [];
      } catch {
        return [];
      }
    });
}

async function txPutOne<T extends { id: string }>(
  storeName: string,
  scopeKey: string,
  item: T,
): Promise<void> {
  try {
    const db = await openDatabase();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(storeName, 'readwrite');
      const store = tx.objectStore(storeName);
      store.put({ ...item, id: `${scopeKey}::${item.id}`, _rawId: item.id, _scope: scopeKey });
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // Fallback ignored — full batch save handles localStorage fallback
  }
}

async function txReplaceScope<T extends { id: string }>(
  storeName: string,
  scopeKey: string,
  items: T[],
): Promise<void> {
  try {
    const db = await openDatabase();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(storeName, 'readwrite');
      const store = tx.objectStore(storeName);
      const getAllReq = store.getAll();
      getAllReq.onsuccess = () => {
        const existing = (getAllReq.result as Array<{ id: string; _scope?: string }>) ?? [];
        const keepKeys = new Set(items.map((item) => `${scopeKey}::${item.id}`));
        for (const row of existing) {
          if (row._scope === scopeKey && !keepKeys.has(row.id)) {
            store.delete(row.id);
          }
        }
        for (const item of items) {
          store.put({ ...item, id: `${scopeKey}::${item.id}`, _rawId: item.id, _scope: scopeKey });
        }
      };
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    try {
      localStorage.setItem(`${DB_NAME}:${scopeKey}:${storeName}`, JSON.stringify(items));
    } catch {
      // ignore storage quota errors on fallback
    }
  }
}

interface NativeVaultLoadPayload {
  notes: NoteItem[];
  folders: FolderItem[];
  syncMeta?: Partial<PendingSyncState> | null;
}

export async function loadOfflineVault(scopeKey: string): Promise<{
  notes: NoteItem[];
  folders: FolderItem[];
  pending: PendingSyncState;
}> {
  if (isTauriDesktop()) {
    const payload = await invokeDesktop<NativeVaultLoadPayload>('vault_load', { scopeKey });
    return {
      notes: Array.isArray(payload.notes) ? payload.notes : [],
      folders: Array.isArray(payload.folders) ? payload.folders : [],
      pending: createDefaultPendingSyncState(payload.syncMeta),
    };
  }

  const [rawNotes, rawFolders] = await Promise.all([
    txGetAll<NoteItem & { _rawId?: string }>('notes', scopeKey),
    txGetAll<FolderItem & { _rawId?: string }>('folders', scopeKey),
  ]);

  const notes = rawNotes.map(({ _rawId, ...rest }) => ({
    ...rest,
    id: _rawId ?? rest.id.replace(`${scopeKey}::`, ''),
  })) as NoteItem[];

  const folders = rawFolders.map(({ _rawId, ...rest }) => ({
    ...rest,
    id: _rawId ?? rest.id.replace(`${scopeKey}::`, ''),
  })) as FolderItem[];

  let rawPending: Partial<PendingSyncState> | null = null;
  try {
    const raw = localStorage.getItem(`${DB_NAME}:${scopeKey}:pending`);
    if (raw) {
      rawPending = JSON.parse(raw) as Partial<PendingSyncState>;
    }
  } catch {
    rawPending = null;
  }

  return { notes, folders, pending: createDefaultPendingSyncState(rawPending) };
}

export async function saveOfflineVault(
  scopeKey: string,
  notes: NoteItem[],
  folders: FolderItem[],
  pending: PendingSyncState,
): Promise<void> {
  if (isTauriDesktop()) {
    await invokeDesktop<void>('vault_save_batch', {
      scopeKey,
      notes,
      folders,
      syncMeta: pending,
    });
    return;
  }

  try {
    localStorage.setItem(`${DB_NAME}:${scopeKey}:pending`, JSON.stringify(pending));
  } catch {
    // ignore
  }
  await Promise.all([
    txReplaceScope('notes', scopeKey, notes),
    txReplaceScope('folders', scopeKey, folders),
  ]);
}

export async function upsertLocalNote(
  scopeKey: string,
  note: NoteItem,
  pending: PendingSyncState,
): Promise<void> {
  if (isTauriDesktop()) {
    await invokeDesktop<void>('vault_upsert_note', {
      scopeKey,
      note,
      syncMeta: pending,
    });
    return;
  }
  try {
    localStorage.setItem(`${DB_NAME}:${scopeKey}:pending`, JSON.stringify(pending));
  } catch {
    // ignore
  }
  await txPutOne('notes', scopeKey, note);
}

export async function upsertLocalFolder(
  scopeKey: string,
  folder: FolderItem,
  pending: PendingSyncState,
): Promise<void> {
  if (isTauriDesktop()) {
    await invokeDesktop<void>('vault_upsert_folder', {
      scopeKey,
      folder,
      syncMeta: pending,
    });
    return;
  }
  try {
    localStorage.setItem(`${DB_NAME}:${scopeKey}:pending`, JSON.stringify(pending));
  } catch {
    // ignore
  }
  await txPutOne('folders', scopeKey, folder);
}

export function loadEditorSettings(): EditorSettings {
  try {
    const raw = localStorage.getItem(`${DB_NAME}:settings`);
    if (raw) {
      return JSON.parse(raw) as EditorSettings;
    }
  } catch {
    // ignore
  }
  return {
    fontFamily: 'sans',
    fontSize: 15,
    theme: 'dark',
    viewMode: 'split',
  };
}

export function saveEditorSettings(settings: EditorSettings): void {
  try {
    localStorage.setItem(`${DB_NAME}:settings`, JSON.stringify(settings));
  } catch {
    // ignore
  }
  if (isTauriDesktop()) {
    void invokeDesktop<void>('kv_set', {
      key: `${DB_NAME}:settings`,
      value: JSON.stringify(settings),
    }).catch(() => {});
  }
}
