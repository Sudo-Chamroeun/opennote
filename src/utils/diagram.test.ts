import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyTextSegmentEdit,
  createDefaultNode,
  createEdge,
  createIconShapeNode,
  extractConceptBlocksFromMarkdown,
  findConceptDiagramAtCursor,
  findNearestNodeAnchor,
  getAnchorPoint,
  getDiagramNodeIconPlacement,
  getShapePath,
  getShapeTextBounds,
  getSideAnchorPoint,
  mapGlobalOffsetToSegment,
  parseConceptJson,
  removeConceptBlockFromMarkdown,
  resolveEdgeGeometry,
  snapDiagramPoint,
  splitMarkdownIntoEditorSegments,
  squareEdgeWaypoints,
  upsertConceptBlockInMarkdown,
  type EditorTextSegment,
} from './diagram';
import { VAULT_ICON_CATALOG } from './icons';
import { renderVaultIconSvgMarkup } from './iconSvg';
import { buildPrintableNoteHtml } from './printNotes';
import type { ConceptDiagram, DiagramNode, NoteItem } from '../types';

test('shape paths generate valid SVG commands for hexagon and puzzle', () => {
  const hex = getShapePath('hexagon', 150, 80);
  assert.ok(hex.startsWith('M '));
  assert.ok(hex.endsWith('Z'));

  const puzzle = getShapePath('puzzle', 150, 90);
  assert.ok(puzzle.includes('C '));
  assert.ok(puzzle.endsWith('Z'));
});

test('anchor point lands on shape perimeter toward target', () => {
  const box = createDefaultNode('square', 100, 100, 1); // width 140, height 74 -> center (170, 137)
  const rightAnchor = getAnchorPoint(box, { x: 400, y: 137 });
  assert.equal(Math.round(rightAnchor.x), 240);
  assert.equal(Math.round(rightAnchor.y), 137);

  const circle = createDefaultNode('circle', 0, 0, 2); // width 108, height 108 -> center (54, 54), r=54
  const bottomAnchor = getAnchorPoint(circle, { x: 54, y: 300 });
  assert.equal(Math.round(bottomAnchor.x), 54);
  assert.equal(Math.round(bottomAnchor.y), 108);
});

test('upsertConceptBlockInMarkdown inserts, detects at cursor, updates, and removes concept blocks cleanly', () => {
  const nodeA = createDefaultNode('hexagon', 20, 20, 1);
  const nodeB = createDefaultNode('puzzle', 240, 20, 2);
  const edge = createEdge(nodeA.id, nodeB.id, 'syncs');
  const diagram: ConceptDiagram = {
    id: 'diag_arch_1',
    title: 'Sync Flow',
    nodes: [nodeA, nodeB],
    edges: [edge],
  };

  const md1 = upsertConceptBlockInMarkdown('# Notes\n\nOverview text.', diagram);
  const extracted1 = extractConceptBlocksFromMarkdown(md1);
  assert.equal(extracted1.length, 1);
  assert.equal(extracted1[0].title, 'Sync Flow');
  assert.equal(extracted1[0].nodes.length, 2);

  const idxInside = md1.indexOf('diag_arch_1');
  const foundAtCursor = findConceptDiagramAtCursor(md1, idxInside);
  assert.equal(foundAtCursor?.id, 'diag_arch_1');

  const updatedDiagram: ConceptDiagram = { ...diagram, title: 'Updated Sync Flow' };
  const md2 = upsertConceptBlockInMarkdown(md1, updatedDiagram);
  const extracted2 = extractConceptBlocksFromMarkdown(md2);
  assert.equal(extracted2.length, 1);
  assert.equal(extracted2[0].title, 'Updated Sync Flow');

  const mdRemoved = removeConceptBlockFromMarkdown(md2, 'diag_arch_1');
  assert.equal(extractConceptBlocksFromMarkdown(mdRemoved).length, 0);
  assert.ok(mdRemoved.includes('Overview text.'));

  const puzzleBounds = getShapeTextBounds('puzzle', 152, 92);
  assert.ok(puzzleBounds.x >= 18);
  assert.ok(puzzleBounds.width > 60 && puzzleBounds.height > 40);
  const labelBounds = getShapeTextBounds('label', 140, 44);
  assert.ok(labelBounds.width > 100);
});

