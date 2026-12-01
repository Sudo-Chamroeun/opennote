import type {
  AuthSession,
  FolderColor,
  FolderItem,
  McpAccessLevel,
  NoteItem,
} from '../types';
import { extractConceptBlocksFromMarkdown } from './diagram';
import { extractInlineTags } from './markdown';

export const FOLDER_COLORS: Record<
  FolderColor,
  { label: string; swatch: string; iconClass: string }
> = {
  indigo: {
    label: 'Indigo',
    swatch: '#6366f1',
    iconClass: 'text-indigo-500 dark:text-indigo-400',
  },
  sky: {
    label: 'Sky',
    swatch: '#0ea5e9',
    iconClass: 'text-sky-500 dark:text-sky-400',
  },
  teal: {
    label: 'Teal',
    swatch: '#14b8a6',
    iconClass: 'text-teal-500 dark:text-teal-400',
  },
  emerald: {
    label: 'Emerald',
    swatch: '#10b981',
    iconClass: 'text-emerald-500 dark:text-emerald-400',
  },
  amber: {
    label: 'Amber',
    swatch: '#f59e0b',
    iconClass: 'text-amber-500 dark:text-amber-400',
  },
  rose: {
    label: 'Rose',
    swatch: '#f43f5e',
    iconClass: 'text-rose-500 dark:text-rose-400',
  },
  violet: {
    label: 'Violet',
    swatch: '#8b5cf6',
    iconClass: 'text-violet-500 dark:text-violet-400',
  },
  slate: {
    label: 'Slate',
    swatch: '#64748b',
    iconClass: 'text-slate-500 dark:text-slate-400',
  },
};

export interface FolderTreeNode {
  folder: FolderItem;
  children: FolderTreeNode[];
  notes: NoteItem[];
}

export function buildFolderTree(
  folders: FolderItem[],
  notes: NoteItem[],
): { roots: FolderTreeNode[]; rootNotes: NoteItem[] } {
  const activeFolders = folders.filter((f) => !f.deleted && !f.archived);
  const activeNotes = notes.filter((n) => !n.deleted && !n.archived);

  const nodeMap = new Map<string, FolderTreeNode>();
  for (const folder of activeFolders) {
    nodeMap.set(folder.id, { folder, children: [], notes: [] });
  }

  const roots: FolderTreeNode[] = [];
  for (const folder of activeFolders) {
    const node = nodeMap.get(folder.id)!;
    if (folder.parentId && nodeMap.has(folder.parentId) && folder.parentId !== folder.id) {
      nodeMap.get(folder.parentId)!.children.push(node);
    } else {
      roots.push(node);
    }
  }

  const rootNotes: NoteItem[] = [];
  for (const note of activeNotes) {
    if (note.folderId && nodeMap.has(note.folderId)) {
      nodeMap.get(note.folderId)!.notes.push(note);
    } else {
      rootNotes.push(note);
    }
  }

  const sortTree = (list: FolderTreeNode[]) => {
    list.sort((a, b) => a.folder.name.localeCompare(b.folder.name));
    for (const item of list) {
      item.notes.sort((a, b) => b.updatedAt - a.updatedAt);
      sortTree(item.children);
    }
  };

  sortTree(roots);
  rootNotes.sort((a, b) => b.updatedAt - a.updatedAt);

  return { roots, rootNotes };
}

