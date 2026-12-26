import type {
  FolderItem,
  McpInboxEnvelope,
  NoteItem,
  SyncEventMessage,
} from '../types';
import { buildApiUrl } from './apiClient';
import { createDefaultPendingSyncState, type PendingSyncState } from './offlineStore';

function formatConflictStamp(ts: number): string {
  const d = new Date(ts);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function makeShortId(prefix: string): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().slice(0, 10)
      : Math.random().toString(36).slice(2, 12);
  return `${prefix}_${rand}`;
}

export function createConflictNoteCopy(localNote: NoteItem, now = Date.now()): NoteItem {
  const baseTitle = (localNote.title || 'Untitled Note').replace(/\s*\(Conflict [^)]+\)$/, '');
  return {
    ...localNote,
    id: makeShortId('note_conflict'),
    title: `${baseTitle} (Conflict ${formatConflictStamp(now)})`,
    createdAt: now,
    updatedAt: now,
    version: 1,
    deleted: false,
  };
}

export function createConflictFolderCopy(localFolder: FolderItem, now = Date.now()): FolderItem {
  const baseName = (localFolder.name || 'Folder').replace(/\s*\(Conflict [^)]+\)$/, '');
  return {
    ...localFolder,
    id: makeShortId('fld_conflict'),
    name: `${baseName} (Conflict ${formatConflictStamp(now)})`,
    createdAt: now,
    updatedAt: now,
    version: 1,
    deleted: false,
  };
}

export interface DecryptedSyncConflict {
  type: 'note' | 'folder';
  id: string;
  serverNote?: NoteItem;
  serverFolder?: FolderItem;
  serverVersion: number;
}

export interface ReconcileSyncV2Params {
  liveNotes: NoteItem[];
  liveFolders: FolderItem[];
  livePending: PendingSyncState;
  sentNoteVersions: Map<string, number>;
  sentFolderVersions: Map<string, number>;
  appliedNoteVersions: Record<string, number>;
  appliedFolderVersions: Record<string, number>;
  remoteDeltaNotes: NoteItem[];
  remoteDeltaFolders: FolderItem[];
  conflicts: DecryptedSyncConflict[];
  mcpInbox: McpInboxEnvelope[];
  serverCursor: number;
  syncedAt: number;
  now?: number;
}

export interface ReconcileSyncV2Result {
  notes: NoteItem[];
  folders: FolderItem[];
  pending: PendingSyncState;
  conflictCopiesCreated: NoteItem[];
  receivedInboxIds: string[];
}

/**
 * Pure reconciliation engine for Sync Protocol v2:
 * - Preserves live edits made while a sync request was in flight
 * - Never silently overwrites divergent offline edits (spawns a Conflict Copy instead)
 * - Advances baseVersions & cursor monotonically
 * - Applies ack-based MCP inbox items cleanly without duplication
 */