test('splitMarkdownIntoEditorSegments collapses concept blocks cleanly and preserves round-trip prose edits', () => {
  const n1 = createDefaultNode('hexagon', 20, 20, 1);
  const d1: ConceptDiagram = { id: 'diag_1', title: 'Flow One', nodes: [n1], edges: [] };
  const d2: ConceptDiagram = { id: 'diag_2', title: 'Flow Two', nodes: [n1], edges: [] };

  let md = 'Intro paragraph.';
  md = upsertConceptBlockInMarkdown(md, d1);
  md = `${md}\nMiddle notes.\n`;
  md = upsertConceptBlockInMarkdown(md, d2);
  md = `${md}\nContinue text.....`;

  const segments = splitMarkdownIntoEditorSegments(md);
  assert.equal(segments.length, 5);
  assert.equal(segments[0].type, 'text');
  assert.equal((segments[0] as EditorTextSegment).text, 'Intro paragraph.');
  assert.equal(segments[1].type, 'diagram');
  if (segments[1].type === 'diagram') {
    assert.equal(segments[1].diagramIndex, 1);
    assert.equal(segments[1].diagram.title, 'Flow One');
  }
  assert.equal(segments[2].type, 'text');
  assert.equal((segments[2] as EditorTextSegment).text, 'Middle notes.');
  assert.equal(segments[3].type, 'diagram');
  if (segments[3].type === 'diagram') {
    assert.equal(segments[3].diagramIndex, 2);
  }
  assert.equal(segments[4].type, 'text');
  assert.equal((segments[4] as EditorTextSegment).text, 'Continue text.....');

  // Edit middle prose segment cleanly without corrupting surrounding diagrams
  const midSeg = segments[2] as EditorTextSegment;
  const edited = applyTextSegmentEdit(md, midSeg, 'Updated middle.', 15, 15);
  assert.equal(extractConceptBlocksFromMarkdown(edited.content).length, 2);
  assert.ok(edited.content.includes('Updated middle.'));

  const mapped = mapGlobalOffsetToSegment(
    splitMarkdownIntoEditorSegments(edited.content),
    edited.globalSelStart,
  );
  assert.equal(mapped?.segmentKey, 'text-1');
  assert.equal(mapped?.localStart, 15);

  // Cursor-aware insert places new diagram between paragraphs cleanly
  const d3: ConceptDiagram = { id: 'diag_3', title: 'Inserted Mid', nodes: [n1], edges: [] };
  const base = 'First line.\nSecond line.\n';
  const inserted = upsertConceptBlockInMarkdown(base, d3, 4);
  assert.ok(inserted.indexOf('First line.') < inserted.indexOf('diag_3'));
  assert.ok(inserted.indexOf('diag_3') < inserted.indexOf('Second line.'));
});

test('getSideAnchorPoint and findNearestNodeAnchor snap to shape perimeters cleanly', () => {
  const box = createDefaultNode('square', 100, 100, 1); // 140x74 -> x:[100..240], y:[100..174]
  const leftMid = getSideAnchorPoint(box, 'left', 0.5);
  assert.equal(leftMid.x, 100);
  assert.equal(leftMid.y, 137);

  const topQuarter = getSideAnchorPoint(box, 'top', 0.25);
  assert.equal(topQuarter.x, 135);
  assert.equal(topQuarter.y, 100);

  const circle = createDefaultNode('circle', 0, 0, 2); // 108x108 -> center (54, 54), r=54
  const circleLeft = getSideAnchorPoint(circle, 'left', 0.5);
  assert.equal(Math.round(circleLeft.x), 0);
  assert.equal(Math.round(circleLeft.y), 54);

  const hit = findNearestNodeAnchor([box, circle], { x: 92, y: 137 }, 24);
  assert.ok(hit);
  assert.equal(hit.nodeId, box.id);
  assert.equal(hit.side, 'left');
  assert.equal(Math.round(hit.point.x), 100);

  const excludedHit = findNearestNodeAnchor([box], { x: 92, y: 137 }, 24, box.id);
  assert.equal(excludedHit, null);

  const farHit = findNearestNodeAnchor([box, circle], { x: 500, y: 500 }, 24);
  assert.equal(farHit, null);
});