export function buildArchivedTree(
  folders: FolderItem[],
  notes: NoteItem[],
): { roots: FolderTreeNode[]; rootNotes: NoteItem[] } {
  const archivedFolders = folders.filter((f) => !f.deleted && Boolean(f.archived));
  const archivedNotes = notes.filter((n) => !n.deleted && Boolean(n.archived));

  const nodeMap = new Map<string, FolderTreeNode>();
  for (const folder of archivedFolders) {
    nodeMap.set(folder.id, { folder, children: [], notes: [] });
  }

  const roots: FolderTreeNode[] = [];
  for (const folder of archivedFolders) {
    const node = nodeMap.get(folder.id)!;
    if (folder.parentId && nodeMap.has(folder.parentId) && folder.parentId !== folder.id) {
      nodeMap.get(folder.parentId)!.children.push(node);
    } else {
      roots.push(node);
    }
  }

  const rootNotes: NoteItem[] = [];
  for (const note of archivedNotes) {
    if (note.folderId && nodeMap.has(note.folderId)) {
      nodeMap.get(note.folderId)!.notes.push(note);
    } else {
      rootNotes.push(note);
    }
  }

  const sortTree = (list: FolderTreeNode[]) => {
    list.sort((a, b) => a.folder.name.localeCompare(b.folder.name));
    for (const item of list) {
      item.notes.sort((a, b) => (b.archivedAt ?? b.updatedAt) - (a.archivedAt ?? a.updatedAt));
      sortTree(item.children);
    }
  };

  sortTree(roots);
  rootNotes.sort((a, b) => (b.archivedAt ?? b.updatedAt) - (a.archivedAt ?? a.updatedAt));

  return { roots, rootNotes };
}

export function getArchivedNotes(notes: NoteItem[]): NoteItem[] {
  return notes
    .filter((n) => !n.deleted && Boolean(n.archived))
    .sort((a, b) => (b.archivedAt ?? b.updatedAt) - (a.archivedAt ?? a.updatedAt));
}

export function collectAllDescendantFolderIds(
  folders: FolderItem[],
  rootFolderId: string,
): string[] {
  const activeFolders = folders.filter((f) => !f.deleted);
  const byParent = new Map<string, string[]>();
  for (const f of activeFolders) {
    if (!f.parentId) continue;
    const arr = byParent.get(f.parentId) ?? [];
    arr.push(f.id);
    byParent.set(f.parentId, arr);
  }
  const visited = new Set<string>();
  const stack = [rootFolderId];
  while (stack.length > 0) {
    const cur = stack.pop()!;
    if (visited.has(cur)) continue;
    visited.add(cur);
    for (const childId of byParent.get(cur) ?? []) {
      if (!visited.has(childId)) stack.push(childId);
    }
  }
  return Array.from(visited);
}

export function getFolderPathOptions(
  folders: FolderItem[],
  excludeFolderId?: string,
): Array<{ id: string; label: string; depth: number }> {
  const activeFolders = folders.filter((f) => !f.deleted && !f.archived);
  const excluded = excludeFolderId
    ? new Set(collectAllDescendantFolderIds(activeFolders, excludeFolderId))
    : new Set<string>();

  const nodeMap = new Map<string, { folder: FolderItem; children: FolderItem[] }>();
  for (const f of activeFolders) {
    if (!excluded.has(f.id)) {
      nodeMap.set(f.id, { folder: f, children: [] });
    }
  }

  const roots: FolderItem[] = [];
  for (const f of activeFolders) {
    if (excluded.has(f.id)) continue;
    if (f.parentId && nodeMap.has(f.parentId) && f.parentId !== f.id) {
      nodeMap.get(f.parentId)!.children.push(f);
    } else {
      roots.push(f);
    }
  }

  const out: Array<{ id: string; label: string; depth: number }> = [];
  const walk = (items: FolderItem[], prefix: string[], depth: number) => {
    const sorted = [...items].sort((a, b) => a.name.localeCompare(b.name));
    for (const item of sorted) {
      const pathParts = [...prefix, item.name];
      out.push({ id: item.id, label: pathParts.join(' / '), depth });
      const entry = nodeMap.get(item.id);
      if (entry && entry.children.length > 0) {
        walk(entry.children, pathParts, depth + 1);
      }
    }
  };
  walk(roots, [], 0);
  return out;
}

