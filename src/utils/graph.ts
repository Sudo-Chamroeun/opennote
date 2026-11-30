import type { FolderColor, FolderItem, NoteItem, VaultIconId } from '../types';
import { extractWikilinks } from './markdown';
import { getAllNoteTags } from './vault';

export type GraphLayoutMode = 'horizon' | 'obsidian';

export interface GraphNode {
  id: string;
  kind: 'vault' | 'folder' | 'note';
  label: string;
  color: FolderColor;
  icon?: VaultIconId;
  parentId: string | null;
  folderId?: string | null;
  depth: number;
  degree: number;
  noteCount: number;
  tags: string[];
  updatedAt: number;
  x: number;
  y: number;
  angleRad?: number;
}

export interface GraphEdge {
  id: string;
  source: string;
  target: string;
  kind: 'hierarchy' | 'wikilink' | 'tag';
  label?: string;
}

export interface HorizonPetalGeometry {
  id: string;
  label: string;
  color: FolderColor;
  angleCenter: number;
  angleHalfSpan: number;
  innerRadius: number;
  outerRadius: number;
}

export interface BuildVaultGraphOptions {
  focusedFolderId?: string | null;
  searchQuery?: string;
  includeWikilinks?: boolean;
  includeTagLinks?: boolean;
  includeOrphans?: boolean;
  vaultLabel?: string;
}

export interface VaultGraphModel {
  nodes: GraphNode[];
  edges: GraphEdge[];
  petals: HorizonPetalGeometry[];
  maxRadius: number;
}

export const VAULT_CORE_ID = '__vault_core__';