test('resolveEdgeGeometry supports orthogonal left-side loops, curved paths, and free arrows', () => {
  const topBox = createDefaultNode('rounded', 120, 60, 1); // x:120..270, y:60..134
  const bottomBox = createDefaultNode('rounded', 120, 260, 2); // x:120..270, y:260..334
  const nodeMap = new Map<string, DiagramNode>([
    [topBox.id, topBox],
    [bottomBox.id, bottomBox],
  ]);

  // Left-side U-loop with 1 waypoint keeps horizontal stubs level when nodes move
  const sideLoop = createEdge(bottomBox.id, topBox.id, 'license check', {
    routeStyle: 'orthogonal',
    fromAnchor: 'left',
    fromOffset: 0.5,
    toAnchor: 'left',
    toOffset: 0.5,
    waypoints: [{ x: 40, y: 197 }],
    style: 'dashed',
  });
  const loopGeom = resolveEdgeGeometry(sideLoop, nodeMap);
  assert.ok(loopGeom);
  assert.equal(loopGeom.p1.x, 120);
  assert.equal(loopGeom.p1.y, 297);
  assert.equal(loopGeom.p2.x, 120);
  assert.equal(loopGeom.p2.y, 97);
  assert.deepEqual(loopGeom.polylinePoints, [
    { x: 120, y: 297 },
    { x: 40, y: 297 },
    { x: 40, y: 97 },
    { x: 120, y: 97 },
  ]);
  assert.ok(loopGeom.svgPath.startsWith('M 120 297 L 40 297 L 40 97 L 120 97'));

  // Moving topBox vertically updates the horizontal stub automatically while keeping lane x=40
  const movedTop = { ...topBox, y: 90 };
  nodeMap.set(topBox.id, movedTop);
  const movedGeom = resolveEdgeGeometry(sideLoop, nodeMap);
  assert.ok(movedGeom);
  assert.equal(movedGeom.polylinePoints[2].x, 40);
  assert.equal(movedGeom.polylinePoints[2].y, 127);

  // Auto orthogonal same-side loop (no explicit waypoints) detours outside left edge
  const autoLoop = createEdge(bottomBox.id, topBox.id, '', {
    routeStyle: 'orthogonal',
    fromAnchor: 'left',
    toAnchor: 'left',
  });
  const autoGeom = resolveEdgeGeometry(autoLoop, nodeMap);
  assert.ok(autoGeom);
  assert.ok(autoGeom.polylinePoints.every((pt) => pt.x <= 120));
  assert.ok(autoGeom.polylinePoints.some((pt) => pt.x < 120));

  // Curved path with 0 and 1 waypoint
  const curvedZero = createEdge(topBox.id, bottomBox.id, 'curved', { routeStyle: 'curved' });
  const curvedZeroGeom = resolveEdgeGeometry(curvedZero, nodeMap);
  assert.ok(curvedZeroGeom?.svgPath.includes(' C '));

  const curvedOne = createEdge(topBox.id, bottomBox.id, 'bent', {
    routeStyle: 'curved',
    waypoints: [{ x: 40, y: 200 }],
  });
  const curvedOneGeom = resolveEdgeGeometry(curvedOne, nodeMap);
  assert.ok(curvedOneGeom?.svgPath.includes(' Q '));

  // Free-floating arrow with no connected nodes
  const freeArrow = createEdge(undefined, undefined, 'free', {
    fromPoint: { x: 25, y: 40 },
    toPoint: { x: 225, y: 180 },
    routeStyle: 'straight',
  });
  const freeGeom = resolveEdgeGeometry(freeArrow, nodeMap);
  assert.ok(freeGeom);
  assert.deepEqual(freeGeom.p1, { x: 25, y: 40 });
  assert.deepEqual(freeGeom.p2, { x: 225, y: 180 });
  assert.equal(freeGeom.svgPath, 'M 25 40 L 225 180');
});

test('snapDiagramPoint, corner/puzzle anchors, and squareEdgeWaypoints align arrows straight at 90° corners', () => {
  const hex = createDefaultNode('hexagon', 40, 40, 1); // 152x86
  const puzzle = createDefaultNode('puzzle', 260, 200, 2); // 152x92
  const box = createDefaultNode('square', 40, 200, 3); // 140x74

  // Square box supports exact corner anchors (offset 0 and 1)
  const cornerHit = findNearestNodeAnchor([box], { x: 42, y: 201 }, 24);
  assert.ok(cornerHit);
  assert.equal(cornerHit.offset, 0);
  assert.deepEqual(cornerHit.point, { x: 40, y: 200 });

  // Hexagon middle right peak lies at x = x + w, y = y + h/2; top-left vertex at (x + inset, y)
  const hexMidRight = getSideAnchorPoint(hex, 'right', 0.5);
  assert.deepEqual(hexMidRight, { x: 40 + 152, y: 40 + 43 });

  // Puzzle outward right tab extends past x + w; inward bottom socket indents above y + h
  const puzzleRightMid = getSideAnchorPoint(puzzle, 'right', 0.5);
  assert.ok(puzzleRightMid.x > puzzle.x + puzzle.width);
  const puzzleBottomMid = getSideAnchorPoint(puzzle, 'bottom', 0.5);
  assert.ok(puzzleBottomMid.y < puzzle.y + puzzle.height);

  // Off-grid endpoints still snap a dragged corner waypoint into an exact 90° bend
  const p1 = { x: 336.4, y: 281.5 };
  const p2 = { x: 180.2, y: 237.3 };
  const snappedCorner = snapDiagramPoint({ x: 331, y: 242 }, [p1, p2], 12, 10);
  assert.deepEqual(snappedCorner.point, { x: 336.4, y: 237.3 });
  assert.equal(snappedCorner.guides.length, 2);

  // findNearestNodeAnchor honors alignRefs so landing on a shape aligns straight across from a waypoint
  const alignedBoxHit = findNearestNodeAnchor(
    [box],
    { x: 178, y: 242 },
    24,
    undefined,
    [{ x: 336.4, y: 237.3 }],
    10,
  );
  assert.ok(alignedBoxHit);
  assert.equal(alignedBoxHit.side, 'right');
  assert.ok(Math.abs(alignedBoxHit.point.y - 237.3) < 0.05);

  // squareEdgeWaypoints turns an off-axis corner waypoint into an exact 90° corner
  const nodeMap = new Map<string, DiagramNode>([
    [hex.id, hex],
    [puzzle.id, puzzle],
  ]);
  const slantedEdge = createEdge(puzzle.id, hex.id, '', {
    fromAnchor: 'bottom',
    fromOffset: 0.5,
    toAnchor: 'right',
    toOffset: 0.5,
    waypoints: [{ x: 330, y: 88 }],
  });
  const preGeom = resolveEdgeGeometry(slantedEdge, nodeMap)!;
  const squared = squareEdgeWaypoints(slantedEdge, nodeMap);
  assert.equal(squared.length, 1);
  assert.equal(squared[0].x, preGeom.p1.x);
  assert.equal(squared[0].y, preGeom.p2.y);
});