export function isDescendantFolder(
  folders: FolderItem[],
  candidateDescendantId: string,
  ancestorId: string,
): boolean {
  if (candidateDescendantId === ancestorId) return true;
  const map = new Map(folders.map((f) => [f.id, f]));
  let current = map.get(candidateDescendantId);
  const visited = new Set<string>();
  while (current && current.parentId && !visited.has(current.id)) {
    if (current.parentId === ancestorId) return true;
    visited.add(current.id);
    current = map.get(current.parentId);
  }
  return false;
}

export function getFolderBreadcrumbs(
  folders: FolderItem[],
  folderId: string | null,
  options?: { includeArchived?: boolean },
): FolderItem[] {
  if (!folderId) return [];
  const includeArchived = Boolean(options?.includeArchived);
  const map = new Map(
    folders
      .filter((f) => !f.deleted && (includeArchived || !f.archived))
      .map((f) => [f.id, f]),
  );
  const chain: FolderItem[] = [];
  const visited = new Set<string>();
  let curr = map.get(folderId);
  while (curr && !visited.has(curr.id)) {
    chain.unshift(curr);
    visited.add(curr.id);
    curr = curr.parentId ? map.get(curr.parentId) : undefined;
  }
  return chain;
}

export function getAllNoteTags(note: NoteItem): string[] {
  const merged = new Set<string>(note.tags.map((t) => t.toLowerCase()));
  for (const inlineTag of extractInlineTags(note.content)) {
    merged.add(inlineTag);
  }
  return Array.from(merged).sort();
}

export function collectVaultTags(notes: NoteItem[]): Array<{ tag: string; count: number }> {
  const counts = new Map<string, number>();
  for (const note of notes) {
    if (note.deleted || note.archived) continue;
    for (const tag of getAllNoteTags(note)) {
      counts.set(tag, (counts.get(tag) ?? 0) + 1);
    }
  }
  return Array.from(counts.entries())
    .map(([tag, count]) => ({ tag, count }))
    .sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag));
}

export function filterNotes(
  notes: NoteItem[],
  query: string,
  activeTag: string | null,
  options?: { includeArchived?: boolean },
): NoteItem[] {
  const q = query.trim().toLowerCase();
  const tagFilter = activeTag?.toLowerCase() ?? null;
  const includeArchived = Boolean(options?.includeArchived);

  return notes
    .filter((note) => {
      if (note.deleted) return false;
      if (!includeArchived && note.archived) return false;
      const tags = getAllNoteTags(note);
      if (tagFilter && !tags.includes(tagFilter)) return false;
      if (!q) return true;

      if (note.title.toLowerCase().includes(q)) return true;
      if (note.content.toLowerCase().includes(q)) return true;
      if (tags.some((t) => t.includes(q))) return true;

      const diagrams = extractConceptBlocksFromMarkdown(note.content);
      return diagrams.some(
        (d) =>
          d.title.toLowerCase().includes(q) ||
          d.nodes.some((n) => n.label.toLowerCase().includes(q)) ||
          d.edges.some((e) => (e.label ?? '').toLowerCase().includes(q)),
      );
    })
    .sort((a, b) => b.updatedAt - a.updatedAt);
}

export function mergeVersionedItems<T extends { id: string; updatedAt: number; version: number }>(
  localItems: T[],
  remoteItems: T[],
): T[] {
  const map = new Map<string, T>();
  for (const item of localItems) {
    map.set(item.id, item);
  }
  for (const remote of remoteItems) {
    const existing = map.get(remote.id);
    if (
      !existing ||
      remote.version > existing.version ||
      (remote.version === existing.version && remote.updatedAt > existing.updatedAt)
    ) {
      map.set(remote.id, remote);
    }
  }
  return Array.from(map.values());
}