export function reconcileSyncV2(params: ReconcileSyncV2Params): ReconcileSyncV2Result {
  const now = params.now ?? Date.now();
  const noteMap = new Map(params.liveNotes.map((n) => [n.id, n]));
  const folderMap = new Map(params.liveFolders.map((f) => [f.id, f]));

  const nextNoteBaseVersions: Record<string, number> = {
    ...params.livePending.noteBaseVersions,
  };
  const nextFolderBaseVersions: Record<string, number> = {
    ...params.livePending.folderBaseVersions,
  };

  // 1. Record server-accepted versions for our own uploaded items
  for (const [id, appliedVer] of Object.entries(params.appliedNoteVersions)) {
    nextNoteBaseVersions[id] = Math.max(nextNoteBaseVersions[id] ?? 0, appliedVer);
    const live = noteMap.get(id);
    if (live && live.version < appliedVer) {
      noteMap.set(id, { ...live, version: appliedVer });
    }
  }
  for (const [id, appliedVer] of Object.entries(params.appliedFolderVersions)) {
    nextFolderBaseVersions[id] = Math.max(nextFolderBaseVersions[id] ?? 0, appliedVer);
    const live = folderMap.get(id);
    if (live && live.version < appliedVer) {
      folderMap.set(id, { ...live, version: appliedVer });
    }
  }

  // Track which items were still dirty locally (edited during flight or never sent)
  const stillDirtyNoteSet = new Set<string>();
  for (const id of params.livePending.dirtyNoteIds) {
    const sentVer = params.sentNoteVersions.get(id);
    const wasAccepted = Object.prototype.hasOwnProperty.call(params.appliedNoteVersions, id);
    if (!wasAccepted) {
      stillDirtyNoteSet.add(id);
      continue;
    }
    const liveNote = noteMap.get(id);
    if (liveNote && sentVer !== undefined && liveNote.version > sentVer) {
      stillDirtyNoteSet.add(id);
    }
  }

  const stillDirtyFolderSet = new Set<string>();
  for (const id of params.livePending.dirtyFolderIds) {
    const sentVer = params.sentFolderVersions.get(id);
    const wasAccepted = Object.prototype.hasOwnProperty.call(params.appliedFolderVersions, id);
    if (!wasAccepted) {
      stillDirtyFolderSet.add(id);
      continue;
    }
    const liveFolder = folderMap.get(id);
    if (liveFolder && sentVer !== undefined && liveFolder.version > sentVer) {
      stillDirtyFolderSet.add(id);
    }
  }

  const conflictCopiesCreated: NoteItem[] = [];

  // 2. Resolve server-reported conflicts non-destructively (keep server canonical + spawn conflict copy)
  for (const conflict of params.conflicts) {
    if (conflict.type === 'note' && conflict.serverNote) {
      const localNote = noteMap.get(conflict.id);
      const serverNote = { ...conflict.serverNote, version: Math.max(conflict.serverNote.version, conflict.serverVersion) };
      if (localNote && !localNote.deleted && localNote.content !== serverNote.content) {
        const copy = createConflictNoteCopy(localNote, now);
        noteMap.set(copy.id, copy);
        stillDirtyNoteSet.add(copy.id);
        conflictCopiesCreated.push(copy);
      }
      noteMap.set(serverNote.id, serverNote);
      nextNoteBaseVersions[serverNote.id] = serverNote.version;
      stillDirtyNoteSet.delete(serverNote.id);
    } else if (conflict.type === 'folder' && conflict.serverFolder) {
      const localFolder = folderMap.get(conflict.id);
      const serverFolder = {
        ...conflict.serverFolder,
        version: Math.max(conflict.serverFolder.version, conflict.serverVersion),
      };
      if (localFolder && !localFolder.deleted && localFolder.name !== serverFolder.name) {
        const copy = createConflictFolderCopy(localFolder, now);
        folderMap.set(copy.id, copy);
        stillDirtyFolderSet.add(copy.id);
      }
      folderMap.set(serverFolder.id, serverFolder);
      nextFolderBaseVersions[serverFolder.id] = serverFolder.version;
      stillDirtyFolderSet.delete(serverFolder.id);
    }
  }

  // 3. Apply incoming remote deltas from other devices
  for (const remoteFolder of params.remoteDeltaFolders) {
    nextFolderBaseVersions[remoteFolder.id] = Math.max(
      nextFolderBaseVersions[remoteFolder.id] ?? 0,
      remoteFolder.version,
    );
    const existing = folderMap.get(remoteFolder.id);
    if (!existing) {
      folderMap.set(remoteFolder.id, remoteFolder);
      continue;
    }
    if (stillDirtyFolderSet.has(remoteFolder.id)) {
      // Local folder has unsynced edits; bump local version above remote so next push resolves cleanly
      if (existing.name !== remoteFolder.name && !existing.deleted) {
        const copy = createConflictFolderCopy(existing, now);
        folderMap.set(copy.id, copy);
        stillDirtyFolderSet.add(copy.id);
      }
      folderMap.set(remoteFolder.id, remoteFolder);
      stillDirtyFolderSet.delete(remoteFolder.id);
      continue;
    }
    if (
      remoteFolder.version > existing.version ||
      (remoteFolder.version === existing.version && remoteFolder.updatedAt >= existing.updatedAt)
    ) {
      folderMap.set(remoteFolder.id, remoteFolder);
    }
  }

  for (const remoteNote of params.remoteDeltaNotes) {
    nextNoteBaseVersions[remoteNote.id] = Math.max(
      nextNoteBaseVersions[remoteNote.id] ?? 0,
      remoteNote.version,
    );
    const existing = noteMap.get(remoteNote.id);
    if (!existing) {
      noteMap.set(remoteNote.id, remoteNote);
      continue;
    }
    if (stillDirtyNoteSet.has(remoteNote.id)) {
      // User was editing this note while remote change arrived -> preserve user's unsynced version as conflict copy!
      if (!existing.deleted && existing.content !== remoteNote.content) {
        const copy = createConflictNoteCopy(existing, now);
        noteMap.set(copy.id, copy);
        stillDirtyNoteSet.add(copy.id);
        conflictCopiesCreated.push(copy);
      }
      noteMap.set(remoteNote.id, remoteNote);
      stillDirtyNoteSet.delete(remoteNote.id);
      continue;
    }
    if (
      remoteNote.version > existing.version ||
      (remoteNote.version === existing.version && remoteNote.updatedAt >= existing.updatedAt)
    ) {
      noteMap.set(remoteNote.id, remoteNote);
    }
  }

  // 4. Apply MCP inbox writes and queue their inboxIds for reliable acknowledgement
  const activeFolderIds = new Set(
    Array.from(folderMap.values())
      .filter((f) => !f.deleted)
      .map((f) => f.id),
  );
  const receivedInboxIds: string[] = [];
  const previouslyAcked = new Set(params.livePending.pendingAckInboxIds);

  for (const item of params.mcpInbox) {
    if (item.inboxId) {
      receivedInboxIds.push(item.inboxId);
      if (previouslyAcked.has(item.inboxId)) {
        // Already applied locally in a prior sync whose ack hadn't reached server yet
        continue;
      }
    }
    const targetId = item.noteId || item.id;
    const existing = noteMap.get(targetId);
    const resolvedFolderId =
      item.folderId && activeFolderIds.has(item.folderId)
        ? item.folderId
        : existing?.folderId ?? null;

    if (existing) {
      noteMap.set(targetId, {
        ...existing,
        title: item.title || existing.title,
        content: item.content,
        tags: item.tags,
        folderId: resolvedFolderId,
        updatedAt: Math.max(now, item.updatedAt ?? now, existing.updatedAt + 1),
        version: existing.version + 1,
        exposeToMcp: true,
        mcpPermission: existing.mcpPermission ?? 'readwrite',
        allowMcpDiagrams:
          item.allowDiagrams !== undefined
            ? Boolean(item.allowDiagrams)
            : existing.allowMcpDiagrams,
      });
    } else {
      noteMap.set(targetId, {
        id: targetId,
        title: item.title,
        content: item.content,
        folderId: resolvedFolderId,
        tags: item.tags,
        createdAt: item.createdAt,
        updatedAt: item.updatedAt ?? now,
        version: 1,
        exposeToMcp: true,
        mcpPermission: 'readwrite',
        allowMcpDiagrams: Boolean(item.allowDiagrams),
      });
    }
    stillDirtyNoteSet.add(targetId);
  }

  const nextPending = createDefaultPendingSyncState({
    dirtyNoteIds: Array.from(stillDirtyNoteSet),
    dirtyFolderIds: Array.from(stillDirtyFolderSet),
    lastSyncedAt: params.syncedAt,
    cursor: Math.max(params.livePending.cursor, params.serverCursor),
    noteBaseVersions: nextNoteBaseVersions,
    folderBaseVersions: nextFolderBaseVersions,
    pendingAckInboxIds: Array.from(new Set(receivedInboxIds)),
  });

  return {
    notes: Array.from(noteMap.values()),
    folders: Array.from(folderMap.values()),
    pending: nextPending,
    conflictCopiesCreated,
    receivedInboxIds,
  };
}

