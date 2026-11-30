import test from 'node:test';
import assert from 'node:assert/strict';
import type { FolderItem, NoteItem } from '../types';
import {
  VAULT_CORE_ID,
  buildVaultGraph,
  computeObsidianForceLayout,
} from './graph';

const now = 1_700_000_000_000;

const sampleFolders: FolderItem[] = [
  { id: 'f_eng', name: 'Engineering', parentId: null, color: 'sky', icon: 'signal', createdAt: now, updatedAt: now, version: 1 },
  { id: 'f_arch', name: 'Architecture', parentId: 'f_eng', color: 'violet', icon: 'cyberhex', createdAt: now, updatedAt: now, version: 1 },
  { id: 'f_chem', name: 'Chemistry', parentId: null, color: 'emerald', icon: 'benzene', createdAt: now, updatedAt: now, version: 1 },
  { id: 'f_del', name: 'Deleted', parentId: null, color: 'rose', createdAt: now, updatedAt: now, version: 1, deleted: true },
];

const sampleNotes: NoteItem[] = [
  {
    id: 'n_api',
    title: 'API Gateway',
    content: 'Connects to [[Molecule Notes]] #architecture',
    folderId: 'f_arch',
    color: 'sky',
    icon: 'orbit',
    tags: ['backend'],
    createdAt: now,
    updatedAt: now,
    version: 1,
  },
  {
    id: 'n_mol',
    title: 'Molecule Notes',
    content: 'Ring stability #architecture',
    folderId: 'f_chem',
    color: 'emerald',
    icon: 'crystal',
    tags: ['lab'],
    createdAt: now,
    updatedAt: now,
    version: 1,
  },
  {
    id: 'n_root',
    title: 'Quick Scratchpad',
    content: 'Standalone thought',
    folderId: null,
    tags: [],
    createdAt: now,
    updatedAt: now,
    version: 1,
  },
  {
    id: 'n_deleted',
    title: 'Old Trash',
    content: 'Removed',
    folderId: 'f_eng',
    tags: [],
    createdAt: now,
    updatedAt: now,
    version: 1,
    deleted: true,
  },
];

test('buildVaultGraph creates Vault core, folder branches, nested notes, and wikilinks while excluding deleted items', () => {
  const graph = buildVaultGraph(sampleFolders, sampleNotes, {
    includeWikilinks: true,
    includeTagLinks: true,
    includeOrphans: true,
    vaultLabel: 'calz',
  });

  const ids = new Set(graph.nodes.map((n) => n.id));
  assert.ok(ids.has(VAULT_CORE_ID));
  assert.ok(ids.has('f_eng'));
  assert.ok(ids.has('f_arch'));
  assert.ok(ids.has('f_chem'));
  assert.ok(ids.has('n_api'));
  assert.ok(ids.has('n_mol'));
  assert.ok(ids.has('n_root'));
  assert.equal(ids.has('f_del'), false);
  assert.equal(ids.has('n_deleted'), false);

  const core = graph.nodes.find((n) => n.id === VAULT_CORE_ID)!;
  assert.equal(core.label, 'calz');
  assert.equal(core.x, 0);
  assert.equal(core.y, 0);

  const eng = graph.nodes.find((n) => n.id === 'f_eng')!;
  assert.equal(eng.noteCount, 1);
  assert.equal(eng.icon, 'signal');
  assert.ok(Math.hypot(eng.x, eng.y) > 100);

  // Wikilink edge from n_api -> n_mol and shared #architecture tag
  const wlEdge = graph.edges.find(
    (e) => e.kind === 'wikilink' && e.source === 'n_api' && e.target === 'n_mol',
  );
  assert.ok(wlEdge);

  // Horizon petals cover the top-level folders + root notes sector
  assert.equal(graph.petals.length, 3);
  assert.ok(graph.maxRadius >= 320);
});

test('buildVaultGraph respects focusedFolderId and searchQuery filtering', () => {
  const scoped = buildVaultGraph(sampleFolders, sampleNotes, {
    focusedFolderId: 'f_eng',
    includeWikilinks: true,
  });

  const scopedIds = new Set(scoped.nodes.map((n) => n.id));
  assert.ok(scopedIds.has(VAULT_CORE_ID));
  assert.ok(scopedIds.has('f_arch'));
  assert.ok(scopedIds.has('n_api'));
  assert.equal(scopedIds.has('f_chem'), false);
  assert.equal(scopedIds.has('n_mol'), false);
  assert.equal(scoped.nodes.find((n) => n.id === VAULT_CORE_ID)?.label, 'Engineering');

  const searched = buildVaultGraph(sampleFolders, sampleNotes, {
    searchQuery: 'Molecule',
  });
  const searchedIds = new Set(searched.nodes.map((n) => n.id));
  assert.ok(searchedIds.has('n_mol'));
  assert.ok(searchedIds.has('f_chem'));
  assert.equal(searchedIds.has('n_api'), false);
});

test('computeObsidianForceLayout produces finite non-overlapping coordinates', () => {
  const graph = buildVaultGraph(sampleFolders, sampleNotes, {
    includeWikilinks: true,
    includeTagLinks: true,
  });

  const laidOut = computeObsidianForceLayout(graph.nodes, graph.edges);
  assert.equal(laidOut.length, graph.nodes.length);

  for (const node of laidOut) {
    assert.ok(Number.isFinite(node.x));
    assert.ok(Number.isFinite(node.y));
  }

  for (let i = 0; i < laidOut.length; i += 1) {
    for (let j = i + 1; j < laidOut.length; j += 1) {
      const dist = Math.hypot(laidOut[i].x - laidOut[j].x, laidOut[i].y - laidOut[j].y);
      assert.ok(dist > 25, `Expected ${laidOut[i].id} and ${laidOut[j].id} not to overlap`);
    }
  }
});
