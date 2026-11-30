import test from 'node:test';
import assert from 'node:assert/strict';
import {
  FOLDER_COLORS,
  buildFolderTree,
  collectFolderSubtreeIds,
  collectFolderTreeNoteIds,
  collectVaultTags,
  filterNotes,
  getEffectiveFolderMcpPermission,
  getEffectiveNoteAllowDiagrams,
  getEffectiveNoteMcpPermission,
  getFolderBreadcrumbs,
  getFolderMcpStats,
  getSyncUserLabel,
  isDescendantFolder,
  mergeVersionedItems,
} from './vault';
import type { FolderItem, NoteItem } from '../types';

const now = 1_700_000_000_000;

const folders: FolderItem[] = [
  { id: 'f1', name: 'Backend', parentId: null, color: 'emerald', createdAt: now, updatedAt: now, version: 1 },
  { id: 'f2', name: 'Auth', parentId: 'f1', color: 'rose', createdAt: now, updatedAt: now, version: 1 },
];

const notes: NoteItem[] = [
  {
    id: 'n1',
    title: 'JWT Spec',
    content: 'Use ==HMAC-SHA256== tokens #security',
    folderId: 'f2',
    tags: ['auth'],
    createdAt: now,
    updatedAt: now + 10,
    version: 1,
    exposeToMcp: true,
  },
  {
    id: 'n2',
    title: 'Root Ideas',
    content: '```concept\n{"id":"c1","title":"Puzzle Map","nodes":[{"id":"1","kind":"puzzle","x":0,"y":0,"width":120,"height":80,"label":"OpenCode MCP","color":"indigo"}],"edges":[]}\n```',
    folderId: null,
    tags: ['mcp'],
    createdAt: now,
    updatedAt: now + 20,
    version: 1,
  },
  {
    id: 'n3',
    title: 'Backend Overview',
    content: 'Architecture overview',
    folderId: 'f1',
    tags: [],
    createdAt: now,
    updatedAt: now + 5,
    version: 1,
    exposeToMcp: false,
  },
];

test('buildFolderTree builds nested folders, preserves colors, and separates root notes', () => {
  const tree = buildFolderTree(folders, notes);
  assert.equal(tree.roots.length, 1);
  assert.equal(tree.roots[0].folder.name, 'Backend');
  assert.equal(tree.roots[0].folder.color, 'emerald');
  assert.ok(FOLDER_COLORS.emerald.swatch.startsWith('#'));
  assert.equal(tree.roots[0].children[0].folder.name, 'Auth');
  assert.equal(tree.roots[0].children[0].folder.color, 'rose');
  assert.equal(tree.roots[0].children[0].notes[0].title, 'JWT Spec');
  assert.equal(tree.rootNotes.length, 1);
  assert.equal(tree.rootNotes[0].title, 'Root Ideas');
});

test('isDescendantFolder prevents circular nesting', () => {
  assert.equal(isDescendantFolder(folders, 'f2', 'f1'), true);
  assert.equal(isDescendantFolder(folders, 'f1', 'f2'), false);
  assert.equal(isDescendantFolder(folders, 'f1', 'f1'), true);
});

test('getFolderBreadcrumbs returns ordered ancestor chain', () => {
  const crumbs = getFolderBreadcrumbs(folders, 'f2');
  assert.deepEqual(crumbs.map((c) => c.name), ['Backend', 'Auth']);
});

test('collectVaultTags and filterNotes search inside text, tags, and diagram labels', () => {
  const tags = collectVaultTags(notes);
  assert.ok(tags.some((t) => t.tag === 'security' && t.count === 1));
  assert.ok(tags.some((t) => t.tag === 'auth' && t.count === 1));

  const diagramSearch = filterNotes(notes, 'opencode mcp', null);
  assert.equal(diagramSearch.length, 1);
  assert.equal(diagramSearch[0].id, 'n2');

  const tagSearch = filterNotes(notes, '', 'security');
  assert.equal(tagSearch.length, 1);
  assert.equal(tagSearch[0].id, 'n1');
});

test('mergeVersionedItems prefers higher version and newer timestamp', () => {
  const local = [{ id: 'a', updatedAt: 100, version: 1, title: 'Old' }];
  const remote = [{ id: 'a', updatedAt: 90, version: 2, title: 'Newer Version' }];
  const merged = mergeVersionedItems(local, remote);
  assert.equal(merged[0].title, 'Newer Version');
});

