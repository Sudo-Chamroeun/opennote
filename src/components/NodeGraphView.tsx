import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Crosshair,
  ExternalLink,
  FilePlus2,
  FolderOpen,
  GitBranch,
  Hash,
  Link2,
  Maximize2,
  Orbit,
  RotateCcw,
  Search,
  Sparkles,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { FolderColor, FolderItem, NoteItem, ThemeMode } from '../types';
import {
  VAULT_CORE_ID,
  buildVaultGraph,
  computeObsidianForceLayout,
  type GraphEdge,
  type GraphLayoutMode,
  type GraphNode,
  type HorizonPetalGeometry,
} from '../utils/graph';
import { getVaultIconMeta } from '../utils/icons';
import { FOLDER_COLORS } from '../utils/vault';
import { VaultIcon, renderVaultIconGlyphNodes } from './VaultIcons';

interface NodeGraphViewProps {
  folders: FolderItem[];
  notes: NoteItem[];
  activeNoteId: string | null;
  theme: ThemeMode;
  vaultLabel: string;
  onOpenNote: (noteId: string) => void;
  onCreateNoteInFolder: (folderId: string | null) => void;
}

function getHexagonPoints(cx: number, cy: number, radius: number): string {
  const pts: string[] = [];
  for (let i = 0; i < 6; i += 1) {
    const angle = (Math.PI / 180) * (60 * i - 30);
    pts.push(`${(cx + radius * Math.cos(angle)).toFixed(2)},${(cy + radius * Math.sin(angle)).toFixed(2)}`);
  }
  return pts.join(' ');
}

function getWebRingPoints(radius: number, sides = 12): string {
  const pts: string[] = [];
  for (let i = 0; i < sides; i += 1) {
    const angle = -Math.PI / 2 + (i / sides) * Math.PI * 2;
    pts.push(`${(Math.cos(angle) * radius).toFixed(2)},${(Math.sin(angle) * radius).toFixed(2)}`);
  }
  return pts.join(' ');
}

function buildPetalOutlinePath(petal: HorizonPetalGeometry, scaleFactor = 1): string {
  const { angleCenter, angleHalfSpan, innerRadius, outerRadius } = petal;
  const rIn = innerRadius;
  const rOut = innerRadius + (outerRadius - innerRadius) * scaleFactor;
  const half = angleHalfSpan * (0.45 + 0.55 * scaleFactor);

  const leftEdgeAngle = angleCenter - half * 0.34;
  const rightEdgeAngle = angleCenter + half * 0.34;
  const leftWideAngle = angleCenter - half;
  const rightWideAngle = angleCenter + half;
  const midR = rIn + (rOut - rIn) * 0.62;
  const tipR = rOut + 24 * scaleFactor;

  const p0x = Math.cos(leftEdgeAngle) * rIn;
  const p0y = Math.sin(leftEdgeAngle) * rIn;
  const p1x = Math.cos(leftWideAngle) * midR;
  const p1y = Math.sin(leftWideAngle) * midR;
  const tipX = Math.cos(angleCenter) * tipR;
  const tipY = Math.sin(angleCenter) * tipR;
  const p2x = Math.cos(rightWideAngle) * midR;
  const p2y = Math.sin(rightWideAngle) * midR;
  const p3x = Math.cos(rightEdgeAngle) * rIn;
  const p3y = Math.sin(rightEdgeAngle) * rIn;

  return `M ${p0x.toFixed(1)} ${p0y.toFixed(1)} Q ${p1x.toFixed(1)} ${p1y.toFixed(1)} ${tipX.toFixed(1)} ${tipY.toFixed(1)} Q ${p2x.toFixed(1)} ${p2y.toFixed(1)} ${p3x.toFixed(1)} ${p3y.toFixed(1)}`;
}

function buildPetalWebRings(petal: HorizonPetalGeometry): string[] {
  const rungs = [0.28, 0.52, 0.76, 0.98];
  return rungs.map((frac) => {
    const rLeft = petal.innerRadius + (petal.outerRadius - petal.innerRadius) * frac;
    const half = petal.angleHalfSpan * (0.28 + 0.7 * frac);
    const a1 = petal.angleCenter - half;
    const aM = petal.angleCenter;
    const a2 = petal.angleCenter + half;
    const rMid = rLeft * (1 + 0.08 * frac);
    const x1 = (Math.cos(a1) * rLeft).toFixed(1);
    const y1 = (Math.sin(a1) * rLeft).toFixed(1);
    const xm = (Math.cos(aM) * rMid).toFixed(1);
    const ym = (Math.sin(aM) * rMid).toFixed(1);
    const x2 = (Math.cos(a2) * rLeft).toFixed(1);
    const y2 = (Math.sin(a2) * rLeft).toFixed(1);
    return `M ${x1} ${y1} L ${xm} ${ym} L ${x2} ${y2}`;
  });
}

