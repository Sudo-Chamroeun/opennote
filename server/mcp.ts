import crypto from 'node:crypto';
import type { Request, Response } from 'express';
import { hashApiToken } from './auth';
import type { McpFolderSnapshot, McpNoteSnapshot, StoredMcpToken, VaultStore } from './store';
import type {
  ConceptDiagram,
  DiagramEdge,
  DiagramNode,
  EdgeRouteStyle,
  McpAccessLevel,
  McpTokenScopes,
  ShapeColor,
  ShapeKind,
  VaultIconId,
} from '../src/types';
import {
  createDefaultNode,
  createEdge,
  createIconShapeNode,
  extractConceptBlocksFromMarkdown,
  upsertConceptBlockInMarkdown,
} from '../src/utils/diagram';
import { isValidVaultIconId } from '../src/utils/icons';

interface JsonRpcRequest {
  jsonrpc?: string;
  id?: string | number | null;
  method: string;
  params?: Record<string, unknown>;
}

const VALID_SHAPE_KINDS = new Set<ShapeKind>([
  'square',
  'rounded',
  'circle',
  'hexagon',
  'puzzle',
  'diamond',
  'triangle',
  'cylinder',
  'label',
]);

const VALID_SHAPE_COLORS = new Set<ShapeColor>([
  'slate',
  'indigo',
  'emerald',
  'amber',
  'rose',
  'violet',
]);

const VALID_ROUTE_STYLES = new Set<EdgeRouteStyle>(['straight', 'orthogonal', 'curved']);

const READ_TOOLS = [
  {
    name: 'list_folders',
    description:
      'List all folders shared with MCP, along with their access level (read or readwrite) and whether AI diagrams are permitted.',
    inputSchema: {
      type: 'object',
      properties: {},
    },
  },
  {
    name: 'list_notes',
    description:
      'List all notes shared with the opennote MCP bridge, including titles, folder paths, tags, permissions (read/readwrite), allowDiagrams flag, and IDs.',
    inputSchema: {
      type: 'object',
      properties: {
        folder: {
          type: 'string',
          description: 'Optional folder path filter (case-insensitive substring match)',
        },
        tag: {
          type: 'string',
          description: 'Optional tag filter without leading #',
        },
      },
    },
  },
  {
    name: 'read_note',
    description:
      'Read the full Markdown content, permission level, tags, and embedded concept diagram structures of a specific shared note by ID or title.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Note ID' },
        title: { type: 'string', description: 'Note title (exact or partial match)' },
      },
    },
  },
  {
    name: 'search_notes',
    description:
      'Full-text search across shared note titles, Markdown content, tags, and concept diagram labels.',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Search keywords' },
      },
      required: ['query'],
    },
  },
];

const WRITE_TOOLS = [
  {
    name: 'create_note',
    description:
      'Create a new Markdown note inside a Read & Write shared folder (such as PROJECT.md, PROGRESS.md, or notes inside your active project folder).',
    inputSchema: {
      type: 'object',
      properties: {
        title: { type: 'string', description: 'Title of the new note (e.g. PROGRESS.md)' },
        content: { type: 'string', description: 'Markdown body content' },
        folder: {
          type: 'string',
          description: 'Target shared folder name or path (e.g. Project A). Must be Read & Write.',
        },
        folderId: {
          type: 'string',
          description: 'Optional target folder ID from list_folders.',
        },
        tags: {
          type: 'array',
          items: { type: 'string' },
          description: 'Optional tags without leading #',
        },
      },
      required: ['title', 'content'],
    },
  },
  {
    name: 'update_note',
    description:
      'Replace the Markdown content, optional title, or tags of an existing Read & Write shared note.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Note ID' },
        title: { type: 'string', description: 'Existing note title (if id omitted)' },
        newTitle: { type: 'string', description: 'Optional updated note title' },
        content: { type: 'string', description: 'Full replacement Markdown body' },
        tags: {
          type: 'array',
          items: { type: 'string' },
          description: 'Optional full replacement list of tags',
        },
      },
      required: ['content'],
    },
  },
  {
    name: 'append_note',
    description:
      'Append a new section, checklist update, or progress log entry to the end of an existing Read & Write shared note (such as PROGRESS.md).',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Note ID' },
        title: { type: 'string', description: 'Existing note title (if id omitted)' },
        heading: { type: 'string', description: 'Optional Markdown H2 heading above appended text' },
        content: { type: 'string', description: 'Markdown snippet to append' },
      },
      required: ['content'],
    },
  },
  {
    name: 'set_tags',
    description:
      'Add, remove, or replace tags on a Read & Write shared note without rewriting the Markdown body.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Note ID' },
        title: { type: 'string', description: 'Existing note title (if id omitted)' },
        tags: {
          type: 'array',
          items: { type: 'string' },
          description: 'List of tag names',
        },
        mode: {
          type: 'string',
          enum: ['add', 'remove', 'replace'],
          description: 'Tag operation mode (default: add)',
        },
      },
      required: ['tags'],
    },
  },
];