export function buildVaultGraph(
  folders: FolderItem[],
  notes: NoteItem[],
  options: BuildVaultGraphOptions = {},
): VaultGraphModel {
  const {
    focusedFolderId = null,
    searchQuery = '',
    includeWikilinks = true,
    includeTagLinks = false,
    includeOrphans = true,
    vaultLabel = 'opennote',
  } = options;

  const activeFolders = folders.filter((f) => !f.deleted);
  const activeNotes = notes.filter((n) => !n.deleted);

  const folderById = new Map<string, FolderItem>(activeFolders.map((f) => [f.id, f]));

  // Scope by focusedFolderId if requested and valid
  let scopedFolderIds: Set<string> | null = null;
  if (focusedFolderId && folderById.has(focusedFolderId)) {
    scopedFolderIds = new Set<string>([focusedFolderId]);
    let changed = true;
    while (changed) {
      changed = false;
      for (const f of activeFolders) {
        if (f.parentId && scopedFolderIds.has(f.parentId) && !scopedFolderIds.has(f.id)) {
          scopedFolderIds.add(f.id);
          changed = true;
        }
      }
    }
  }

  let candidateFolders = scopedFolderIds
    ? activeFolders.filter((f) => scopedFolderIds!.has(f.id))
    : [...activeFolders];

  let candidateNotes = scopedFolderIds
    ? activeNotes.filter((n) => n.folderId && scopedFolderIds!.has(n.folderId))
    : [...activeNotes];

  // Filter orphans (root notes with no folder and no links) if hidden
  if (!includeOrphans && !scopedFolderIds) {
    const linkedTitles = new Set<string>();
    for (const n of activeNotes) {
      for (const wl of extractWikilinks(n.content)) {
        linkedTitles.add(wl.trim().toLowerCase());
      }
    }
    const noteOutgoing = new Set<string>();
    for (const n of activeNotes) {
      if (extractWikilinks(n.content).length > 0) {
        noteOutgoing.add(n.id);
      }
    }
    candidateNotes = candidateNotes.filter((n) => {
      if (n.folderId && folderById.has(n.folderId)) return true;
      if (noteOutgoing.has(n.id)) return true;
      if (linkedTitles.has((n.title || '').trim().toLowerCase())) return true;
      return false;
    });
  }

  // Apply searchQuery keeping matching notes, matching folders (with descendants), and ancestor folders
  const q = searchQuery.trim().toLowerCase();
  if (q) {
    const matchedFolderIds = new Set<string>();
    const matchedNoteIds = new Set<string>();

    for (const f of candidateFolders) {
      if (f.name.toLowerCase().includes(q)) {
        matchedFolderIds.add(f.id);
      }
    }

    // Include descendants of matched folders
    let addedDesc = true;
    while (addedDesc) {
      addedDesc = false;
      for (const f of candidateFolders) {
        if (f.parentId && matchedFolderIds.has(f.parentId) && !matchedFolderIds.has(f.id)) {
          matchedFolderIds.add(f.id);
          addedDesc = true;
        }
      }
    }

    for (const n of candidateNotes) {
      const tags = getAllNoteTags(n);
      const matchesNote =
        n.title.toLowerCase().includes(q) ||
        tags.some((t) => t.includes(q)) ||
        (n.folderId !== null && matchedFolderIds.has(n.folderId));
      if (matchesNote) {
        matchedNoteIds.add(n.id);
        let curFolderId = n.folderId;
        const guard = new Set<string>();
        while (curFolderId && folderById.has(curFolderId) && !guard.has(curFolderId)) {
          guard.add(curFolderId);
          matchedFolderIds.add(curFolderId);
          curFolderId = folderById.get(curFolderId)!.parentId;
        }
      }
    }

    // Also keep ancestors of matched folders
    for (const fid of Array.from(matchedFolderIds)) {
      let cur = folderById.get(fid)?.parentId ?? null;
      const guard = new Set<string>();
      while (cur && folderById.has(cur) && !guard.has(cur)) {
        guard.add(cur);
        matchedFolderIds.add(cur);
        cur = folderById.get(cur)!.parentId;
      }
    }

    candidateFolders = candidateFolders.filter((f) => matchedFolderIds.has(f.id));
    candidateNotes = candidateNotes.filter((n) => matchedNoteIds.has(n.id));
  }

  candidateFolders.sort((a, b) => a.name.localeCompare(b.name));
  candidateNotes.sort((a, b) => b.updatedAt - a.updatedAt);

  const candidateFolderIdSet = new Set(candidateFolders.map((f) => f.id));

  // Count direct + recursive notes inside each folder
  const noteCountMap = new Map<string, number>();
  for (const n of candidateNotes) {
    let cur = n.folderId;
    const guard = new Set<string>();
    while (cur && candidateFolderIdSet.has(cur) && !guard.has(cur)) {
      guard.add(cur);
      noteCountMap.set(cur, (noteCountMap.get(cur) ?? 0) + 1);
      cur = folderById.get(cur)?.parentId ?? null;
    }
  }

  const computeFolderDepth = (folder: FolderItem): number => {
    let d = 1;
    let cur = folder.parentId;
    const guard = new Set<string>([folder.id]);
    while (cur && candidateFolderIdSet.has(cur) && !guard.has(cur)) {
      guard.add(cur);
      d += 1;
      cur = folderById.get(cur)?.parentId ?? null;
    }
    return d;
  };

  const focusedFolder =
    focusedFolderId && candidateFolderIdSet.has(focusedFolderId)
      ? folderById.get(focusedFolderId)!
      : null;

  const nodes: GraphNode[] = [
    {
      id: VAULT_CORE_ID,
      kind: 'vault',
      label: focusedFolder ? focusedFolder.name : vaultLabel,
      color: (focusedFolder ? focusedFolder.color : 'emerald') ?? 'indigo',
      icon: focusedFolder?.icon && focusedFolder.icon !== 'default' ? focusedFolder.icon : 'gaia',
      parentId: null,
      depth: 0,
      degree: 0,
      noteCount: candidateNotes.length,
      tags: [],
      updatedAt: Date.now(),
      x: 0,
      y: 0,
    },
  ];

  const edges: GraphEdge[] = [];

  for (const folder of candidateFolders) {
    // If focusedFolder is active, focusedFolder becomes core hub, so skip duplicating it as a separate outer node
    if (focusedFolder && folder.id === focusedFolder.id) {
      continue;
    }

    const parentInScope =
      folder.parentId && candidateFolderIdSet.has(folder.parentId) ? folder.parentId : null;
    const parentId =
      focusedFolder && parentInScope === focusedFolder.id
        ? VAULT_CORE_ID
        : parentInScope ?? VAULT_CORE_ID;

    nodes.push({
      id: folder.id,
      kind: 'folder',
      label: folder.name,
      color: folder.color ?? 'indigo',
      icon: folder.icon,
      parentId,
      depth: focusedFolder ? Math.max(1, computeFolderDepth(folder) - 1) : computeFolderDepth(folder),
      degree: 0,
      noteCount: noteCountMap.get(folder.id) ?? 0,
      tags: [],
      updatedAt: folder.updatedAt,
      x: 0,
      y: 0,
    });

    edges.push({
      id: `edge-hier-${parentId}-${folder.id}`,
      source: parentId,
      target: folder.id,
      kind: 'hierarchy',
    });
  }

  for (const note of candidateNotes) {
    const rawFolderId =
      note.folderId && candidateFolderIdSet.has(note.folderId) ? note.folderId : null;
    const parentId =
      focusedFolder && rawFolderId === focusedFolder.id
        ? VAULT_CORE_ID
        : rawFolderId ?? VAULT_CORE_ID;

    const parentFolder = rawFolderId ? folderById.get(rawFolderId) : undefined;
    const parentDepth =
      parentId === VAULT_CORE_ID
        ? 0
        : nodes.find((n) => n.id === parentId)?.depth ?? 1;

    const noteTags = getAllNoteTags(note);
    nodes.push({
      id: note.id,
      kind: 'note',
      label: note.title || 'Untitled Note',
      color: note.color ?? parentFolder?.color ?? 'slate',
      icon: note.icon,
      parentId,
      folderId: note.folderId,
      depth: parentDepth + 1,
      degree: 0,
      noteCount: 0,
      tags: noteTags,
      updatedAt: note.updatedAt,
      x: 0,
      y: 0,
    });

    edges.push({
      id: `edge-hier-${parentId}-${note.id}`,
      source: parentId,
      target: note.id,
      kind: 'hierarchy',
    });
  }

  // Optional [[wikilink]] connections between notes
  if (includeWikilinks) {
    const noteByLowerTitle = new Map<string, NoteItem>();
    for (const n of candidateNotes) {
      const key = (n.title || '').trim().toLowerCase();
      if (key && !noteByLowerTitle.has(key)) {
        noteByLowerTitle.set(key, n);
      }
    }
    const seenPairs = new Set<string>();
    for (const n of candidateNotes) {
      const targets = extractWikilinks(n.content);
      for (const rawTitle of targets) {
        const targetNote = noteByLowerTitle.get(rawTitle.trim().toLowerCase());
        if (!targetNote || targetNote.id === n.id) continue;
        const pairKey = [n.id, targetNote.id].sort().join('::');
        if (seenPairs.has(pairKey)) continue;
        seenPairs.add(pairKey);
        edges.push({
          id: `edge-wl-${n.id}-${targetNote.id}`,
          source: n.id,
          target: targetNote.id,
          kind: 'wikilink',
          label: rawTitle,
        });
      }
    }
  }

  // Optional shared #tag connections between notes
  if (includeTagLinks) {
    const tagToNoteIds = new Map<string, string[]>();
    for (const node of nodes) {
      if (node.kind !== 'note') continue;
      for (const tag of node.tags) {
        const list = tagToNoteIds.get(tag) ?? [];
        list.push(node.id);
        tagToNoteIds.set(tag, list);
      }
    }
    const seenTagPairs = new Set<string>();
    for (const [tag, noteIds] of tagToNoteIds.entries()) {
      if (noteIds.length < 2 || noteIds.length > 16) continue;
      for (let i = 0; i < noteIds.length; i += 1) {
        for (let j = i + 1; j < noteIds.length; j += 1) {
          const a = noteIds[i];
          const b = noteIds[j];
          const pairKey = [a, b].sort().join('::');
          if (seenTagPairs.has(pairKey)) continue;
          seenTagPairs.add(pairKey);
          edges.push({
            id: `edge-tag-${tag}-${pairKey}`,
            source: a,
            target: b,
            kind: 'tag',
            label: `#${tag}`,
          });
        }
      }
    }
  }

  // Compute node degree
  const degreeMap = new Map<string, number>();
  for (const e of edges) {
    degreeMap.set(e.source, (degreeMap.get(e.source) ?? 0) + 1);
    degreeMap.set(e.target, (degreeMap.get(e.target) ?? 0) + 1);
  }
  for (const node of nodes) {
    node.degree = degreeMap.get(node.id) ?? 0;
  }

  const laidOut = computeHorizonRadialLayout(nodes, edges);
  return laidOut;
}