export function collectShareSnapshot(
  targetType: 'note' | 'folder',
  targetId: string,
  folders: FolderItem[],
  notes: NoteItem[],
): { title: string; folders: FolderItem[]; notes: NoteItem[] } | null {
  if (targetType === 'note') {
    const note = notes.find((n) => n.id === targetId && !n.deleted);
    if (!note) return null;
    return {
      title: note.title || 'Untitled Note',
      folders: [],
      notes: [note],
    };
  }

  const rootFolder = folders.find((f) => f.id === targetId && !f.deleted && !f.archived);
  if (!rootFolder) return null;

  const activeFolders = folders.filter((f) => !f.deleted && !f.archived);
  const includedFolderIds = new Set<string>([rootFolder.id]);
  let expanded = true;
  while (expanded) {
    expanded = false;
    for (const f of activeFolders) {
      if (f.parentId && includedFolderIds.has(f.parentId) && !includedFolderIds.has(f.id)) {
        includedFolderIds.add(f.id);
        expanded = true;
      }
    }
  }

  const sharedFolders = activeFolders.filter((f) => includedFolderIds.has(f.id));
  const sharedNotes = notes.filter(
    (n) => !n.deleted && !n.archived && n.folderId !== null && includedFolderIds.has(n.folderId),
  );

  return {
    title: rootFolder.name || 'Shared Folder',
    folders: sharedFolders,
    notes: sharedNotes,
  };
}

export function collectFolderTreeNoteIds(node: FolderTreeNode): string[] {
  const ids: string[] = node.notes.map((n) => n.id);
  for (const child of node.children) {
    ids.push(...collectFolderTreeNoteIds(child));
  }
  return ids;
}

export function getEffectiveNoteMcpPermission(
  note: Pick<NoteItem, 'exposeToMcp' | 'mcpPermission'>,
): McpAccessLevel {
  if (note.mcpPermission === 'none') return 'none';
  if (note.mcpPermission === 'readwrite') return 'readwrite';
  if (note.mcpPermission === 'read') return 'read';
  return note.exposeToMcp ? 'read' : 'none';
}

export function getEffectiveNoteAllowDiagrams(
  note: Pick<NoteItem, 'exposeToMcp' | 'mcpPermission' | 'allowMcpDiagrams'>,
): boolean {
  return (
    getEffectiveNoteMcpPermission(note) === 'readwrite' && Boolean(note.allowMcpDiagrams)
  );
}

export function getEffectiveFolderMcpPermission(
  folder: Pick<FolderItem, 'mcpPermission'>,
  childStats?: { shared: number; readWriteCount: number },
): McpAccessLevel {
  if (folder.mcpPermission === 'none') return 'none';
  if (folder.mcpPermission === 'readwrite') return 'readwrite';
  if (folder.mcpPermission === 'read') return 'read';
  if (childStats && childStats.readWriteCount > 0) return 'readwrite';
  if (childStats && childStats.shared > 0) return 'read';
  return 'none';
}

export function collectFolderSubtreeIds(node: FolderTreeNode): string[] {
  const ids = [node.folder.id];
  for (const child of node.children) {
    ids.push(...collectFolderSubtreeIds(child));
  }
  return ids;
}

export function getFolderMcpStats(node: FolderTreeNode): {
  noteIds: string[];
  total: number;
  shared: number;
  readOnlyCount: number;
  readWriteCount: number;
  diagramCount: number;
  folderPermission: McpAccessLevel;
  folderAllowDiagrams: boolean;
  state: 'all' | 'some' | 'none';
} {
  const collectNotes = (cur: FolderTreeNode): NoteItem[] => [
    ...cur.notes,
    ...cur.children.flatMap(collectNotes),
  ];
  const all = collectNotes(node);
  const noteIds = all.map((n) => n.id);
  let readOnlyCount = 0;
  let readWriteCount = 0;
  let diagramCount = 0;
  for (const n of all) {
    const perm = getEffectiveNoteMcpPermission(n);
    if (perm === 'read') readOnlyCount += 1;
    if (perm === 'readwrite') {
      readWriteCount += 1;
      if (getEffectiveNoteAllowDiagrams(n)) {
        diagramCount += 1;
      }
    }
  }
  const shared = readOnlyCount + readWriteCount;
  const folderPermission = getEffectiveFolderMcpPermission(node.folder, {
    shared,
    readWriteCount,
  });
  const folderAllowDiagrams =
    folderPermission === 'readwrite' &&
    (node.folder.allowMcpDiagrams !== undefined
      ? Boolean(node.folder.allowMcpDiagrams)
      : diagramCount > 0);
  const state: 'all' | 'some' | 'none' =
    all.length === 0 || shared === 0 ? 'none' : shared === all.length ? 'all' : 'some';
  return {
    noteIds,
    total: all.length,
    shared,
    readOnlyCount,
    readWriteCount,
    diagramCount,
    folderPermission,
    folderAllowDiagrams,
    state,
  };
}