const DIAGRAM_TOOLS = [
  {
    name: 'upsert_diagram',
    description:
      'Create or update an opennote Concept Diagram (```concept``` block) inside a diagram-enabled Read & Write note, or create a new diagram note (e.g. DIAGRAM.md or CONCEPT.md) inside a diagram-enabled Read & Write folder.',
    inputSchema: {
      type: 'object',
      properties: {
        noteId: { type: 'string', description: 'Target existing note ID (optional)' },
        noteTitle: {
          type: 'string',
          description: 'Target note title (e.g. DIAGRAM.md or CONCEPT.md). Creates inside folder if missing.',
        },
        folder: {
          type: 'string',
          description: 'Target shared folder name or path when targeting/creating a note.',
        },
        folderId: { type: 'string', description: 'Optional target folder ID.' },
        createNoteIfMissing: {
          type: 'boolean',
          description: 'Create the note inside the target folder if it does not exist (default true).',
        },
        diagramId: {
          type: 'string',
          description: 'Existing diagram ID to update; omit to match by diagram title or create new.',
        },
        title: { type: 'string', description: 'Concept diagram title' },
        nodes: {
          type: 'array',
          description: 'Diagram shape nodes',
          items: {
            type: 'object',
            properties: {
              id: { type: 'string' },
              label: { type: 'string' },
              kind: {
                type: 'string',
                enum: ['square', 'rounded', 'circle', 'hexagon', 'puzzle', 'diamond', 'triangle', 'cylinder', 'label'],
              },
              color: {
                type: 'string',
                enum: ['slate', 'indigo', 'emerald', 'amber', 'rose', 'violet'],
              },
              icon: {
                type: 'string',
                description:
                  'Optional emblem ID (e.g. gaia, signal, forge, archive, hades, zero_dawn, cyberhex, orbit, uranium, hydrogen, puzzle, brain)',
              },
              x: { type: 'number' },
              y: { type: 'number' },
              width: { type: 'number' },
              height: { type: 'number' },
            },
            required: ['id', 'label'],
          },
        },
        edges: {
          type: 'array',
          description: 'Connectors between node IDs',
          items: {
            type: 'object',
            properties: {
              id: { type: 'string' },
              fromId: { type: 'string' },
              toId: { type: 'string' },
              label: { type: 'string' },
              style: { type: 'string', enum: ['solid', 'dashed'] },
              routeStyle: { type: 'string', enum: ['straight', 'orthogonal', 'curved'] },
              color: {
                type: 'string',
                enum: ['slate', 'indigo', 'emerald', 'amber', 'rose', 'violet'],
              },
              arrowStart: { type: 'boolean' },
              arrowEnd: { type: 'boolean' },
            },
            required: ['fromId', 'toId'],
          },
        },
      },
      required: ['title', 'nodes'],
    },
  },
];

function getToolsForScopes(scopes: McpTokenScopes) {
  const list = [];
  if (scopes.read) {
    list.push(...READ_TOOLS);
  }
  if (scopes.write) {
    list.push(...WRITE_TOOLS);
    if (scopes.diagrams) {
      list.push(...DIAGRAM_TOOLS);
    }
  }
  return list;
}

function extractBearer(req: Request): string | null {
  const auth = req.headers.authorization;
  if (auth && auth.startsWith('Bearer ')) {
    return auth.slice('Bearer '.length).trim();
  }
  const queryToken = req.query.token;
  if (typeof queryToken === 'string' && queryToken.trim()) {
    return queryToken.trim();
  }
  return null;
}

function toolError(res: Response, id: string | number | null, message: string) {
  res.json({
    jsonrpc: '2.0',
    id,
    result: {
      isError: true,
      content: [{ type: 'text', text: message }],
    },
  });
}

