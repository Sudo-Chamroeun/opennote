import test from 'node:test';
import assert from 'node:assert/strict';
import {
  FOLDER_COLORS,
  buildArchivedTree,
  buildFolderTree,
  collectAllDescendantFolderIds,
  collectFolderSubtreeIds,
  collectFolderTreeNoteIds,
  collectVaultTags,
  doesMcpTokenAccessFolder,
  doesMcpTokenAccessNote,
  filterNotes,
  formatMcpTokenLinkSummary,
  getArchivedNotes,
  getEffectiveFolderMcpPermission,
  getEffectiveNoteAllowDiagrams,
  getEffectiveNoteMcpPermission,
  getFolderBreadcrumbs,
  getFolderMcpStats,
  getFolderPathOptions,
  getSyncUserLabel,
  isDescendantFolder,
  isMcpTokenScoped,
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

test('MCP token link scope helpers compute access and human summaries accurately', () => {
  const unrestricted = { allowedFolderIds: null, allowedNoteIds: null };
  assert.equal(isMcpTokenScoped(unrestricted), false);
  assert.equal(doesMcpTokenAccessFolder(unrestricted, 'f1'), true);
  assert.equal(doesMcpTokenAccessNote(unrestricted, { id: 'n1', folderId: 'f2' }), true);
  assert.equal(formatMcpTokenLinkSummary(unrestricted, folders, notes), 'All shared folders & notes');

  const folderScoped = { allowedFolderIds: ['f1'], allowedNoteIds: [] };
  assert.equal(isMcpTokenScoped(folderScoped), true);
  assert.equal(doesMcpTokenAccessFolder(folderScoped, 'f1'), true);
  assert.equal(doesMcpTokenAccessFolder(folderScoped, 'f2'), false);
  assert.equal(doesMcpTokenAccessNote(folderScoped, { id: 'n3', folderId: 'f1' }), true);
  assert.equal(doesMcpTokenAccessNote(folderScoped, { id: 'n1', folderId: 'f2' }), false);
  assert.equal(formatMcpTokenLinkSummary(folderScoped, folders, notes), 'Linked: Backend');

  const noteScoped = { allowedFolderIds: [], allowedNoteIds: ['n2'] };
  assert.equal(doesMcpTokenAccessFolder(noteScoped, 'f1'), false);
  assert.equal(doesMcpTokenAccessNote(noteScoped, { id: 'n2', folderId: null }), true);
  assert.equal(formatMcpTokenLinkSummary(noteScoped, folders, notes), 'Linked: Root Ideas');

  const multiScoped = { allowedFolderIds: ['f1', 'f2', '__root__'], allowedNoteIds: ['n1'] };
  assert.equal(
    formatMcpTokenLinkSummary(multiScoped, folders, notes),
    'Linked: Backend, Auth +2 more',
  );

  const emptyScoped = { allowedFolderIds: [], allowedNoteIds: [] };
  assert.equal(formatMcpTokenLinkSummary(emptyScoped, folders, notes), 'No folders or notes linked');
});

test('archived notes are excluded from active folder tree, tags, and default search but listed by getArchivedNotes', () => {
  const withArchived: NoteItem[] = [
    ...notes,
    {
      id: 'n_arch',
      title: 'Old Sprint Notes',
      content: 'Retrospective notes #retro',
      folderId: 'f1',
      tags: ['sprint'],
      createdAt: now,
      updatedAt: now + 30,
      archived: true,
      archivedAt: now + 50,
      version: 2,
    },
  ];

  const tree = buildFolderTree(folders, withArchived);
  const backendIds = collectFolderTreeNoteIds(tree.roots[0]);
  assert.equal(backendIds.includes('n_arch'), false);

  const archived = getArchivedNotes(withArchived);
  assert.equal(archived.length, 1);
  assert.equal(archived[0].id, 'n_arch');

  const tags = collectVaultTags(withArchived);
  assert.equal(tags.some((t) => t.tag === 'retro' || t.tag === 'sprint'), false);

  assert.equal(filterNotes(withArchived, 'Old Sprint', null).length, 0);
  assert.equal(
    filterNotes(withArchived, 'Old Sprint', null, { includeArchived: true }).length,
    1,
  );
});

test('buildArchivedTree preserves archived folder hierarchy, and getFolderPathOptions builds nested subfolder paths', () => {
  const nestedFolders: FolderItem[] = [
    ...folders,
    { id: 'f_sub', name: 'A.1', parentId: 'f1', createdAt: now, updatedAt: now, version: 1, archived: true },
    { id: 'f_root_arch', name: 'Folder A', parentId: null, createdAt: now, updatedAt: now, version: 1, archived: true },
    { id: 'f_child_arch', name: 'A.2', parentId: 'f_root_arch', createdAt: now, updatedAt: now, version: 1, archived: true },
  ];
  const nestedNotes: NoteItem[] = [
    ...notes,
    {
      id: 'n_in_arch_folder',
      title: 'Subfolder Brainstorm',
      content: 'Deep notes',
      folderId: 'f_child_arch',
      tags: [],
      createdAt: now,
      updatedAt: now + 40,
      archived: true,
      archivedAt: now + 40,
      version: 1,
    },
  ];

  // Active path options only show active folders and allow excluding a folder + its descendants
  const options = getFolderPathOptions(nestedFolders);
  assert.deepEqual(
    options.map((o) => o.label),
    ['Backend', 'Backend / Auth'],
  );
  const excludedRoot = getFolderPathOptions(nestedFolders, 'f1');
  assert.deepEqual(excludedRoot, []);

  assert.deepEqual(collectAllDescendantFolderIds(nestedFolders, 'f_root_arch').sort(), [
    'f_child_arch',
    'f_root_arch',
  ]);

  const archivedTree = buildArchivedTree(nestedFolders, nestedNotes);
  assert.equal(archivedTree.roots.length, 2);
  const folderANode = archivedTree.roots.find((r) => r.folder.id === 'f_root_arch');
  assert.ok(folderANode);
  assert.equal(folderANode.children[0].folder.name, 'A.2');
  assert.equal(folderANode.children[0].notes[0].id, 'n_in_arch_folder');
});