export function computeHorizonRadialLayout(
  inputNodes: GraphNode[],
  edges: GraphEdge[],
): VaultGraphModel {
  const nodes = inputNodes.map((n) => ({ ...n }));
  const nodeMap = new Map(nodes.map((n) => [n.id, n]));

  const childrenMap = new Map<string, GraphNode[]>();
  for (const n of nodes) {
    if (n.id === VAULT_CORE_ID) continue;
    const pid = n.parentId && nodeMap.has(n.parentId) ? n.parentId : VAULT_CORE_ID;
    const list = childrenMap.get(pid) ?? [];
    list.push(n);
    childrenMap.set(pid, list);
  }

  const coreNode = nodeMap.get(VAULT_CORE_ID);
  if (coreNode) {
    coreNode.x = 0;
    coreNode.y = 0;
    coreNode.angleRad = -Math.PI / 2;
  }

  const directChildren = childrenMap.get(VAULT_CORE_ID) ?? [];
  const topFolders = directChildren.filter((c) => c.kind === 'folder');
  const rootNotes = directChildren.filter((c) => c.kind === 'note');

  // Group rootNotes into sectors if any exist alongside folders, otherwise fan cleanly
  const hasRootNotesSector = rootNotes.length > 0 && topFolders.length > 0;
  const totalSectors = Math.max(1, topFolders.length + (hasRootNotesSector ? 1 : 0));

  const petals: HorizonPetalGeometry[] = [];
  let maxRadius = 320;

  if (topFolders.length === 0 && rootNotes.length > 0) {
    // Only root notes in vault/focus: place cleanly on orbital ring(s) around center
    const count = rootNotes.length;
    const perRing = 10;
    rootNotes.forEach((note, idx) => {
      const ring = Math.floor(idx / perRing);
      const idxInRing = idx % perRing;
      const itemsInThisRing = Math.min(perRing, count - ring * perRing);
      const r = 185 + ring * 95;
      const angle = -Math.PI / 2 + (idxInRing / itemsInThisRing) * Math.PI * 2;
      note.x = Math.cos(angle) * r;
      note.y = Math.sin(angle) * r;
      note.angleRad = angle;
      maxRadius = Math.max(maxRadius, r + 90);
    });
    return { nodes, edges, petals, maxRadius };
  }

  const sectorSpan = (Math.PI * 2) / totalSectors;
  const folderBaseRadius =
    topFolders.length <= 4 ? 200 : topFolders.length <= 8 ? 225 : 260;

  const placeSubtree = (
    parent: GraphNode,
    sectorCenter: number,
    sectorSpanRad: number,
    baseRadius: number,
  ): number => {
    const kids = childrenMap.get(parent.id) ?? [];
    const subFolders = kids.filter((k) => k.kind === 'folder');
    const childNotes = kids.filter((k) => k.kind === 'note');
    let branchMaxR = baseRadius + 80;

    // Place child notes in neat radial fan rows inside the folder's sector
    if (childNotes.length > 0) {
      const notesPerArc = Math.max(2, Math.min(5, Math.ceil((sectorSpanRad * 12) / Math.PI)));
      const noteLayerSpacing = 84;
      const usableSpan = Math.min(sectorSpanRad * 0.78, Math.PI * 0.42);

      childNotes.forEach((note, idx) => {
        const layer = Math.floor(idx / notesPerArc);
        const slot = idx % notesPerArc;
        const countInLayer = Math.min(notesPerArc, childNotes.length - layer * notesPerArc);
        const r = baseRadius + 134 + layer * noteLayerSpacing;

        const offsetFrac =
          countInLayer === 1 ? 0 : slot / (countInLayer - 1) - 0.5;
        const angle = sectorCenter + offsetFrac * usableSpan;

        note.x = Math.cos(angle) * r;
        note.y = Math.sin(angle) * r;
        note.angleRad = angle;
        branchMaxR = Math.max(branchMaxR, r + 68);
      });
    }

    // Place subfolders further out or sharing angular subdivisions
    if (subFolders.length > 0) {
      const subStartR =
        childNotes.length > 0
          ? baseRadius + 125 + Math.ceil(childNotes.length / 4) * 76
          : baseRadius + 135;
      const subSpan = (sectorSpanRad * 0.86) / subFolders.length;
      const firstCenter =
        sectorCenter - (subSpan * (subFolders.length - 1)) / 2;

      subFolders.forEach((sub, idx) => {
        const subAngle = firstCenter + idx * subSpan;
        sub.x = Math.cos(subAngle) * subStartR;
        sub.y = Math.sin(subAngle) * subStartR;
        sub.angleRad = subAngle;
        const subMax = placeSubtree(sub, subAngle, Math.max(subSpan, 0.34), subStartR);
        branchMaxR = Math.max(branchMaxR, subMax);
      });
    }

    return branchMaxR;
  };

  topFolders.forEach((folder, idx) => {
    const angle = -Math.PI / 2 + idx * sectorSpan;
    folder.x = Math.cos(angle) * folderBaseRadius;
    folder.y = Math.sin(angle) * folderBaseRadius;
    folder.angleRad = angle;

    const petalOuterR = placeSubtree(folder, angle, sectorSpan, folderBaseRadius);
    maxRadius = Math.max(maxRadius, petalOuterR + 40);

    petals.push({
      id: folder.id,
      label: folder.label,
      color: folder.color,
      angleCenter: angle,
      angleHalfSpan: Math.min(Math.PI / 5.2, sectorSpan * 0.43),
      innerRadius: 68,
      outerRadius: petalOuterR,
    });
  });

  if (hasRootNotesSector) {
    const idx = totalSectors - 1;
    const sectorCenter = -Math.PI / 2 + idx * sectorSpan;
    const perArc = Math.max(2, Math.min(4, rootNotes.length));
    const usableSpan = Math.min(sectorSpan * 0.72, Math.PI * 0.36);
    let rootSectorOuter = folderBaseRadius + 110;

    rootNotes.forEach((note, nIdx) => {
      const layer = Math.floor(nIdx / perArc);
      const slot = nIdx % perArc;
      const countInLayer = Math.min(perArc, rootNotes.length - layer * perArc);
      const r = folderBaseRadius + 30 + layer * 82;
      const offsetFrac = countInLayer === 1 ? 0 : slot / (countInLayer - 1) - 0.5;
      const angle = sectorCenter + offsetFrac * usableSpan;
      note.x = Math.cos(angle) * r;
      note.y = Math.sin(angle) * r;
      note.angleRad = angle;
      rootSectorOuter = Math.max(rootSectorOuter, r + 64);
    });

    maxRadius = Math.max(maxRadius, rootSectorOuter + 40);
    petals.push({
      id: '__root_notes__',
      label: 'Vault Notes',
      color: 'slate',
      angleCenter: sectorCenter,
      angleHalfSpan: Math.min(Math.PI / 5.5, sectorSpan * 0.4),
      innerRadius: 68,
      outerRadius: rootSectorOuter,
    });
  }

  return { nodes, edges, petals, maxRadius };
}