test('collectFolderTreeNoteIds and getFolderMcpStats compute subtree inclusion states', () => {
  const tree = buildFolderTree(folders, notes);
  const backendNode = tree.roots[0];
  const authNode = backendNode.children[0];

  const ids = collectFolderTreeNoteIds(backendNode);
  assert.deepEqual(ids.sort(), ['n1', 'n3']);

  const backendStats = getFolderMcpStats(backendNode);
  assert.equal(backendStats.total, 2);
  assert.equal(backendStats.shared, 1);
  assert.equal(backendStats.state, 'some');

  const authStats = getFolderMcpStats(authNode);
  assert.equal(authStats.total, 1);
  assert.equal(authStats.shared, 1);
  assert.equal(authStats.state, 'all');
});

test('getSyncUserLabel uses username for standard accounts and first word of Gmail for Google sign-ins', () => {
  assert.equal(
    getSyncUserLabel({
      id: 'u1',
      email: 'calz@example.com',
      name: 'calz',
      vaultSalt: 'salt',
      authProvider: 'password',
    }),
    'calz',
  );

  assert.equal(
    getSyncUserLabel({
      id: 'u2',
      email: 'alex.rivera@gmail.com',
      name: 'Alex Rivera',
      vaultSalt: 'salt',
      authProvider: 'google',
    }),
    'alex',
  );

  assert.equal(
    getSyncUserLabel({
      id: 'u3',
      email: 'calz@gmail.com',
      name: 'Calz Account',
      vaultSalt: 'salt',
      authProvider: 'google',
    }),
    'calz',
  );

  assert.equal(
    getSyncUserLabel({
      id: 'u4',
      email: 'senchomroaen.soknara@gmail.com',
      name: '',
      vaultSalt: 'salt',
      authProvider: 'password',
    }),
    'senchomroaen',
  );

  assert.equal(getSyncUserLabel(null), 'Note Synced');
});

test('granular MCP helpers resolve legacy exposeToMcp, read/readwrite/diagram levels, and folder subtrees', () => {
  assert.equal(getEffectiveNoteMcpPermission({ exposeToMcp: false }), 'none');
  assert.equal(getEffectiveNoteMcpPermission({ exposeToMcp: true }), 'read');
  assert.equal(
    getEffectiveNoteMcpPermission({ exposeToMcp: true, mcpPermission: 'readwrite' }),
    'readwrite',
  );
  assert.equal(
    getEffectiveNoteMcpPermission({ exposeToMcp: true, mcpPermission: 'none' }),
    'none',
  );

  // Diagrams require both readwrite and allowMcpDiagrams
  assert.equal(
    getEffectiveNoteAllowDiagrams({ exposeToMcp: true, mcpPermission: 'read', allowMcpDiagrams: true }),
    false,
  );
  assert.equal(
    getEffectiveNoteAllowDiagrams({
      exposeToMcp: true,
      mcpPermission: 'readwrite',
      allowMcpDiagrams: true,
    }),
    true,
  );

  // Empty folder explicitly shared as readwrite
  const emptySharedFolder: FolderItem = {
    id: 'f_empty',
    name: 'Project Empty',
    parentId: null,
    mcpPermission: 'readwrite',
    allowMcpDiagrams: true,
    createdAt: now,
    updatedAt: now,
    version: 1,
  };
  assert.equal(getEffectiveFolderMcpPermission(emptySharedFolder), 'readwrite');

  const projectTree = buildFolderTree(
    [
      ...folders,
      {
        id: 'f3',
        name: 'Sub',
        parentId: 'f2',
        createdAt: now,
        updatedAt: now,
        version: 1,
      },
    ],
    [
      ...notes,
      {
        id: 'n_diag',
        title: 'DIAGRAM.md',
        content: '',
        folderId: 'f2',
        tags: [],
        createdAt: now,
        updatedAt: now,
        version: 1,
        exposeToMcp: true,
        mcpPermission: 'readwrite',
        allowMcpDiagrams: true,
      },
    ],
  );
  const backend = projectTree.roots[0];
  assert.deepEqual(collectFolderSubtreeIds(backend).sort(), ['f1', 'f2', 'f3']);
  const stats = getFolderMcpStats(backend);
  assert.equal(stats.readOnlyCount, 1);
  assert.equal(stats.readWriteCount, 1);
  assert.equal(stats.diagramCount, 1);
  assert.equal(stats.folderPermission, 'readwrite');
  assert.equal(stats.folderAllowDiagrams, true);
});