export function getSyncUserLabel(user?: AuthSession['user'] | null): string {
  if (!user) return 'Note Synced';
  const emailLocal = (user.email ?? '').split('@')[0]?.trim() ?? '';
  const emailFirstWord = emailLocal.split(/[._+\-\s]+/).find(Boolean) || emailLocal;

  if (user.authProvider === 'google') {
    if (emailFirstWord) return emailFirstWord;
    const nameFirstWord = (user.name ?? '').trim().split(/\s+/).find(Boolean);
    return nameFirstWord || 'Note Synced';
  }

  const username = (user.name ?? '').trim();
  if (username) return username;
  return emailFirstWord || 'Note Synced';
}

export interface TokenLinkScopeLike {
  allowedFolderIds?: string[] | null;
  allowedNoteIds?: string[] | null;
}

export function isMcpTokenScoped(token: TokenLinkScopeLike): boolean {
  return Array.isArray(token.allowedFolderIds) || Array.isArray(token.allowedNoteIds);
}

export function doesMcpTokenAccessFolder(
  token: TokenLinkScopeLike,
  folderId: string,
): boolean {
  if (!isMcpTokenScoped(token)) return true;
  return Boolean(token.allowedFolderIds?.includes(folderId));
}

export function doesMcpTokenAccessNote(
  token: TokenLinkScopeLike,
  note: Pick<NoteItem, 'id' | 'folderId'>,
): boolean {
  if (!isMcpTokenScoped(token)) return true;
  if (token.allowedNoteIds?.includes(note.id)) return true;
  const folderKey = note.folderId || '__root__';
  return Boolean(token.allowedFolderIds?.includes(folderKey));
}

export function formatMcpTokenLinkSummary(
  token: TokenLinkScopeLike,
  folders: Pick<FolderItem, 'id' | 'name' | 'deleted' | 'archived'>[],
  notes: Pick<NoteItem, 'id' | 'title' | 'deleted' | 'archived'>[],
): string {
  if (!isMcpTokenScoped(token)) return 'All shared folders & notes';
  const activeFolders = new Map(
    folders.filter((f) => !f.deleted && !f.archived).map((f) => [f.id, f.name]),
  );
  const activeNotes = new Map(
    notes
      .filter((n) => !n.deleted && !n.archived)
      .map((n) => [n.id, n.title || 'Untitled Note']),
  );

  const folderNames: string[] = [];
  for (const fid of token.allowedFolderIds ?? []) {
    if (fid === '__root__') {
      folderNames.push('Root (Unfiled)');
    } else if (activeFolders.has(fid)) {
      folderNames.push(activeFolders.get(fid)!);
    }
  }

  const noteNames: string[] = [];
  for (const nid of token.allowedNoteIds ?? []) {
    if (activeNotes.has(nid)) {
      noteNames.push(activeNotes.get(nid)!);
    }
  }

  const combined = [...folderNames, ...noteNames];
  if (combined.length === 0) return 'No folders or notes linked';
  if (combined.length <= 2) return `Linked: ${combined.join(', ')}`;
  return `Linked: ${combined.slice(0, 2).join(', ')} +${combined.length - 2} more`;
}


