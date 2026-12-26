import test from 'node:test';
import assert from 'node:assert/strict';
import type { FolderItem, NoteItem } from '../types';
import { normalizeServerUrl, buildApiUrl, makeVaultScopeKey } from './apiClient';
import { createDefaultPendingSyncState } from './offlineStore';
import { reconcileSyncV2 } from './syncEngine';

function makeNote(overrides: Partial<NoteItem> = {}): NoteItem {
  return {
    id: 'note_1',
    title: 'Design Doc',
    content: 'Initial body',
    folderId: null,
    tags: [],
    createdAt: 1000,
    updatedAt: 1000,
    version: 1,
    ...overrides,
  };
}

function makeFolder(overrides: Partial<FolderItem> = {}): FolderItem {
  return {
    id: 'fld_1',
    name: 'Work',
    parentId: null,
    createdAt: 1000,
    updatedAt: 1000,
    version: 1,
    ...overrides,
  };
}

test('normalizeServerUrl, buildApiUrl, and makeVaultScopeKey format desktop and web URLs cleanly', () => {
  assert.equal(normalizeServerUrl(''), '');
  assert.equal(normalizeServerUrl('192.168.1.50:10083/'), 'http://192.168.1.50:10083');
  assert.equal(normalizeServerUrl('https://notes.example.com///'), 'https://notes.example.com');
  assert.equal(buildApiUrl('/api/sync/v2', 'https://notes.example.com/'), 'https://notes.example.com/api/sync/v2');
  assert.equal(buildApiUrl('/api/sync/v2', ''), '/api/sync/v2');
  assert.equal(makeVaultScopeKey('usr_1', ''), 'user_usr_1');
  assert.equal(makeVaultScopeKey('usr_1', 'https://notes.example.com'), 'user_usr_1__notes_example_com_443');
});

test('reconcileSyncV2 preserves in-flight keystrokes and creates non-destructive conflict copies', () => {
  const localDivergent = makeNote({
    id: 'note_1',
    title: 'Roadmap',
    content: 'Offline edit on Linux laptop',
    version: 2,
    updatedAt: 2100,
  });
  const inFlightNote = makeNote({
    id: 'note_2',
    title: 'Scratchpad',
    content: 'Typed while sync was in flight (v3)',
    version: 3,
    updatedAt: 2200,
  });

  const serverCanonical = makeNote({
    id: 'note_1',
    title: 'Roadmap',
    content: 'Edit from Windows desktop',
    version: 2,
    updatedAt: 2050,
  });

  const livePending = createDefaultPendingSyncState({
    dirtyNoteIds: ['note_1', 'note_2'],
    dirtyFolderIds: [],
    cursor: 5,
    noteBaseVersions: { note_1: 1, note_2: 1 },
  });

  const result = reconcileSyncV2({
    liveNotes: [localDivergent, inFlightNote],
    liveFolders: [makeFolder()],
    livePending,
    sentNoteVersions: new Map([
      ['note_1', 2],
      ['note_2', 2], // note_2 was v2 when sent, now v3 locally!
    ]),
    sentFolderVersions: new Map(),
    appliedNoteVersions: { note_2: 2 },
    appliedFolderVersions: {},
    remoteDeltaNotes: [],
    remoteDeltaFolders: [],
    conflicts: [
      {
        type: 'note',
        id: 'note_1',
        serverNote: serverCanonical,
        serverVersion: 2,
      },
    ],
    mcpInbox: [
      {
        inboxId: 'inbox_99',
        id: 'note_mcp_1',
        action: 'create',
        noteId: 'note_mcp_1',
        folderId: 'fld_1',
        title: 'AI Summary',
        content: '# Summary',
        tags: ['ai'],
        createdAt: 2300,
        updatedAt: 2300,
      },
    ],
    serverCursor: 8,
    syncedAt: 2400,
    now: 2400,
  });

  // Server canonical version is adopted for note_1
  const resolved1 = result.notes.find((n) => n.id === 'note_1');
  assert.equal(resolved1?.content, 'Edit from Windows desktop');
  assert.equal(result.pending.noteBaseVersions['note_1'], 2);

  // Offline divergent edit is preserved in a new conflict copy and queued for upload
  assert.equal(result.conflictCopiesCreated.length, 1);
  const copy = result.conflictCopiesCreated[0];
  assert.equal(copy.content, 'Offline edit on Linux laptop');
  assert.match(copy.title, /^Roadmap \(Conflict /);
  assert.ok(result.pending.dirtyNoteIds.includes(copy.id));

  // In-flight edit to note_2 (v3 > sent v2) remains dirty and intact
  const live2 = result.notes.find((n) => n.id === 'note_2');
  assert.equal(live2?.content, 'Typed while sync was in flight (v3)');
  assert.ok(result.pending.dirtyNoteIds.includes('note_2'));

  // MCP inbox note was materialized and queued for acknowledgement
  const mcpNote = result.notes.find((n) => n.id === 'note_mcp_1');
  assert.equal(mcpNote?.title, 'AI Summary');
  assert.equal(mcpNote?.folderId, 'fld_1');
  assert.deepEqual(result.pending.pendingAckInboxIds, ['inbox_99']);
  assert.equal(result.pending.cursor, 8);
});