export const NodeGraphView: React.FC<NodeGraphViewProps> = ({
  folders,
  notes,
  activeNoteId,
  theme,
  vaultLabel,
  onOpenNote,
  onCreateNoteInFolder,
}) => {
  const [layoutMode, setLayoutMode] = useState<GraphLayoutMode>('horizon');
  const [focusedFolderId, setFocusedFolderId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [includeWikilinks, setIncludeWikilinks] = useState(true);
  const [includeTagLinks, setIncludeTagLinks] = useState(false);
  const [includeOrphans, setIncludeOrphans] = useState(true);

  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(activeNoteId);
  const [hoveredNodeId, setHoveredNodeId] = useState<string | null>(null);
  const [dragOverrides, setDragOverrides] = useState<Record<string, { x: number; y: number }>>({});

  // Camera transform in SVG pixel space relative to container center
  const [zoom, setZoom] = useState(0.86);
  const [pan, setPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [viewportSize, setViewportSize] = useState<{ width: number; height: number }>({
    width: 960,
    height: 640,
  });

  const svgRef = useRef<SVGSVGElement | null>(null);
  const dragSessionRef = useRef<{
    type: 'pan' | 'node';
    nodeId?: string;
    startClientX: number;
    startClientY: number;
    origPanX: number;
    origPanY: number;
    origNodeX: number;
    origNodeY: number;
    moved: boolean;
  } | null>(null);

  const activeFolders = useMemo(
    () => folders.filter((f) => !f.deleted).sort((a, b) => a.name.localeCompare(b.name)),
    [folders],
  );
  const activeNotes = useMemo(() => notes.filter((n) => !n.deleted), [notes]);
  const noteMap = useMemo(() => new Map(activeNotes.map((n) => [n.id, n])), [activeNotes]);
  const folderMap = useMemo(() => new Map(activeFolders.map((f) => [f.id, f])), [activeFolders]);

  const baseGraph = useMemo(
    () =>
      buildVaultGraph(folders, notes, {
        focusedFolderId,
        searchQuery,
        includeWikilinks,
        includeTagLinks,
        includeOrphans,
        vaultLabel,
      }),
    [folders, notes, focusedFolderId, searchQuery, includeWikilinks, includeTagLinks, includeOrphans, vaultLabel],
  );

  const layoutNodes = useMemo(() => {
    const arranged =
      layoutMode === 'obsidian'
        ? computeObsidianForceLayout(baseGraph.nodes, baseGraph.edges)
        : baseGraph.nodes;

    return arranged.map((n) => {
      const override = dragOverrides[n.id];
      return override ? { ...n, x: override.x, y: override.y } : n;
    });
  }, [baseGraph, layoutMode, dragOverrides]);

  const nodeById = useMemo(() => new Map(layoutNodes.map((n) => [n.id, n])), [layoutNodes]);

  // Observe container dimensions to fit centered view smoothly
  useEffect(() => {
    const el = svgRef.current;
    if (!el) return;
    const updateSize = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        setViewportSize({ width: rect.width, height: rect.height });
      }
    };
    updateSize();
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(updateSize);
      ro.observe(el);
      return () => ro.disconnect();
    }
    return undefined;
  }, []);

  const handleFitView = useCallback(() => {
    if (layoutNodes.length === 0) {
      setPan({ x: 0, y: 0 });
      setZoom(0.9);
      return;
    }
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const n of layoutNodes) {
      minX = Math.min(minX, n.x - 75);
      maxX = Math.max(maxX, n.x + 75);
      minY = Math.min(minY, n.y - 60);
      maxY = Math.max(maxY, n.y + 60);
    }
    const spanW = Math.max(240, maxX - minX);
    const spanH = Math.max(240, maxY - minY);
    const fitScale = Math.min(
      (viewportSize.width * 0.84) / spanW,
      (viewportSize.height * 0.84) / spanH,
      1.35,
    );
    const cx = (minX + maxX) / 2;
    const cy = (minY + maxY) / 2;
    setZoom(Math.max(0.32, Number(fitScale.toFixed(2))));
    setPan({ x: -cx * fitScale, y: -cy * fitScale });
  }, [layoutNodes, viewportSize]);

  // Auto-fit when switching layout or folder scope
  useEffect(() => {
    setDragOverrides({});
  }, [layoutMode, focusedFolderId]);

  const highlightTargetId = hoveredNodeId ?? selectedNodeId;
  const connectedNodeIds = useMemo(() => {
    if (!highlightTargetId) return null;
    const set = new Set<string>([highlightTargetId]);
    for (const edge of baseGraph.edges) {
      if (edge.source === highlightTargetId) set.add(edge.target);
      if (edge.target === highlightTargetId) set.add(edge.source);
    }
    return set;
  }, [highlightTargetId, baseGraph.edges]);

  const selectedNode: GraphNode | null = selectedNodeId
    ? nodeById.get(selectedNodeId) ?? null
    : null;

  const selectedNote = selectedNode?.kind === 'note' ? noteMap.get(selectedNode.id) ?? null : null;
  const selectedFolder =
    selectedNode?.kind === 'folder' ? folderMap.get(selectedNode.id) ?? null : null;

  const selectedFolderNotes = useMemo(() => {
    if (!selectedFolder) return [];
    return activeNotes
      .filter((n) => n.folderId === selectedFolder.id)
      .sort((a, b) => b.updatedAt - a.updatedAt);
  }, [selectedFolder, activeNotes]);

  const selectedNoteConnections = useMemo(() => {
    if (!selectedNote) return { neighbors: [] as GraphNode[], folderName: 'Root' };
    const neighborIds = new Set<string>();
    for (const edge of baseGraph.edges) {
      if (edge.kind === 'hierarchy') continue;
      if (edge.source === selectedNote.id) neighborIds.add(edge.target);
      if (edge.target === selectedNote.id) neighborIds.add(edge.source);
    }
    const neighbors = Array.from(neighborIds)
      .map((id) => nodeById.get(id))
      .filter((n): n is GraphNode => Boolean(n));
    const folderName = selectedNote.folderId
      ? folderMap.get(selectedNote.folderId)?.name ?? 'Root'
      : 'Root';
    return { neighbors, folderName };
  }, [selectedNote, baseGraph.edges, nodeById, folderMap]);

  const handleWheel = (e: React.WheelEvent<SVGSVGElement>) => {
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.1 : 0.91;
    setZoom((prev) => Math.max(0.28, Math.min(2.6, Number((prev * factor).toFixed(3)))));
  };

  const handleCanvasPointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragSessionRef.current = {
      type: 'pan',
      startClientX: e.clientX,
      startClientY: e.clientY,
      origPanX: pan.x,
      origPanY: pan.y,
      origNodeX: 0,
      origNodeY: 0,
      moved: false,
    };
  };

  const handleNodePointerDown = (e: React.PointerEvent<SVGGElement>, node: GraphNode) => {
    e.stopPropagation();
    if (e.button !== 0) return;
    svgRef.current?.setPointerCapture(e.pointerId);
    dragSessionRef.current = {
      type: 'node',
      nodeId: node.id,
      startClientX: e.clientX,
      startClientY: e.clientY,
      origPanX: pan.x,
      origPanY: pan.y,
      origNodeX: node.x,
      origNodeY: node.y,
      moved: false,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const sess = dragSessionRef.current;
    if (!sess) return;
    const dx = e.clientX - sess.startClientX;
    const dy = e.clientY - sess.startClientY;
    if (Math.hypot(dx, dy) > 3) {
      sess.moved = true;
    }

    if (sess.type === 'pan') {
      setPan({ x: sess.origPanX + dx, y: sess.origPanY + dy });
    } else if (sess.type === 'node' && sess.nodeId) {
      setDragOverrides((prev) => ({
        ...prev,
        [sess.nodeId!]: {
          x: sess.origNodeX + dx / zoom,
          y: sess.origNodeY + dy / zoom,
        },
      }));
    }
  };

  const handlePointerUp = (e: React.PointerEvent<SVGSVGElement>) => {
    const sess = dragSessionRef.current;
    dragSessionRef.current = null;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    if (sess && sess.type === 'pan' && !sess.moved) {
      setSelectedNodeId(null);
    }
  };

  const isDark = theme === 'dark';
  const webStroke = isDark ? 'rgba(148, 163, 184, 0.14)' : 'rgba(100, 116, 139, 0.16)';
  const spokeStroke = isDark ? 'rgba(56, 189, 248, 0.16)' : 'rgba(71, 85, 105, 0.14)';
  const labelColor = isDark ? '#e2e8f0' : '#1e293b';
  const mutedLabelColor = isDark ? '#94a3b8' : '#64748b';
  const hexInnerFill = isDark ? 'rgba(11, 18, 33, 0.92)' : 'rgba(255, 255, 255, 0.95)';

  const folderCount = layoutNodes.filter((n) => n.kind === 'folder').length;
  const noteCount = layoutNodes.filter((n) => n.kind === 'note').length;

  return (
    <div
      data-testid="node-graph-view"
      className={`flex-1 flex flex-col min-h-0 overflow-hidden ${
        isDark ? 'bg-[#060a14] text-slate-100' : 'bg-slate-50 text-slate-900'
      }`}
    >
      {/* Graph Controls Toolbar */}
      <div className="px-4 2xl:px-6 py-2.5 border-b border-slate-200 dark:border-slate-800/90 bg-white/90 dark:bg-slate-950/90 flex flex-wrap items-center justify-between gap-2.5 shrink-0">
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              aria-label="Filter graph nodes"
              placeholder="Filter nodes..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-40 sm:w-48 pl-8 pr-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/40"
            />
          </div>

          <select
            aria-label="Scope graph to folder"
            value={focusedFolderId ?? ''}
            onChange={(e) => setFocusedFolderId(e.target.value || null)}
            className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200"
          >
            <option value="">All Folders ({activeFolders.length})</option>
            {activeFolders.map((f) => (
              <option key={f.id} value={f.id}>
                Folder: {f.name}
              </option>
            ))}
          </select>

          <div
            role="group"
            aria-label="Graph layout mode"
            className="flex items-center p-0.5 rounded-lg bg-slate-200/80 dark:bg-slate-800 shrink-0"
          >
            <button
              type="button"
              onClick={() => setLayoutMode('horizon')}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                layoutMode === 'horizon'
                  ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              <Orbit className="w-3.5 h-3.5 text-emerald-500" />
              Horizon Radial
            </button>
            <button
              type="button"
              onClick={() => setLayoutMode('obsidian')}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                layoutMode === 'obsidian'
                  ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              <GitBranch className="w-3.5 h-3.5 text-indigo-500" />
              Obsidian Web
            </button>
          </div>

          <div className="flex items-center gap-1.5 pl-1">
            <button
              type="button"
              aria-pressed={includeWikilinks}
              onClick={() => setIncludeWikilinks((v) => !v)}
              className={`inline-flex items-center gap-1 px-2 py-1 text-xs rounded-md border transition-colors whitespace-nowrap ${
                includeWikilinks
                  ? 'border-indigo-300 dark:border-indigo-700 bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300'
                  : 'border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              <Link2 className="w-3 h-3" />
              Wikilinks
            </button>
            <button
              type="button"
              aria-pressed={includeTagLinks}
              onClick={() => setIncludeTagLinks((v) => !v)}
              className={`inline-flex items-center gap-1 px-2 py-1 text-xs rounded-md border transition-colors whitespace-nowrap ${
                includeTagLinks
                  ? 'border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300'
                  : 'border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              <Hash className="w-3 h-3" />
              Tags
            </button>
            <button
              type="button"
              aria-pressed={includeOrphans}
              onClick={() => setIncludeOrphans((v) => !v)}
              className={`hidden sm:inline-flex items-center gap-1 px-2 py-1 text-xs rounded-md border transition-colors whitespace-nowrap ${
                includeOrphans
                  ? 'border-slate-300 dark:border-slate-600 bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200'
                  : 'border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              Orphans
            </button>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <span className="hidden xl:inline text-xs text-slate-500 dark:text-slate-400 tabular-nums whitespace-nowrap">
            {folderCount} folders · {noteCount} notes
          </span>

          <div className="flex items-center rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 overflow-hidden">
            <button
              type="button"
              onClick={() => setZoom((z) => Math.max(0.28, Number((z - 0.14).toFixed(2))))}
              aria-label="Zoom out graph"
              title="Zoom out"
              className="p-1.5 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
            <span className="px-2 text-xs font-medium tabular-nums text-slate-700 dark:text-slate-300 min-w-[3.2rem] text-center select-none">
              {Math.round(zoom * 100)}%
            </span>
            <button
              type="button"
              onClick={() => setZoom((z) => Math.min(2.6, Number((z + 0.14).toFixed(2))))}
              aria-label="Zoom in graph"
              title="Zoom in"
              className="p-1.5 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
          </div>

          <button
            type="button"
            onClick={handleFitView}
            title="Fit graph in view"
            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
          >
            <Maximize2 className="w-3.5 h-3.5" />
            Fit
          </button>
          <button
            type="button"
            onClick={() => {
              setDragOverrides({});
              setPan({ x: 0, y: 0 });
              setZoom(0.86);
            }}
            title="Reset node positions"
            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Reset
          </button>
        </div>
      </div>

      {/* Main Canvas + Inspector Split */}
      <div className="flex-1 flex min-h-0 relative overflow-hidden">
        <div className="flex-1 relative min-w-0 h-full overflow-hidden">
          <svg
            ref={svgRef}
            onWheel={handleWheel}
            onPointerDown={handleCanvasPointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            className="w-full h-full block cursor-grab active:cursor-grabbing select-none touch-none"
            aria-label="Interactive vault node graph"
          >
            <defs>
              <radialGradient id="gaia-core-glow" cx="50%" cy="50%" r="50%">
                <stop offset="0%" stopColor={isDark ? '#34d399' : '#10b981'} stopOpacity="0.45" />
                <stop offset="65%" stopColor={isDark ? '#06b6d4' : '#6366f1'} stopOpacity="0.14" />
                <stop offset="100%" stopColor={isDark ? '#060a14' : '#f8fafc'} stopOpacity="0" />
              </radialGradient>
            </defs>

            <g
              transform={`translate(${viewportSize.width / 2 + pan.x}, ${viewportSize.height / 2 + pan.y}) scale(${zoom})`}
            >
              {/* Horizon Radial Observatory Backdrop: concentric web rings + tapered petals */}
              {layoutMode === 'horizon' && (
                <g pointerEvents="none">
                  <circle cx={0} cy={0} r={105} fill="url(#gaia-core-glow)" />

                  {[115, 210, 315, 425].map((r) => (
                    <polygon
                      key={`web-${r}`}
                      points={getWebRingPoints(r, 14)}
                      fill="none"
                      stroke={webStroke}
                      strokeWidth={1}
                    />
                  ))}

                  {baseGraph.petals.map((petal) => {
                    const spec = FOLDER_COLORS[petal.color] ?? FOLDER_COLORS.indigo;
                    const rayEndX = Math.cos(petal.angleCenter) * (petal.outerRadius + 24);
                    const rayEndY = Math.sin(petal.angleCenter) * (petal.outerRadius + 24);
                    return (
                      <g key={`petal-${petal.id}`}>
                        <line
                          x1={0}
                          y1={0}
                          x2={rayEndX}
                          y2={rayEndY}
                          stroke={spokeStroke}
                          strokeWidth={1}
                        />
                        <path
                          d={buildPetalOutlinePath(petal, 1)}
                          fill={spec.swatch}
                          fillOpacity={isDark ? 0.045 : 0.05}
                          stroke={spec.swatch}
                          strokeOpacity={isDark ? 0.34 : 0.28}
                          strokeWidth={1.15}
                        />
                        {buildPetalWebRings(petal).map((d, rIdx) => (
                          <path
                            key={rIdx}
                            d={d}
                            fill="none"
                            stroke={webStroke}
                            strokeWidth={0.9}
                          />
                        ))}
                      </g>
                    );
                  })}
                </g>
              )}

              {/* Graph Edges */}
              <g pointerEvents="none">
                {baseGraph.edges.map((edge: GraphEdge) => {
                  const src = nodeById.get(edge.source);
                  const tgt = nodeById.get(edge.target);
                  if (!src || !tgt) return null;

                  const isHighlighted =
                    !connectedNodeIds ||
                    (connectedNodeIds.has(edge.source) && connectedNodeIds.has(edge.target));
                  const tgtColor = FOLDER_COLORS[tgt.color]?.swatch ?? '#6366f1';

                  let stroke = tgtColor;
                  let strokeWidth = 1.4;
                  let dashArray: string | undefined;
                  let baseOpacity = isDark ? 0.42 : 0.48;

                  if (edge.kind === 'wikilink') {
                    stroke = isDark ? '#818cf8' : '#4f46e5';
                    strokeWidth = 1.65;
                    dashArray = '5 4';
                    baseOpacity = 0.72;
                  } else if (edge.kind === 'tag') {
                    stroke = isDark ? '#fbbf24' : '#d97706';
                    strokeWidth = 1.25;
                    dashArray = '3 4';
                    baseOpacity = 0.52;
                  }

                  const opacity = connectedNodeIds
                    ? isHighlighted
                      ? 0.92
                      : 0.14
                    : baseOpacity;

                  // Gentle curved arc for wikilinks/tags; crisp vector line for hierarchy
                  if (edge.kind !== 'hierarchy') {
                    const mx = (src.x + tgt.x) / 2;
                    const my = (src.y + tgt.y) / 2;
                    const dx = tgt.x - src.x;
                    const dy = tgt.y - src.y;
                    const cx = mx - dy * 0.14;
                    const cy = my + dx * 0.14;
                    return (
                      <path
                        key={edge.id}
                        d={`M ${src.x.toFixed(1)} ${src.y.toFixed(1)} Q ${cx.toFixed(1)} ${cy.toFixed(1)} ${tgt.x.toFixed(1)} ${tgt.y.toFixed(1)}`}
                        fill="none"
                        stroke={stroke}
                        strokeWidth={strokeWidth}
                        strokeDasharray={dashArray}
                        opacity={opacity}
                      />
                    );
                  }

                  return (
                    <line
                      key={edge.id}
                      x1={src.x}
                      y1={src.y}
                      x2={tgt.x}
                      y2={tgt.y}
                      stroke={stroke}
                      strokeWidth={strokeWidth}
                      opacity={opacity}
                    />
                  );
                })}
              </g>

              {/* Graph Nodes */}
              <g>
                {layoutNodes.map((node) => {
                  const spec = FOLDER_COLORS[node.color] ?? FOLDER_COLORS.indigo;
                  const isSelected = node.id === selectedNodeId;
                  const isActiveEditorNote = node.kind === 'note' && node.id === activeNoteId;
                  const isHovered = node.id === hoveredNodeId;
                  const isDimmed = Boolean(connectedNodeIds && !connectedNodeIds.has(node.id));
                  const groupOpacity = isDimmed ? 0.55 : 1;
                  const labelHaloStroke = isDark ? '#060a14' : '#f8fafc';

                  if (node.kind === 'vault') {
                    return (
                      <g
                        key={node.id}
                        transform={`translate(${node.x}, ${node.y})`}
                        opacity={groupOpacity}
                        onPointerDown={(e) => handleNodePointerDown(e, node)}
                        onMouseEnter={() => setHoveredNodeId(node.id)}
                        onMouseLeave={() => setHoveredNodeId(null)}
                        onClick={(e) => {
                          e.stopPropagation();
                          setSelectedNodeId(node.id);
                        }}
                        className="cursor-pointer"
                      >
                        {isDark && (
                          <circle
                            r={41}
                            fill="none"
                            stroke={spec.swatch}
                            strokeOpacity={0.22}
                            strokeWidth={6}
                          />
                        )}
                        <circle
                          r={38}
                          fill={isDark ? '#071422' : '#ffffff'}
                          stroke={spec.swatch}
                          strokeWidth={isSelected ? 3 : 2.2}
                        />
                        <circle
                          r={44}
                          fill="none"
                          stroke={spec.swatch}
                          strokeOpacity={0.35}
                          strokeWidth={1}
                          strokeDasharray="4 4"
                        />
                        <g
                          transform="translate(-16, -16) scale(1.33)"
                          fill="none"
                          stroke={isDark ? '#6ee7b7' : spec.swatch}
                          strokeWidth={1.65}
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        >
                          {renderVaultIconGlyphNodes(node.icon && node.icon !== 'default' ? node.icon : 'gaia')}
                        </g>
                        <text
                          y={58}
                          textAnchor="middle"
                          fontSize={12}
                          fontWeight={700}
                          fill={labelColor}
                          stroke={labelHaloStroke}
                          strokeWidth={4}
                          strokeLinejoin="round"
                          paintOrder="stroke"
                        >
                          {node.label}
                        </text>
                      </g>
                    );
                  }

                  if (node.kind === 'folder') {
                    const hexRadius = node.depth === 1 ? 26 : 21;
                    const customIcon = node.icon && node.icon !== 'default' ? node.icon : null;

                    return (
                      <g
                        key={node.id}
                        transform={`translate(${node.x}, ${node.y})`}
                        opacity={groupOpacity}
                        onPointerDown={(e) => handleNodePointerDown(e, node)}
                        onMouseEnter={() => setHoveredNodeId(node.id)}
                        onMouseLeave={() => setHoveredNodeId(null)}
                        onClick={(e) => {
                          e.stopPropagation();
                          setSelectedNodeId(node.id);
                        }}
                        onDoubleClick={(e) => {
                          e.stopPropagation();
                          setFocusedFolderId((prev) => (prev === node.id ? null : node.id));
                        }}
                        className="cursor-pointer"
                      >
                        {(isSelected || isHovered) && (
                          <polygon
                            points={getHexagonPoints(0, 0, hexRadius + 6)}
                            fill="none"
                            stroke={spec.swatch}
                            strokeOpacity={0.55}
                            strokeWidth={1.3}
                          />
                        )}
                        {isDark && (
                          <polygon
                            points={getHexagonPoints(0, 0, hexRadius + 1.5)}
                            fill="none"
                            stroke={spec.swatch}
                            strokeOpacity={isSelected || isHovered ? 0.32 : 0.16}
                            strokeWidth={5}
                          />
                        )}
                        <polygon
                          points={getHexagonPoints(0, 0, hexRadius)}
                          fill={hexInnerFill}
                          stroke={spec.swatch}
                          strokeWidth={isSelected ? 2.6 : 1.9}
                        />
                        {customIcon ? (
                          <g
                            transform={
                              node.depth === 1
                                ? 'translate(-11.5, -11.5) scale(0.96)'
                                : 'translate(-9.5, -9.5) scale(0.79)'
                            }
                            fill="none"
                            stroke={spec.swatch}
                            strokeWidth={1.75}
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          >
                            {renderVaultIconGlyphNodes(customIcon)}
                          </g>
                        ) : (
                          <path
                            d="M-8 -5h5l2 2h7v9h-14Z"
                            fill="none"
                            stroke={spec.swatch}
                            strokeWidth={1.7}
                            strokeLinejoin="round"
                          />
                        )}
                        <text
                          y={hexRadius + 15}
                          textAnchor="middle"
                          fontSize={node.depth === 1 ? 11.5 : 10.5}
                          fontWeight={600}
                          fill={labelColor}
                          stroke={labelHaloStroke}
                          strokeWidth={3.8}
                          strokeLinejoin="round"
                          paintOrder="stroke"
                        >
                          {node.label.length > 22 ? `${node.label.slice(0, 21)}…` : node.label}
                        </text>
                      </g>
                    );
                  }

                  // Note node
                  const hasCustomNoteIcon = Boolean(node.icon && node.icon !== 'default');
                  const nodeRadius =
                    Math.min(18, 9.5 + Math.min(4, Math.max(0, node.degree - 1)) * 1.4) +
                    (hasCustomNoteIcon ? 3.5 : 0);

                  return (
                    <g
                      key={node.id}
                      transform={`translate(${node.x}, ${node.y})`}
                      opacity={groupOpacity}
                      onPointerDown={(e) => handleNodePointerDown(e, node)}
                      onMouseEnter={() => setHoveredNodeId(node.id)}
                      onMouseLeave={() => setHoveredNodeId(null)}
                      onClick={(e) => {
                        e.stopPropagation();
                        setSelectedNodeId(node.id);
                      }}
                      onDoubleClick={(e) => {
                        e.stopPropagation();
                        onOpenNote(node.id);
                      }}
                      className="cursor-pointer"
                    >
                      {(isSelected || isActiveEditorNote || isHovered) && (
                        <circle
                          r={nodeRadius + 5}
                          fill="none"
                          stroke={isActiveEditorNote ? '#6366f1' : spec.swatch}
                          strokeWidth={1.6}
                          strokeOpacity={0.8}
                        />
                      )}
                      {hasCustomNoteIcon ? (
                        <>
                          <circle
                            r={nodeRadius}
                            fill={hexInnerFill}
                            stroke={spec.swatch}
                            strokeWidth={isSelected ? 2.2 : 1.6}
                          />
                          <g
                            transform="translate(-8.5, -8.5) scale(0.71)"
                            fill="none"
                            stroke={spec.swatch}
                            strokeWidth={1.8}
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          >
                            {renderVaultIconGlyphNodes(node.icon!)}
                          </g>
                        </>
                      ) : (
                        <circle
                          r={nodeRadius}
                          fill={isSelected ? spec.swatch : isDark ? '#0f172a' : '#ffffff'}
                          stroke={spec.swatch}
                          strokeWidth={2}
                        />
                      )}
                      <text
                        y={nodeRadius + 13}
                        textAnchor="middle"
                        fontSize={10}
                        fontWeight={isSelected || isActiveEditorNote ? 600 : 500}
                        fill={isSelected || isHovered ? labelColor : mutedLabelColor}
                        stroke={labelHaloStroke}
                        strokeWidth={3.5}
                        strokeLinejoin="round"
                        paintOrder="stroke"
                      >
                        {node.label.length > 22 ? `${node.label.slice(0, 21)}…` : node.label}
                      </text>
                    </g>
                  );
                })}
              </g>
            </g>
          </svg>

          {/* Subtle bottom-left interaction hint */}
          <div className="pointer-events-none absolute left-4 bottom-3 text-[11px] text-slate-500 dark:text-slate-400">
            Click node to inspect · Double-click note to open · Drag nodes or scroll to zoom
          </div>
        </div>

        {/* Right Node Inspector Drawer */}
        {selectedNode && (
          <aside
            aria-label="Node inspector"
            className="w-72 sm:w-80 border-l border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 flex flex-col shrink-0 overflow-y-auto"
          >
            <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex items-start justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <div
                  className={`p-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 ${
                    (FOLDER_COLORS[selectedNode.color] ?? FOLDER_COLORS.indigo).iconClass
                  }`}
                >
                  <VaultIcon
                    icon={selectedNode.icon}
                    kind={selectedNode.kind === 'note' ? 'note' : 'folder'}
                    isOpen
                    className="w-4 h-4"
                  />
                </div>
                <div className="min-w-0">
                  <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400 capitalize">
                    {selectedNode.kind === 'vault' ? 'Vault Core' : selectedNode.kind}
                  </div>
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white truncate">
                    {selectedNode.label}
                  </h3>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelectedNodeId(null)}
                aria-label="Close inspector"
                className="p-1 rounded text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 space-y-4 text-xs flex-1">
              {selectedNode.kind === 'vault' && (
                <div className="space-y-3">
                  <p className="text-slate-600 dark:text-slate-400 leading-relaxed">
                    Central GAIA vault hub connecting top-level folders, nested sub-branches, and
                    encrypted Markdown notes.
                  </p>
                  <div className="grid grid-cols-2 gap-2">
                    <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                      <div className="text-slate-500 dark:text-slate-400">Folders</div>
                      <div className="text-base font-bold tabular-nums mt-0.5">{folderCount}</div>
                    </div>
                    <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                      <div className="text-slate-500 dark:text-slate-400">Notes</div>
                      <div className="text-base font-bold tabular-nums mt-0.5">{noteCount}</div>
                    </div>
                  </div>
                  {focusedFolderId && (
                    <button
                      type="button"
                      onClick={() => setFocusedFolderId(null)}
                      className="w-full px-3 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white font-medium"
                    >
                      Show Entire Vault
                    </button>
                  )}
                </div>
              )}

              {selectedFolder && (
                <div className="space-y-3">
                  <div className="flex items-center justify-between text-slate-500 dark:text-slate-400">
                    <span>Icon Emblem</span>
                    <span className="font-medium text-slate-800 dark:text-slate-200">
                      {getVaultIconMeta(selectedFolder.icon).label}
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-slate-500 dark:text-slate-400">
                    <span>Total Notes</span>
                    <span className="font-semibold tabular-nums text-slate-800 dark:text-slate-200">
                      {selectedNode.noteCount}
                    </span>
                  </div>

                  <div className="flex flex-col gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() =>
                        setFocusedFolderId((prev) =>
                          prev === selectedFolder.id ? null : selectedFolder.id,
                        )
                      }
                      className="inline-flex items-center justify-center gap-1.5 w-full px-3 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white font-medium"
                    >
                      <Crosshair className="w-3.5 h-3.5" />
                      {focusedFolderId === selectedFolder.id ? 'Show All Folders' : 'Focus This Folder'}
                    </button>
                    <button
                      type="button"
                      onClick={() => onCreateNoteInFolder(selectedFolder.id)}
                      className="inline-flex items-center justify-center gap-1.5 w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 font-medium"
                    >
                      <FilePlus2 className="w-3.5 h-3.5" />
                      New Note in Folder
                    </button>
                  </div>

                  {selectedFolderNotes.length > 0 && (
                    <div className="pt-2 space-y-1.5">
                      <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                        Direct Notes ({selectedFolderNotes.length})
                      </div>
                      <div className="space-y-1 max-h-64 overflow-y-auto">
                        {selectedFolderNotes.map((n) => (
                          <button
                            key={n.id}
                            type="button"
                            onClick={() => onOpenNote(n.id)}
                            className="w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg text-left hover:bg-slate-100 dark:hover:bg-slate-900 border border-transparent hover:border-slate-200 dark:hover:border-slate-800"
                          >
                            <span className="flex items-center gap-2 min-w-0">
                              <VaultIcon
                                icon={n.icon}
                                kind="note"
                                className={`w-3.5 h-3.5 shrink-0 ${
                                  n.color
                                    ? FOLDER_COLORS[n.color]?.iconClass
                                    : 'text-slate-400'
                                }`}
                              />
                              <span className="truncate text-slate-700 dark:text-slate-200">
                                {n.title || 'Untitled Note'}
                              </span>
                            </span>
                            <ExternalLink className="w-3 h-3 text-slate-400 shrink-0" />
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {selectedNote && (
                <div className="space-y-3">
                  <div className="flex items-center justify-between text-slate-500 dark:text-slate-400">
                    <span>Folder</span>
                    <span className="inline-flex items-center gap-1 font-medium text-slate-800 dark:text-slate-200">
                      <FolderOpen className="w-3.5 h-3.5 opacity-70" />
                      {selectedNoteConnections.folderName}
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-slate-500 dark:text-slate-400">
                    <span>Icon Emblem</span>
                    <span className="font-medium text-slate-800 dark:text-slate-200">
                      {getVaultIconMeta(selectedNote.icon).label}
                    </span>
                  </div>

                  {selectedNode.tags.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {selectedNode.tags.map((t) => (
                        <span
                          key={t}
                          className="text-indigo-600 dark:text-indigo-400 font-medium"
                        >
                          #{t}
                        </span>
                      ))}
                    </div>
                  )}

                  <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 leading-relaxed max-h-36 overflow-y-auto whitespace-pre-line">
                    {selectedNote.content.trim().slice(0, 260) || 'Empty note'}
                    {selectedNote.content.trim().length > 260 ? '…' : ''}
                  </div>

                  {selectedNoteConnections.neighbors.length > 0 && (
                    <div className="space-y-1.5">
                      <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                        Linked Notes ({selectedNoteConnections.neighbors.length})
                      </div>
                      <div className="space-y-1">
                        {selectedNoteConnections.neighbors.map((nb) => (
                          <button
                            key={nb.id}
                            type="button"
                            onClick={() => setSelectedNodeId(nb.id)}
                            className="w-full flex items-center gap-2 px-2 py-1 rounded text-left hover:bg-slate-100 dark:hover:bg-slate-900 text-slate-700 dark:text-slate-200"
                          >
                            <Sparkles className="w-3 h-3 text-indigo-500 shrink-0" />
                            <span className="truncate">{nb.label}</span>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  <button
                    type="button"
                    onClick={() => onOpenNote(selectedNote.id)}
                    className="inline-flex items-center justify-center gap-1.5 w-full px-3 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white font-medium"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    Open Note in Editor
                  </button>
                </div>
              )}
            </div>
          </aside>
        )}
      </div>
    </div>
  );
};