export type RealtimeConnectionState = 'disconnected' | 'connecting' | 'live' | 'reconnecting';

export function subscribeSyncEvents(params: {
  serverUrl: string;
  token: string;
  clientId: string;
  onRemoteChange: (event: SyncEventMessage) => void;
  onStateChange?: (state: RealtimeConnectionState) => void;
}): () => void {
  if (typeof window === 'undefined' || typeof EventSource === 'undefined') {
    params.onStateChange?.('disconnected');
    return () => {};
  }

  let closed = false;
  let source: EventSource | null = null;
  let reconnectTimer: number | null = null;
  let attempt = 0;

  const connect = () => {
    if (closed) return;
    params.onStateChange?.(attempt === 0 ? 'connecting' : 'reconnecting');

    const url = buildApiUrl(
      `/api/sync/events?token=${encodeURIComponent(params.token)}`,
      params.serverUrl,
    );

    try {
      source = new EventSource(url);
    } catch {
      scheduleReconnect();
      return;
    }

    const handlePayload = (raw: string) => {
      try {
        const msg = JSON.parse(raw) as SyncEventMessage;
        if (msg.type === 'connected') {
          attempt = 0;
          params.onStateChange?.('live');
          return;
        }
        if (msg.sourceClientId && msg.sourceClientId === params.clientId) {
          return;
        }
        params.onRemoteChange(msg);
      } catch {
        // Ignore malformed SSE data frame
      }
    };

    source.onopen = () => {
      attempt = 0;
      params.onStateChange?.('live');
    };

    source.addEventListener('connected', (ev) => {
      handlePayload((ev as MessageEvent<string>).data);
    });
    source.addEventListener('vault_changed', (ev) => {
      handlePayload((ev as MessageEvent<string>).data);
    });
    source.addEventListener('mcp_inbox', (ev) => {
      handlePayload((ev as MessageEvent<string>).data);
    });
    source.addEventListener('share_changed', (ev) => {
      handlePayload((ev as MessageEvent<string>).data);
    });

    source.onerror = () => {
      if (source) {
        source.close();
        source = null;
      }
      if (!closed) {
        scheduleReconnect();
      }
    };
  };

  const scheduleReconnect = () => {
    if (closed) return;
    attempt += 1;
    params.onStateChange?.('reconnecting');
    const delayMs = Math.min(30_000, 1000 * Math.pow(2, Math.min(attempt - 1, 4)));
    reconnectTimer = window.setTimeout(connect, delayMs);
  };

  connect();

  return () => {
    closed = true;
    if (reconnectTimer !== null) {
      window.clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }
    if (source) {
      source.close();
      source = null;
    }
    params.onStateChange?.('disconnected');
  };
}