test('createIconShapeNode presets, icon/text non-overlapping placement, JSON round-trip, and print SVG markup work for all vault icons', () => {
  const gaiaNode = createIconShapeNode('gaia', 40, 50);
  assert.equal(gaiaNode.kind, 'circle');
  assert.equal(gaiaNode.icon, 'gaia');
  assert.equal(gaiaNode.label, 'GAIA');
  assert.equal(gaiaNode.color, 'emerald');

  const minervaNode = createIconShapeNode('signal', 240, 50);
  assert.equal(minervaNode.kind, 'hexagon');
  assert.equal(minervaNode.icon, 'signal');
  assert.equal(minervaNode.label, 'MINERVA');

  const zeroDawnNode = createIconShapeNode('zero_dawn', 440, 50);
  assert.equal(zeroDawnNode.kind, 'triangle');
  assert.equal(zeroDawnNode.icon, 'zero_dawn');

  for (const node of [gaiaNode, minervaNode, zeroDawnNode]) {
    const iconBox = getDiagramNodeIconPlacement(node.kind, node.width, node.height, true);
    const textBox = getShapeTextBounds(node.kind, node.width, node.height, true);
    assert.ok(
      iconBox.y + iconBox.size <= textBox.y + 1,
      `Icon bottom (${iconBox.y + iconBox.size}) should sit cleanly above text (${textBox.y}) for ${node.icon}`,
    );
  }

  for (const item of VAULT_ICON_CATALOG) {
    if (item.id === 'default') continue;
    const markup = renderVaultIconSvgMarkup(item.id);
    assert.ok(markup.length > 10, `Expected non-empty SVG markup for ${item.id}`);
  }

  const diagram: ConceptDiagram = {
    id: 'diag_icons_1',
    title: 'Zero Dawn Core',
    nodes: [gaiaNode, minervaNode, zeroDawnNode],
    edges: [createEdge(gaiaNode.id, minervaNode.id, 'oversees')],
  };
  const md = upsertConceptBlockInMarkdown('# Test Note\n', diagram);
  const parsed = extractConceptBlocksFromMarkdown(md);
  assert.equal(parsed.length, 1);
  assert.equal(parsed[0].nodes[0].icon, 'gaia');
  assert.equal(parsed[0].nodes[1].icon, 'signal');
  assert.equal(parsed[0].nodes[2].icon, 'zero_dawn');

  const sanitized = parseConceptJson(
    JSON.stringify({
      id: 'diag_sanitize',
      title: 'Sanitize Test',
      nodes: [{ ...gaiaNode, icon: 'not-a-real-icon' }],
      edges: [],
    }),
  );
  assert.equal(sanitized?.nodes[0].icon, undefined);

  const note: NoteItem = {
    id: 'note_print_icons',
    title: 'Print Icons Test',
    content: md,
    folderId: null,
    tags: [],
    createdAt: 1,
    updatedAt: 1,
    version: 1,
  };
  const html = buildPrintableNoteHtml('Zero Dawn Vault', [note]);
  assert.ok(html.includes('Zero Dawn Core'));
  assert.ok(html.includes('<polygon points="12,2.2 20.5,7.1'));
});