export function computeObsidianForceLayout(
  inputNodes: GraphNode[],
  edges: GraphEdge[],
): GraphNode[] {
  const nodes = inputNodes.map((n) => ({ ...n }));
  if (nodes.length <= 1) return nodes;

  const indexById = new Map(nodes.map((n, i) => [n.id, i]));
  const n = nodes.length;
  const vx = new Float64Array(n);
  const vy = new Float64Array(n);

  // Start from horizon layout or deterministic golden spiral if nodes are at (0,0)
  for (let i = 0; i < n; i += 1) {
    if (nodes[i].id !== VAULT_CORE_ID && nodes[i].x === 0 && nodes[i].y === 0) {
      const theta = i * 2.399963229728653;
      const r = 90 + Math.sqrt(i) * 58;
      nodes[i].x = Math.cos(theta) * r;
      nodes[i].y = Math.sin(theta) * r;
    }
  }

  const iterations = 135;
  const repulsionK = 26000;

  for (let iter = 0; iter < iterations; iter += 1) {
    const cooling = 1 - iter / (iterations * 1.15);

    // Pairwise Coulomb repulsion
    for (let i = 0; i < n; i += 1) {
      for (let j = i + 1; j < n; j += 1) {
        let dx = nodes[j].x - nodes[i].x;
        let dy = nodes[j].y - nodes[i].y;
        let distSq = dx * dx + dy * dy;
        if (distSq < 64) {
          const fallbackAngle = ((i * 7 + j * 13) % 360) * (Math.PI / 180);
          dx = Math.cos(fallbackAngle) * 8;
          dy = Math.sin(fallbackAngle) * 8;
          distSq = 64;
        }
        const dist = Math.sqrt(distSq);
        const minGap =
          nodes[i].kind === 'folder' || nodes[j].kind === 'folder' ? 92 : 66;
        const boost = dist < minGap ? 2.1 : 1;
        const force = (repulsionK * boost) / distSq;
        const fx = (dx / dist) * force;
        const fy = (dy / dist) * force;

        vx[i] -= fx;
        vy[i] -= fy;
        vx[j] += fx;
        vy[j] += fy;
      }
    }

    // Spring attraction along edges
    for (const edge of edges) {
      const si = indexById.get(edge.source);
      const ti = indexById.get(edge.target);
      if (si === undefined || ti === undefined) continue;

      const dx = nodes[ti].x - nodes[si].x;
      const dy = nodes[ti].y - nodes[si].y;
      const dist = Math.max(1, Math.hypot(dx, dy));

      const restLen =
        edge.kind === 'hierarchy' ? 118 : edge.kind === 'wikilink' ? 145 : 195;
      const stiffness =
        edge.kind === 'hierarchy' ? 0.085 : edge.kind === 'wikilink' ? 0.055 : 0.025;

      const force = (dist - restLen) * stiffness;
      const fx = (dx / dist) * force;
      const fy = (dy / dist) * force;

      vx[si] += fx;
      vy[si] += fy;
      vx[ti] -= fx;
      vy[ti] -= fy;
    }

    // Gentle centering gravity & position update (pin core gently toward origin)
    for (let i = 0; i < n; i += 1) {
      const gravity = nodes[i].id === VAULT_CORE_ID ? 0.08 : 0.012;
      vx[i] = (vx[i] - nodes[i].x * gravity) * 0.78;
      vy[i] = (vy[i] - nodes[i].y * gravity) * 0.78;

      const stepMax = 28 * cooling + 3;
      const mag = Math.hypot(vx[i], vy[i]);
      if (mag > stepMax) {
        vx[i] = (vx[i] / mag) * stepMax;
        vy[i] = (vy[i] / mag) * stepMax;
      }

      if (nodes[i].id === VAULT_CORE_ID) {
        nodes[i].x += vx[i] * 0.15;
        nodes[i].y += vy[i] * 0.15;
      } else {
        nodes[i].x += vx[i];
        nodes[i].y += vy[i];
      }
    }
  }

  return nodes;
}