function sanitizeTags(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const clean: string[] = [];
  for (const item of raw) {
    if (typeof item !== 'string') continue;
    const tag = item.trim().replace(/^#/, '').toLowerCase();
    if (tag && !seen.has(tag)) {
      seen.add(tag);
      clean.push(tag);
    }
  }
  return clean;
}

function normalizeNotePermission(note: McpNoteSnapshot): McpAccessLevel {
  if (note.permission === 'readwrite') return 'readwrite';
  if (note.permission === 'none') return 'none';
  return 'read';
}

function findMatchingNote(
  notes: McpNoteSnapshot[],
  noteId: string,
  titleQuery: string,
  folderFilter?: string,
): { note?: McpNoteSnapshot; ambiguous?: boolean } {
  if (noteId) {
    return { note: notes.find((n) => n.id === noteId) };
  }
  if (!titleQuery) return {};

  const needle = titleQuery.toLowerCase().trim();
  const folderNeedle = folderFilter?.toLowerCase().trim() || '';
  const scoped = folderNeedle
    ? notes.filter(
        (n) =>
          n.folderPath.toLowerCase() === folderNeedle ||
          n.folderPath.toLowerCase().endsWith(`/${folderNeedle}`),
      )
    : notes;

  const pool = scoped.length > 0 ? scoped : notes;
  const exact = pool.filter((n) => n.title.toLowerCase() === needle);
  if (exact.length === 1) return { note: exact[0] };
  if (exact.length > 1) return { ambiguous: true };

  const partial = pool.filter((n) => n.title.toLowerCase().includes(needle));
  if (partial.length === 1) return { note: partial[0] };
  if (partial.length > 1) return { ambiguous: true };

  return {};
}

function isTokenScoped(token: Pick<StoredMcpToken, 'allowedFolderIds' | 'allowedNoteIds'>): boolean {
  return Array.isArray(token.allowedFolderIds) || Array.isArray(token.allowedNoteIds);
}

function isFolderLinkedToToken(
  folderId: string,
  token: Pick<StoredMcpToken, 'allowedFolderIds' | 'allowedNoteIds'>,
): boolean {
  if (!isTokenScoped(token)) return true;
  return Boolean(token.allowedFolderIds?.includes(folderId));
}

function isNoteLinkedToToken(
  note: McpNoteSnapshot,
  token: Pick<StoredMcpToken, 'allowedFolderIds' | 'allowedNoteIds'>,
): boolean {
  if (!isTokenScoped(token)) return true;
  if (token.allowedNoteIds?.includes(note.id)) return true;
  const folderKey = note.folderId || '__root__';
  return Boolean(token.allowedFolderIds?.includes(folderKey));
}

function resolveTargetFolder(
  folders: McpFolderSnapshot[],
  visibleNotes: McpNoteSnapshot[],
  folderIdArg: string,
  folderArg: string,
  tokenRecord: Pick<StoredMcpToken, 'allowedFolderIds' | 'allowedNoteIds'>,
): { folder?: McpFolderSnapshot; error?: string } {
  const sharedFolders = folders.filter(
    (f) => f.permission !== 'none' && isFolderLinkedToToken(f.id, tokenRecord),
  );

  if (folderIdArg) {
    const match = sharedFolders.find((f) => f.id === folderIdArg);
    if (!match) {
      return { error: `Folder ID "${folderIdArg}" is not shared or not linked to this MCP token.` };
    }
    if (match.permission !== 'readwrite') {
      return { error: `Folder "${match.folderPath}" is Read Only in MCP permissions.` };
    }
    return { folder: match };
  }

  if (folderArg) {
    const needle = folderArg.toLowerCase().replace(/^\/+|\/+$/g, '');
    const normalizedMatches = sharedFolders.filter((f) => {
      const pathNorm = f.folderPath.toLowerCase().replace(/^\/+|\/+$/g, '');
      const nameNorm = f.name.toLowerCase();
      if (folderArg === '/' && f.id === '__root__') return true;
      return pathNorm === needle || nameNorm === needle || pathNorm.endsWith(`/${needle}`);
    });
    if (normalizedMatches.length === 0) {
      return {
        error: `Folder "${folderArg}" is not shared or not linked to this MCP token.`,
      };
    }
    if (normalizedMatches.length > 1) {
      return {
        error: `Multiple folders match "${folderArg}". Please pass folderId or full folder path (${normalizedMatches
          .map((m) => `${m.folderPath} [${m.id}]`)
          .join(', ')}).`,
      };
    }
    const match = normalizedMatches[0];
    if (match.permission !== 'readwrite') {
      return { error: `Folder "${match.folderPath}" is Read Only in MCP permissions.` };
    }
    return { folder: match };
  }

  // No explicit folder specified: prefer a single Read & Write folder linked to this token
  const writableFolders = sharedFolders.filter((f) => f.permission === 'readwrite');
  if (writableFolders.length === 1) {
    return { folder: writableFolders[0] };
  }
  if (writableFolders.length > 1) {
    return {
      error: `Multiple Read & Write folders are available (${writableFolders
        .map((f) => f.folderPath || f.name)
        .join(', ')}). Specify "folder" or "folderId" when creating a note.`,
    };
  }

  // Fallback only for unrestricted tokens syncing notes without folder snapshots
  if (folders.length === 0 && !isTokenScoped(tokenRecord)) {
    const writableNotes = visibleNotes.filter((n) => normalizeNotePermission(n) === 'readwrite');
    if (writableNotes.length > 0) {
      return {
        folder: {
          id: '__root__',
          name: 'Root (Unfiled)',
          folderPath: '/',
          permission: 'readwrite',
          allowDiagrams: writableNotes.some((n) => Boolean(n.allowDiagrams)),
          updatedAt: Date.now(),
        },
      };
    }
  }

  return {
    error: isTokenScoped(tokenRecord)
      ? 'This MCP token is not linked to any Read & Write folder. Link a Read & Write folder in MCP Connect -> Edit Token first.'
      : 'No Read & Write folder is enabled in MCP Connect. Set at least one folder to Read & Write before creating notes.',
  };
}

function hasConceptFence(markdown: string): boolean {
  return /```concept\b/i.test(markdown);
}

function diagramsChanged(existingMarkdown: string, nextMarkdown: string): boolean {
  const prevBlocks = extractConceptBlocksFromMarkdown(existingMarkdown);
  const nextBlocks = extractConceptBlocksFromMarkdown(nextMarkdown);
  if (JSON.stringify(prevBlocks) !== JSON.stringify(nextBlocks)) {
    return true;
  }
  // Catch malformed/unparseable concept blocks added by the agent as well
  const prevRawCount = (existingMarkdown.match(/```concept\b/gi) ?? []).length;
  const nextRawCount = (nextMarkdown.match(/```concept\b/gi) ?? []).length;
  return nextRawCount !== prevRawCount;
}

function buildDiagramFromToolArgs(
  args: Record<string, unknown>,
  existingNoteContent: string,
): { diagram?: ConceptDiagram; error?: string } {
  const title = typeof args.title === 'string' && args.title.trim() ? args.title.trim() : 'Concept Diagram';
  const rawNodes = Array.isArray(args.nodes) ? args.nodes : [];
  if (rawNodes.length === 0) {
    return { error: 'upsert_diagram requires at least one node in "nodes".' };
  }
  if (rawNodes.length > 60) {
    return { error: 'Diagram node limit exceeded (max 60 nodes per diagram).' };
  }

  const existingDiagrams = extractConceptBlocksFromMarkdown(existingNoteContent);
  const requestedDiagramId = typeof args.diagramId === 'string' ? args.diagramId.trim() : '';
  const matchedExisting =
    (requestedDiagramId && existingDiagrams.find((d) => d.id === requestedDiagramId)) ||
    existingDiagrams.find((d) => d.title.toLowerCase() === title.toLowerCase());

  const diagramId =
    requestedDiagramId ||
    matchedExisting?.id ||
    `diag_${crypto.randomUUID().slice(0, 8)}`;

  const builtNodes: DiagramNode[] = [];
  const nodeIdSet = new Set<string>();

  rawNodes.forEach((raw, idx) => {
    if (!raw || typeof raw !== 'object') return;
    const rec = raw as Record<string, unknown>;
    const rawId = typeof rec.id === 'string' && rec.id.trim() ? rec.id.trim() : `node_${idx + 1}`;
    const label = typeof rec.label === 'string' ? rec.label : `Node ${idx + 1}`;
    const kind: ShapeKind =
      typeof rec.kind === 'string' && VALID_SHAPE_KINDS.has(rec.kind as ShapeKind)
        ? (rec.kind as ShapeKind)
        : 'rounded';
    const color: ShapeColor | undefined =
      typeof rec.color === 'string' && VALID_SHAPE_COLORS.has(rec.color as ShapeColor)
        ? (rec.color as ShapeColor)
        : undefined;
    const icon: VaultIconId | undefined = isValidVaultIconId(rec.icon) ? rec.icon : undefined;

    const col = idx % 3;
    const row = Math.floor(idx / 3);
    const defaultX = 60 + col * 220;
    const defaultY = 60 + row * 160;
    const x = typeof rec.x === 'number' && Number.isFinite(rec.x) ? Math.round(rec.x) : defaultX;
    const y = typeof rec.y === 'number' && Number.isFinite(rec.y) ? Math.round(rec.y) : defaultY;

    const baseNode =
      icon && icon !== 'default'
        ? createIconShapeNode(icon, x, y)
        : createDefaultNode(kind, x, y, idx + 1);

    const node: DiagramNode = {
      ...baseNode,
      id: rawId,
      label,
      kind: typeof rec.kind === 'string' && VALID_SHAPE_KINDS.has(rec.kind as ShapeKind) ? kind : baseNode.kind,
      color: color ?? baseNode.color,
      ...(icon && icon !== 'default' ? { icon } : {}),
      width:
        typeof rec.width === 'number' && Number.isFinite(rec.width) && rec.width >= 40 && rec.width <= 600
          ? Math.round(rec.width)
          : baseNode.width,
      height:
        typeof rec.height === 'number' && Number.isFinite(rec.height) && rec.height >= 30 && rec.height <= 400
          ? Math.round(rec.height)
          : baseNode.height,
    };
    nodeIdSet.add(node.id);
    builtNodes.push(node);
  });

  if (builtNodes.length === 0) {
    return { error: 'No valid nodes provided for diagram.' };
  }

  const rawEdges = Array.isArray(args.edges) ? args.edges : [];
  const builtEdges: DiagramEdge[] = [];
  rawEdges.forEach((raw, idx) => {
    if (!raw || typeof raw !== 'object') return;
    const rec = raw as Record<string, unknown>;
    const fromId = typeof rec.fromId === 'string' ? rec.fromId.trim() : '';
    const toId = typeof rec.toId === 'string' ? rec.toId.trim() : '';
    if (!fromId || !toId || !nodeIdSet.has(fromId) || !nodeIdSet.has(toId)) return;

    const routeStyle: EdgeRouteStyle | undefined =
      typeof rec.routeStyle === 'string' && VALID_ROUTE_STYLES.has(rec.routeStyle as EdgeRouteStyle)
        ? (rec.routeStyle as EdgeRouteStyle)
        : 'orthogonal';
    const color: ShapeColor =
      typeof rec.color === 'string' && VALID_SHAPE_COLORS.has(rec.color as ShapeColor)
        ? (rec.color as ShapeColor)
        : 'slate';

    const edge = createEdge(
      fromId,
      toId,
      typeof rec.label === 'string' ? rec.label : '',
      {
        id: typeof rec.id === 'string' && rec.id.trim() ? rec.id.trim() : `edge_${idx + 1}`,
        style: rec.style === 'dashed' ? 'dashed' : 'solid',
        routeStyle,
        color,
        arrowStart: Boolean(rec.arrowStart),
        arrowEnd: rec.arrowEnd !== false,
      },
    );
    builtEdges.push(edge);
  });

  return {
    diagram: {
      id: diagramId,
      title,
      nodes: builtNodes,
      edges: builtEdges,
    },
  };
}

export function createMcpRouterHandlers(store: VaultStore) {
  const handleGet = (req: Request, res: Response) => {
    const token = extractBearer(req);
    if (!token) {
      res.status(401).json({
        error: 'Missing MCP Bearer token. Generate one in opennote -> MCP Connect.',
      });
      return;
    }
    const record = store.authenticateMcpToken(hashApiToken(token));
    if (!record) {
      res.status(403).json({ error: 'Invalid MCP token' });
      return;
    }

    const accept = typeof req.headers.accept === 'string' ? req.headers.accept : '';
    if (accept.includes('text/event-stream') && !accept.includes('application/json')) {
      res
        .status(405)
        .set('Allow', 'POST')
        .json({ error: 'Inbound SSE stream not offered; use POST JSON-RPC.' });
      return;
    }

    const visibleNotes = store
      .getMcpNotes(record.userId)
      .filter((n) => normalizeNotePermission(n) !== 'none' && isNoteLinkedToToken(n, record));
    const visibleFolders = store
      .getMcpFolders(record.userId)
      .filter((f) => f.permission !== 'none' && isFolderLinkedToToken(f.id, record));

    res.json({
      name: 'opennote-mcp',
      version: '1.1.0',
      protocolVersion: '2025-03-26',
      transport: 'streamable-http',
      scopes: record.scopes,
      allowedFolderIds: record.allowedFolderIds,
      allowedNoteIds: record.allowedNoteIds,
      tools: getToolsForScopes(record.scopes).map((t) => t.name),
      sharedNotesCount: record.scopes.read ? visibleNotes.length : 0,
      sharedFoldersCount: record.scopes.read ? visibleFolders.length : 0,
    });
  };

  const handleDelete = (_req: Request, res: Response) => {
    res.status(204).end();
  };

  const handlePost = (req: Request, res: Response) => {
    const token = extractBearer(req);
    if (!token) {
      res.status(401).json({
        jsonrpc: '2.0',
        id: null,
        error: { code: -32001, message: 'Missing Authorization Bearer MCP token' },
      });
      return;
    }

    const tokenRecord = store.authenticateMcpToken(hashApiToken(token));
    if (!tokenRecord) {
      res.status(403).json({
        jsonrpc: '2.0',
        id: null,
        error: { code: -32002, message: 'Invalid or revoked MCP token' },
      });
      return;
    }

    const rpc = req.body as JsonRpcRequest;
    const id = rpc?.id ?? null;

    if (!rpc || typeof rpc.method !== 'string') {
      res.status(400).json({
        jsonrpc: '2.0',
        id,
        error: { code: -32600, message: 'Invalid JSON-RPC request' },
      });
      return;
    }

    if (rpc.method.startsWith('notifications/') || rpc.id === undefined) {
      res.status(204).end();
      return;
    }

    const scopes = tokenRecord.scopes;
    const allNotes = store.getMcpNotes(tokenRecord.userId);
    const visibleNotes = allNotes.filter(
      (n) => normalizeNotePermission(n) !== 'none' && isNoteLinkedToToken(n, tokenRecord),
    );
    const allFolders = store.getMcpFolders(tokenRecord.userId);
    const visibleFolders = allFolders.filter(
      (f) => f.permission !== 'none' && isFolderLinkedToToken(f.id, tokenRecord),
    );

    switch (rpc.method) {
      case 'initialize': {
        const requestedVersion =
          typeof rpc.params?.protocolVersion === 'string' ? rpc.params.protocolVersion : '';
        const supportedVersions = ['2025-06-18', '2025-03-26', '2024-11-05'];
        const negotiatedVersion = supportedVersions.includes(requestedVersion)
          ? requestedVersion
          : '2025-03-26';
        res.json({
          jsonrpc: '2.0',
          id,
          result: {
            protocolVersion: negotiatedVersion,
            capabilities: {
              tools: { listChanged: false },
              resources: { subscribe: false, listChanged: false },
              prompts: { listChanged: false },
            },
            serverInfo: {
              name: 'opennote-mcp',
              version: '1.1.0',
            },
          },
        });
        return;
      }

      case 'ping': {
        res.json({ jsonrpc: '2.0', id, result: {} });
        return;
      }

      case 'prompts/list': {
        res.json({ jsonrpc: '2.0', id, result: { prompts: [] } });
        return;
      }

      case 'resources/templates/list': {
        res.json({ jsonrpc: '2.0', id, result: { resourceTemplates: [] } });
        return;
      }

      case 'tools/list': {
        res.json({
          jsonrpc: '2.0',
          id,
          result: { tools: getToolsForScopes(scopes) },
        });
        return;
      }

      case 'resources/list': {
        if (!scopes.read) {
          res.json({
            jsonrpc: '2.0',
            id,
            result: { resources: [] },
          });
          return;
        }
        res.json({
          jsonrpc: '2.0',
          id,
          result: {
            resources: visibleNotes.map((n) => {
              const perm = normalizeNotePermission(n);
              return {
                uri: `note://${n.id}`,
                name: n.title,
                description: `${n.folderPath || 'Root'} · ${perm === 'readwrite' ? 'Read & Write' : 'Read Only'}${
                  n.allowDiagrams && perm === 'readwrite' ? ' + Diagrams' : ''
                } (${n.tags.map((t) => `#${t}`).join(', ') || 'untagged'})`,
                mimeType: 'text/markdown',
              };
            }),
          },
        });
        return;
      }

      case 'resources/read': {
        if (!scopes.read) {
          res.json({
            jsonrpc: '2.0',
            id,
            error: { code: -32003, message: 'Token does not have read permission.' },
          });
          return;
        }
        const uri = typeof rpc.params?.uri === 'string' ? rpc.params.uri : '';
        const targetId = uri.replace(/^note:\/\//, '');
        const found = visibleNotes.find((n) => n.id === targetId);
        if (!found) {
          res.json({
            jsonrpc: '2.0',
            id,
            error: { code: -32004, message: `Note resource not found: ${uri}` },
          });
          return;
        }
        const perm = normalizeNotePermission(found);
        res.json({
          jsonrpc: '2.0',
          id,
          result: {
            contents: [
              {
                uri,
                mimeType: 'text/markdown',
                text: `# ${found.title}\nFolder: ${found.folderPath || '/'}\nPermission: ${perm}${
                  perm === 'readwrite' && found.allowDiagrams ? ' (diagrams enabled)' : ''
                }\nTags: ${found.tags.join(', ')}\n\n${found.content}`,
              },
            ],
          },
        });
        return;
      }

      case 'tools/call': {
        const toolName = typeof rpc.params?.name === 'string' ? rpc.params.name : '';
        const args = (rpc.params?.arguments as Record<string, unknown>) ?? {};

        if (toolName === 'list_folders') {
          if (!scopes.read) {
            return toolError(res, id, 'Access denied: this MCP token lacks Read permission.');
          }
          const summary = visibleFolders.map((f) => {
            const count = visibleNotes.filter((n) =>
              f.id === '__root__' ? !n.folderId : n.folderId === f.id,
            ).length;
            return {
              id: f.id,
              name: f.name,
              folderPath: f.folderPath || '/',
              permission: f.permission,
              allowDiagrams: Boolean(f.permission === 'readwrite' && f.allowDiagrams),
              sharedNotesCount: count,
            };
          });
          res.json({
            jsonrpc: '2.0',
            id,
            result: {
              content: [{ type: 'text', text: JSON.stringify(summary, null, 2) }],
            },
          });
          return;
        }

        if (toolName === 'list_notes') {
          if (!scopes.read) {
            return toolError(res, id, 'Access denied: this MCP token lacks Read permission.');
          }
          const folderFilter =
            typeof args.folder === 'string' ? args.folder.toLowerCase().trim() : '';
          const tagFilter =
            typeof args.tag === 'string' ? args.tag.toLowerCase().replace(/^#/, '').trim() : '';

          const filtered = visibleNotes.filter((n) => {
            if (folderFilter && !n.folderPath.toLowerCase().includes(folderFilter)) return false;
            if (tagFilter && !n.tags.some((t) => t.toLowerCase() === tagFilter)) return false;
            return true;
          });

          const summary = filtered.map((n) => {
            const perm = normalizeNotePermission(n);
            return {
              id: n.id,
              title: n.title,
              folderId: n.folderId ?? null,
              folderPath: n.folderPath || '/',
              tags: n.tags,
              permission: perm,
              allowDiagrams: Boolean(perm === 'readwrite' && n.allowDiagrams),
              updatedAt: new Date(n.updatedAt).toISOString(),
            };
          });

          res.json({
            jsonrpc: '2.0',
            id,
            result: {
              content: [{ type: 'text', text: JSON.stringify(summary, null, 2) }],
            },
          });
          return;
        }

        if (toolName === 'read_note') {
          if (!scopes.read) {
            return toolError(res, id, 'Access denied: this MCP token lacks Read permission.');
          }
          const noteId = typeof args.id === 'string' ? args.id.trim() : '';
          const titleQuery = typeof args.title === 'string' ? args.title.trim() : '';
          const lookup = findMatchingNote(visibleNotes, noteId, titleQuery);
          if (lookup.ambiguous) {
            return toolError(res, id, `Multiple notes match "${titleQuery}". Please read by note ID.`);
          }
          if (!lookup.note) {
            return toolError(res, id, 'Note not found in MCP-shared notes.');
          }

          const found = lookup.note;
          const perm = normalizeNotePermission(found);
          res.json({
            jsonrpc: '2.0',
            id,
            result: {
              content: [
                {
                  type: 'text',
                  text: `# ${found.title}\nFolder: ${found.folderPath || '/'}\nPermission: ${perm}${
                    perm === 'readwrite' && found.allowDiagrams ? ' (diagrams enabled)' : ''
                  }\nTags: ${found.tags.join(', ')}\n\n${found.content}`,
                },
              ],
            },
          });
          return;
        }

        if (toolName === 'search_notes') {
          if (!scopes.read) {
            return toolError(res, id, 'Access denied: this MCP token lacks Read permission.');
          }
          const query = typeof args.query === 'string' ? args.query.toLowerCase().trim() : '';
          const matches = visibleNotes.filter((n) => {
            if (!query) return true;
            if (
              n.title.toLowerCase().includes(query) ||
              n.content.toLowerCase().includes(query) ||
              n.tags.some((t) => t.toLowerCase().includes(query))
            ) {
              return true;
            }
            const blocks = extractConceptBlocksFromMarkdown(n.content);
            return blocks.some(
              (b) =>
                b.title.toLowerCase().includes(query) ||
                b.nodes.some((nd) => nd.label.toLowerCase().includes(query)) ||
                b.edges.some((ed) => (ed.label ?? '').toLowerCase().includes(query)),
            );
          });
          const payload = matches.map((n) => ({
            id: n.id,
            title: n.title,
            folderPath: n.folderPath || '/',
            tags: n.tags,
            permission: normalizeNotePermission(n),
            allowDiagrams: Boolean(
              normalizeNotePermission(n) === 'readwrite' && n.allowDiagrams,
            ),
            excerpt: n.content.slice(0, 260),
          }));
          res.json({
            jsonrpc: '2.0',
            id,
            result: {
              content: [{ type: 'text', text: JSON.stringify(payload, null, 2) }],
            },
          });
          return;
        }

        if (toolName === 'create_note') {
          if (!scopes.write) {
            return toolError(
              res,
              id,
              'Access denied: this MCP token is Read-Only and cannot create or edit notes.',
            );
          }

          const title =
            typeof args.title === 'string' && args.title.trim()
              ? args.title.trim()
              : 'Untitled MCP Note';
          const content = typeof args.content === 'string' ? args.content : '';
          const folderIdArg = typeof args.folderId === 'string' ? args.folderId.trim() : '';
          const folderArg = typeof args.folder === 'string' ? args.folder.trim() : '';
          const tags = sanitizeTags(args.tags);

          const resolved = resolveTargetFolder(
            allFolders,
            visibleNotes,
            folderIdArg,
            folderArg,
            tokenRecord,
          );
          if (!resolved.folder) {
            return toolError(res, id, resolved.error || 'Target folder is not writable.');
          }

          const targetFolder = resolved.folder;
          if (hasConceptFence(content) && (!scopes.diagrams || !targetFolder.allowDiagrams)) {
            return toolError(
              res,
              id,
              'Diagram creation denied: both the token Diagrams scope and folder Allow Diagrams permission are required to include ```concept diagrams.',
            );
          }

          const actualFolderId = targetFolder.id === '__root__' ? null : targetFolder.id;
          const now = Date.now();
          const noteId = `note_mcp_${crypto.randomUUID().slice(0, 10)}`;

          const queued = store.enqueueMcpWrite(tokenRecord.userId, {
            action: 'create',
            noteId,
            folderId: actualFolderId,
            folderPath: targetFolder.folderPath || '/',
            title,
            content,
            tags,
            allowDiagrams: Boolean(targetFolder.allowDiagrams),
          });

          store.upsertMcpNoteSnapshot(tokenRecord.userId, {
            id: queued.id,
            title,
            folderId: actualFolderId,
            folderPath: targetFolder.folderPath || '/',
            tags,
            content,
            permission: 'readwrite',
            allowDiagrams: Boolean(targetFolder.allowDiagrams),
            updatedAt: now,
          });

          res.json({
            jsonrpc: '2.0',
            id,
            result: {
              content: [
                {
                  type: 'text',
                  text: `Created note "${queued.title}" (${queued.id}) in folder "${targetFolder.folderPath || '/'}" and queued for encrypted vault sync.`,
                },
              ],
            },
          });
          return;
        }

        if (toolName === 'update_note') {
          if (!scopes.write) {
            return toolError(
              res,
              id,
              'Access denied: this MCP token is Read-Only and cannot modify notes.',
            );
          }

          const noteId = typeof args.id === 'string' ? args.id.trim() : '';
          const titleQuery = typeof args.title === 'string' ? args.title.trim() : '';
          const lookup = findMatchingNote(visibleNotes, noteId, titleQuery);
          if (lookup.ambiguous) {
            return toolError(res, id, `Multiple notes match "${titleQuery}". Please specify note ID.`);
          }
          if (!lookup.note) {
            return toolError(res, id, 'Note not found in MCP-shared notes.');
          }

          const found = lookup.note;
          if (normalizeNotePermission(found) !== 'readwrite') {
            return toolError(
              res,
              id,
              `Access denied: note "${found.title}" is set to Read Only in MCP Connect.`,
            );
          }

          const nextContent = typeof args.content === 'string' ? args.content : '';
          if (
            diagramsChanged(found.content, nextContent) &&
            (!scopes.diagrams || !found.allowDiagrams)
          ) {
            return toolError(
              res,
              id,
              'Diagram modification denied: adding or modifying ```concept blocks requires both token Diagrams permission and Allow Diagrams enabled on this note.',
            );
          }

          const nextTitle =
            typeof args.newTitle === 'string' && args.newTitle.trim()
              ? args.newTitle.trim()
              : found.title;
          const nextTags = Array.isArray(args.tags) ? sanitizeTags(args.tags) : found.tags;
          const now = Date.now();

          store.upsertMcpNoteSnapshot(tokenRecord.userId, {
            ...found,
            title: nextTitle,
            content: nextContent,
            tags: nextTags,
            updatedAt: now,
          });

          store.enqueueMcpWrite(tokenRecord.userId, {
            action: 'upsert',
            noteId: found.id,
            folderId: found.folderId ?? null,
            folderPath: found.folderPath,
            title: nextTitle,
            content: nextContent,
            tags: nextTags,
            allowDiagrams: Boolean(found.allowDiagrams),
          });

          res.json({
            jsonrpc: '2.0',
            id,
            result: {
              content: [
                {
                  type: 'text',
                  text: `Updated note "${nextTitle}" (${found.id}) and queued changes for vault sync.`,
                },
              ],
            },
          });
          return;
        }

        if (toolName === 'append_note') {
          if (!scopes.write) {
            return toolError(
              res,
              id,
              'Access denied: this MCP token is Read-Only and cannot append to notes.',
            );
          }

          const noteId = typeof args.id === 'string' ? args.id.trim() : '';
          const titleQuery = typeof args.title === 'string' ? args.title.trim() : '';
          const snippet = typeof args.content === 'string' ? args.content.trim() : '';
          const heading = typeof args.heading === 'string' ? args.heading.trim() : '';

          if (!snippet) {
            return toolError(res, id, 'append_note requires non-empty "content".');
          }

          const lookup = findMatchingNote(visibleNotes, noteId, titleQuery);
          if (lookup.ambiguous) {
            return toolError(res, id, `Multiple notes match "${titleQuery}". Please specify note ID.`);
          }
          if (!lookup.note) {
            return toolError(res, id, 'Note not found in MCP-shared notes.');
          }

          const found = lookup.note;
          if (normalizeNotePermission(found) !== 'readwrite') {
            return toolError(
              res,
              id,
              `Access denied: note "${found.title}" is set to Read Only in MCP Connect.`,
            );
          }

          if (hasConceptFence(snippet) && (!scopes.diagrams || !found.allowDiagrams)) {
            return toolError(
              res,
              id,
              'Diagram creation denied: appending ```concept blocks requires both token Diagrams permission and Allow Diagrams enabled on this note.',
            );
          }

          const base = found.content.replace(/\s+$/, '');
          const addition = heading ? `## ${heading}\n\n${snippet}` : snippet;
          const nextContent = base ? `${base}\n\n${addition}\n` : `${addition}\n`;
          const now = Date.now();

          store.upsertMcpNoteSnapshot(tokenRecord.userId, {
            ...found,
            content: nextContent,
            updatedAt: now,
          });

          store.enqueueMcpWrite(tokenRecord.userId, {
            action: 'upsert',
            noteId: found.id,
            folderId: found.folderId ?? null,
            folderPath: found.folderPath,
            title: found.title,
            content: nextContent,
            tags: found.tags,
            allowDiagrams: Boolean(found.allowDiagrams),
          });

          res.json({
            jsonrpc: '2.0',
            id,
            result: {
              content: [
                {
                  type: 'text',
                  text: `Appended update to "${found.title}" (${found.id}).`,
                },
              ],
            },
          });
          return;
        }

        if (toolName === 'set_tags') {
          if (!scopes.write) {
            return toolError(
              res,
              id,
              'Access denied: this MCP token is Read-Only and cannot modify note tags.',
            );
          }

          const noteId = typeof args.id === 'string' ? args.id.trim() : '';
          const titleQuery = typeof args.title === 'string' ? args.title.trim() : '';
          const incomingTags = sanitizeTags(args.tags);
          const mode =
            args.mode === 'remove' || args.mode === 'replace' ? args.mode : 'add';

          const lookup = findMatchingNote(visibleNotes, noteId, titleQuery);
          if (lookup.ambiguous) {
            return toolError(res, id, `Multiple notes match "${titleQuery}". Please specify note ID.`);
          }
          if (!lookup.note) {
            return toolError(res, id, 'Note not found in MCP-shared notes.');
          }

          const found = lookup.note;
          if (normalizeNotePermission(found) !== 'readwrite') {
            return toolError(
              res,
              id,
              `Access denied: note "${found.title}" is set to Read Only in MCP Connect.`,
            );
          }

          let nextTags: string[];
          if (mode === 'replace') {
            nextTags = incomingTags;
          } else if (mode === 'remove') {
            const removeSet = new Set(incomingTags);
            nextTags = found.tags.filter((t) => !removeSet.has(t.toLowerCase()));
          } else {
            nextTags = sanitizeTags([...found.tags, ...incomingTags]);
          }

          const now = Date.now();
          store.upsertMcpNoteSnapshot(tokenRecord.userId, {
            ...found,
            tags: nextTags,
            updatedAt: now,
          });
          store.enqueueMcpWrite(tokenRecord.userId, {
            action: 'upsert',
            noteId: found.id,
            folderId: found.folderId ?? null,
            folderPath: found.folderPath,
            title: found.title,
            content: found.content,
            tags: nextTags,
            allowDiagrams: Boolean(found.allowDiagrams),
          });

          res.json({
            jsonrpc: '2.0',
            id,
            result: {
              content: [
                {
                  type: 'text',
                  text: `Updated tags on "${found.title}" (${found.id}): ${
                    nextTags.map((t) => `#${t}`).join(', ') || '(none)'
                  }`,
                },
              ],
            },
          });
          return;
        }

        if (toolName === 'upsert_diagram') {
          if (!scopes.write) {
            return toolError(
              res,
              id,
              'Access denied: this MCP token is Read-Only and cannot create or modify diagrams.',
            );
          }
          if (!scopes.diagrams) {
            return toolError(
              res,
              id,
              'Access denied: this MCP token does not have the Diagrams scope enabled.',
            );
          }

          const noteIdArg = typeof args.noteId === 'string' ? args.noteId.trim() : '';
          const noteTitleArg = typeof args.noteTitle === 'string' ? args.noteTitle.trim() : '';
          const folderIdArg = typeof args.folderId === 'string' ? args.folderId.trim() : '';
          const folderArg = typeof args.folder === 'string' ? args.folder.trim() : '';
          const createIfMissing = args.createNoteIfMissing !== false;

          const lookup = findMatchingNote(visibleNotes, noteIdArg, noteTitleArg, folderArg);
          if (lookup.ambiguous) {
            return toolError(
              res,
              id,
              `Multiple notes match "${noteTitleArg}". Please specify noteId or folder.`,
            );
          }

          let targetNote = lookup.note;
          let createdNewNote = false;
          let targetFolder: McpFolderSnapshot | undefined;

          if (targetNote) {
            if (normalizeNotePermission(targetNote) !== 'readwrite') {
              return toolError(
                res,
                id,
                `Access denied: note "${targetNote.title}" is set to Read Only in MCP Connect.`,
              );
            }
            if (!targetNote.allowDiagrams) {
              return toolError(
                res,
                id,
                `Diagram permission denied: "Diagrams" is turned off for note "${targetNote.title}".`,
              );
            }
          } else {
            if (!createIfMissing) {
              return toolError(res, id, 'Target note not found and createNoteIfMissing is false.');
            }
            const resolved = resolveTargetFolder(
              allFolders,
              visibleNotes,
              folderIdArg,
              folderArg,
              tokenRecord,
            );
            if (!resolved.folder) {
              return toolError(
                res,
                id,
                resolved.error || 'Target folder is not writable for diagram creation.',
              );
            }
            targetFolder = resolved.folder;
            if (!targetFolder.allowDiagrams) {
              return toolError(
                res,
                id,
                `Diagram permission denied: enable Diagrams on folder "${targetFolder.folderPath}" in MCP Connect to let agents create diagram notes there.`,
              );
            }
            createdNewNote = true;
          }

          const existingContent = targetNote ? targetNote.content : `# ${noteTitleArg || (typeof args.title === 'string' ? args.title : 'DIAGRAM.md')}\n`;
          const diagramBuild = buildDiagramFromToolArgs(args, existingContent);
          if (!diagramBuild.diagram) {
            return toolError(res, id, diagramBuild.error || 'Invalid diagram payload.');
          }

          const nextContent = upsertConceptBlockInMarkdown(existingContent, diagramBuild.diagram);
          const now = Date.now();

          if (createdNewNote && targetFolder) {
            const newTitle = noteTitleArg || 'DIAGRAM.md';
            const newNoteId = `note_mcp_${crypto.randomUUID().slice(0, 10)}`;
            const actualFolderId = targetFolder.id === '__root__' ? null : targetFolder.id;

            store.upsertMcpNoteSnapshot(tokenRecord.userId, {
              id: newNoteId,
              title: newTitle,
              folderId: actualFolderId,
              folderPath: targetFolder.folderPath || '/',
              tags: ['diagram'],
              content: nextContent,
              permission: 'readwrite',
              allowDiagrams: true,
              updatedAt: now,
            });
            store.enqueueMcpWrite(tokenRecord.userId, {
              action: 'create',
              noteId: newNoteId,
              folderId: actualFolderId,
              folderPath: targetFolder.folderPath || '/',
              title: newTitle,
              content: nextContent,
              tags: ['diagram'],
              allowDiagrams: true,
            });

            res.json({
              jsonrpc: '2.0',
              id,
              result: {
                content: [
                  {
                    type: 'text',
                    text: `Created diagram "${diagramBuild.diagram.title}" (${diagramBuild.diagram.id}) inside new note "${newTitle}" (${newNoteId}) in folder "${targetFolder.folderPath || '/'}".`,
                  },
                ],
              },
            });
            return;
          }

          if (targetNote) {
            store.upsertMcpNoteSnapshot(tokenRecord.userId, {
              ...targetNote,
              content: nextContent,
              updatedAt: now,
            });
            store.enqueueMcpWrite(tokenRecord.userId, {
              action: 'upsert',
              noteId: targetNote.id,
              folderId: targetNote.folderId ?? null,
              folderPath: targetNote.folderPath,
              title: targetNote.title,
              content: nextContent,
              tags: targetNote.tags,
              allowDiagrams: true,
            });

            res.json({
              jsonrpc: '2.0',
              id,
              result: {
                content: [
                  {
                    type: 'text',
                    text: `Saved diagram "${diagramBuild.diagram.title}" (${diagramBuild.diagram.id}) with ${diagramBuild.diagram.nodes.length} node(s) and ${diagramBuild.diagram.edges.length} edge(s) into "${targetNote.title}" (${targetNote.id}).`,
                  },
                ],
              },
            });
            return;
          }
        }

        res.json({
          jsonrpc: '2.0',
          id,
          error: { code: -32601, message: `Unknown tool: ${toolName}` },
        });
        return;
      }

      default: {
        res.json({
          jsonrpc: '2.0',
          id,
          error: { code: -32601, message: `Method not found: ${rpc.method}` },
        });
      }
    }
  };

  return { handleGet, handlePost, handleDelete };
}
