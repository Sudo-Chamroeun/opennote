import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Eye,
  EyeOff,
  KeyRound,
  Link2,
  Pencil,
  Plug,
  RefreshCw,
  Search,
  Shapes,
  Trash2,
  X,
} from 'lucide-react';
import type {
  AuthSession,
  FolderItem,
  McpAccessLevel,
  McpTokenInfo,
  McpTokenScopes,
  NoteItem,
} from '../types';
import { getVaultIconMeta } from '../utils/icons';
import {
  FOLDER_COLORS,
  buildFolderTree,
  collectFolderSubtreeIds,
  doesMcpTokenAccessFolder,
  doesMcpTokenAccessNote,
  formatMcpTokenLinkSummary,
  getEffectiveNoteAllowDiagrams,
  getEffectiveNoteMcpPermission,
  getFolderMcpStats,
  isMcpTokenScoped,
  type FolderTreeNode,
} from '../utils/vault';
import { VaultIcon } from './VaultIcons';

interface McpModalProps {
  isOpen: boolean;
  onClose: () => void;
  session: AuthSession | null;
  folders: FolderItem[];
  notes: NoteItem[];
  onSetNotesMcpPermission: (
    noteIds: string[],
    permission: McpAccessLevel,
    allowDiagrams?: boolean,
  ) => void;
  onSetFolderMcpPermission: (
    folderId: string | null,
    permission: McpAccessLevel,
    allowDiagrams?: boolean,
  ) => void;
  onSyncMcpBridge: () => Promise<number>;
}

type McpClientId =
  | 'antigravity'
  | 'opencode'
  | 'lmstudio'
  | 'claude'
  | 'claude-desktop'
  | 'cursor'
  | 'codex'
  | 'hermes'
  | 'stdio';

interface McpPreset {
  id: McpClientId;
  name: string;
  configPath: string;
  note: string;
  buildConfig: (origin: string, token: string) => string;
}

const DEFAULT_NEW_SCOPES: McpTokenScopes = {
  read: true,
  write: true,
  diagrams: true,
};

const MCP_PRESETS: McpPreset[] = [
  {
    id: 'antigravity',
    name: 'Google Antigravity',
    configPath: '~/.gemini/antigravity/mcp_config.json',
    note: 'Open Antigravity MCP Store -> Manage MCP Servers -> View raw config and paste this block.',
    buildConfig: (origin, token) =>
      JSON.stringify(
        {
          mcpServers: {
            opennote: {
              serverUrl: `${origin}/api/mcp`,
              headers: {
                Authorization: `Bearer ${token}`,
              },
            },
          },
        },
        null,
        2,
      ),
  },
  {
    id: 'opencode',
    name: 'OpenCode',
    configPath: 'opencode.json',
    note: 'Add this remote MCP server block to your project or global opencode.json.',
    buildConfig: (origin, token) =>
      JSON.stringify(
        {
          $schema: 'https://opencode.ai/config.json',
          mcp: {
            opennote: {
              type: 'remote',
              url: `${origin}/api/mcp`,
              headers: {
                Authorization: `Bearer ${token}`,
              },
            },
          },
        },
        null,
        2,
      ),
  },
  {
    id: 'lmstudio',
    name: 'LM Studio',
    configPath: '~/.lmstudio/mcp.json',
    note: 'In LM Studio open Program -> Install -> Edit mcp.json (supports remote Bionic MCP HTTP or local stdio bridge).',
    buildConfig: (origin, token) =>
      JSON.stringify(
        {
          mcpServers: {
            opennote: {
              url: `${origin}/api/mcp`,
              headers: {
                Authorization: `Bearer ${token}`,
              },
            },
          },
        },
        null,
        2,
      ),
  },
  {
    id: 'claude',
    name: 'Claude Code',
    configPath: '.mcp.json (or CLI)',
    note: 'Run the CLI command or save as .mcp.json in your project root.',
    buildConfig: (origin, token) =>
      `# Option A — Claude Code CLI:\nclaude mcp add --transport http opennote ${origin}/api/mcp \\\n  --header "Authorization: Bearer ${token}"\n\n# Option B — .mcp.json:\n${JSON.stringify(
        {
          mcpServers: {
            opennote: {
              type: 'http',
              url: `${origin}/api/mcp`,
              headers: {
                Authorization: `Bearer ${token}`,
              },
            },
          },
        },
        null,
        2,
      )}`,
  },
  {
    id: 'claude-desktop',
    name: 'Claude Desktop',
    configPath: 'claude_desktop_config.json',
    note: 'Claude Desktop requires a stdio bridge in claude_desktop_config.json (macOS: ~/Library/Application Support/Claude/ · Windows: %APPDATA%\\Claude\\), or paste the Connector URL below in Settings -> Connectors.',
    buildConfig: (origin, token) =>
      JSON.stringify(
        {
          mcpServers: {
            opennote: {
              command: 'npx',
              args: [
                '-y',
                'mcp-remote',
                `${origin}/api/mcp`,
                '--header',
                `Authorization: Bearer ${token}`,
              ],
            },
          },
        },
        null,
        2,
      ),
  },
  {
    id: 'cursor',
    name: 'Cursor',
    configPath: '.cursor/mcp.json',
    note: 'Save in .cursor/mcp.json (workspace) or ~/.cursor/mcp.json (global).',
    buildConfig: (origin, token) =>
      JSON.stringify(
        {
          mcpServers: {
            opennote: {
              url: `${origin}/api/mcp`,
              headers: {
                Authorization: `Bearer ${token}`,
              },
            },
          },
        },
        null,
        2,
      ),
  },
  {
    id: 'codex',
    name: 'Codex CLI',
    configPath: '~/.codex/config.toml',
    note: 'Add this TOML block to your Codex CLI configuration.',
    buildConfig: (origin, token) =>
      `[mcp_servers.opennote]\nurl = "${origin}/api/mcp"\nhttp_headers = { "Authorization" = "Bearer ${token}" }`,
  },
  {
    id: 'hermes',
    name: 'Hermes Agent',
    configPath: '~/.hermes/config.yaml',
    note: 'Register opennote under mcp_servers in your Hermes Agent config.yaml.',
    buildConfig: (origin, token) =>
      `mcp_servers:\n  opennote:\n    url: "${origin}/api/mcp"\n    headers:\n      Authorization: "Bearer ${token}"`,
  },
  {
    id: 'stdio',
    name: 'Local Stdio Bridge',
    configPath: 'mcp-server.ts',
    note: 'For any local stdio-only MCP client, launch the bundled mcp-server.ts bridge.',
    buildConfig: (origin, token) =>
      JSON.stringify(
        {
          mcpServers: {
            opennote: {
              command: 'npx',
              args: ['tsx', 'mcp-server.ts'],
              env: {
                FOLIO_URL: origin,
                FOLIO_MCP_TOKEN: token,
              },
            },
          },
        },
        null,
        2,
      ),
  },
];

interface AccessSegmentedControlProps {
  value: McpAccessLevel;
  allowDiagrams: boolean;
  targetLabel: string;
  onChangeLevel: (level: McpAccessLevel) => void;
  onToggleDiagrams: () => void;
}

const AccessSegmentedControl: React.FC<AccessSegmentedControlProps> = ({
  value,
  allowDiagrams,
  targetLabel,
  onChangeLevel,
  onToggleDiagrams,
}) => {
  const levels: Array<{ id: McpAccessLevel; label: string }> = [
    { id: 'none', label: 'Off' },
    { id: 'read', label: 'Read' },
    { id: 'readwrite', label: 'Read & Write' },
  ];

  const diagActive = value === 'readwrite' && allowDiagrams;

  return (
    <div className="inline-flex items-center gap-1.5 shrink-0">
      <div
        role="group"
        aria-label={`MCP access level for ${targetLabel}`}
        className="inline-flex rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-0.5 shrink-0"
      >
        {levels.map((lvl) => {
          const active = value === lvl.id;
          let activeClass =
            'bg-slate-200 dark:bg-slate-700 text-slate-900 dark:text-white font-semibold';
          if (lvl.id === 'read' && active) {
            activeClass =
              'bg-sky-600 text-white font-semibold';
          } else if (lvl.id === 'readwrite' && active) {
            activeClass =
              'bg-emerald-600 text-white font-semibold';
          }
          return (
            <button
              key={lvl.id}
              type="button"
              aria-pressed={active}
              aria-label={`Set ${targetLabel} MCP access to ${lvl.label}`}
              onClick={() => onChangeLevel(lvl.id)}
              className={`px-2 py-0.5 text-[11px] rounded transition-colors whitespace-nowrap shrink-0 ${
                active
                  ? activeClass
                  : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
              }`}
            >
              {lvl.label}
            </button>
          );
        })}
      </div>

      <button
        type="button"
        aria-pressed={diagActive}
        aria-label={`Allow AI diagrams for ${targetLabel}`}
        title={
          diagActive
            ? 'Agents can create & edit concept diagrams here'
            : 'Click to allow agents to create/edit concept diagrams (enables Read & Write)'
        }
        onClick={onToggleDiagrams}
        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
          diagActive
            ? 'border-indigo-500 bg-indigo-600 text-white'
            : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-500 dark:text-slate-400 hover:text-indigo-600 dark:hover:text-indigo-300 hover:border-indigo-300 dark:hover:border-indigo-700'
        }`}
      >
        <Shapes className="w-3 h-3 shrink-0" />
        <span>Diagrams</span>
      </button>
    </div>
  );
};

export const McpModal: React.FC<McpModalProps> = ({
  isOpen,
  onClose,
  session,
  folders,
  notes,
  onSetNotesMcpPermission,
  onSetFolderMcpPermission,
  onSyncMcpBridge,
}) => {
  const [tokens, setTokens] = useState<McpTokenInfo[]>([]);
  const [label, setLabel] = useState('Antigravity / OpenCode');
  const [newScopes, setNewScopes] = useState<McpTokenScopes>(DEFAULT_NEW_SCOPES);
  const [newLinkMode, setNewLinkMode] = useState<'all' | 'custom'>('all');
  const [newAllowedFolderIds, setNewAllowedFolderIds] = useState<string[]>([]);
  const [newAllowedNoteIds, setNewAllowedNoteIds] = useState<string[]>([]);
  const [selectedClient, setSelectedClient] = useState<McpClientId>('antigravity');
  const [newlyCreatedToken, setNewlyCreatedToken] = useState<string | null>(null);
  const [selectedTokenId, setSelectedTokenId] = useState<string | null>(null);
  const [revealedTokenIds, setRevealedTokenIds] = useState<Record<string, boolean>>({});
  const [copied, setCopied] = useState<string | null>(null);
  const [testResult, setTestResult] = useState<string | null>(null);
  const [testing, setTesting] = useState(false);
  const [syncingBridge, setSyncingBridge] = useState(false);
  const [editingTokenId, setEditingTokenId] = useState<string | null>(null);
  const [editLabel, setEditLabel] = useState('');
  const [editScopes, setEditScopes] = useState<McpTokenScopes>(DEFAULT_NEW_SCOPES);
  const [editLinkMode, setEditLinkMode] = useState<'all' | 'custom'>('all');
  const [editAllowedFolderIds, setEditAllowedFolderIds] = useState<string[]>([]);
  const [editAllowedNoteIds, setEditAllowedNoteIds] = useState<string[]>([]);
  const [savingToken, setSavingToken] = useState(false);
  const [tokenEditError, setTokenEditError] = useState<string | null>(null);
  const [filterQuery, setFilterQuery] = useState('');
  const [section2ViewFilter, setSection2ViewFilter] = useState<'all' | 'shared' | 'off'>('all');
  const [collapsedFolderIds, setCollapsedFolderIds] = useState<Record<string, boolean>>({});

  const origin =
    typeof window !== 'undefined' ? window.location.origin : 'https://notes.yourdomain.com';
  const activeNotes = useMemo(() => notes.filter((n) => !n.deleted), [notes]);
  const activeFolders = useMemo(() => folders.filter((f) => !f.deleted), [folders]);
  const sharedNotes = useMemo(
    () => activeNotes.filter((n) => getEffectiveNoteMcpPermission(n) !== 'none'),
    [activeNotes],
  );
  const sharedCount = sharedNotes.length;
  const sharedReadOnlyCount = useMemo(
    () => sharedNotes.filter((n) => getEffectiveNoteMcpPermission(n) === 'read').length,
    [sharedNotes],
  );
  const sharedReadWriteCount = useMemo(
    () => sharedNotes.filter((n) => getEffectiveNoteMcpPermission(n) === 'readwrite').length,
    [sharedNotes],
  );
  const sharedDiagramCount = useMemo(
    () => sharedNotes.filter((n) => getEffectiveNoteAllowDiagrams(n)).length,
    [sharedNotes],
  );
  const offCount = Math.max(0, activeNotes.length - sharedCount);
  const folderTree = useMemo(
    () => buildFolderTree(activeFolders, activeNotes),
    [activeFolders, activeNotes],
  );

  const onSyncMcpBridgeRef = useRef(onSyncMcpBridge);
  onSyncMcpBridgeRef.current = onSyncMcpBridge;

  useEffect(() => {
    if (!isOpen || !session) return;
    fetch('/api/mcp-tokens', {
      headers: { Authorization: `Bearer ${session.token}` },
    })
      .then((res) => (res.ok ? res.json() : { tokens: [] }))
      .then((data) => {
        const fetched = (data.tokens ?? []) as McpTokenInfo[];
        setTokens(fetched);
        setSelectedTokenId((prev) => {
          if (prev && fetched.some((t) => t.id === prev && t.token)) return prev;
          return fetched.find((t) => Boolean(t.token))?.id ?? fetched[0]?.id ?? null;
        });
      })
      .catch(() => {});
  }, [isOpen, session]);

  useEffect(() => {
    if (!isOpen || !session) return;
    void onSyncMcpBridgeRef.current();
  }, [isOpen, session]);

  if (!isOpen) return null;

  const nextScopeState = (
    prev: McpTokenScopes,
    key: keyof McpTokenScopes,
    checked: boolean,
  ): McpTokenScopes => {
    if (key === 'write' && !checked) {
      return { ...prev, write: false, diagrams: false };
    }
    if (key === 'diagrams' && checked) {
      return { ...prev, write: true, diagrams: true };
    }
    return { ...prev, [key]: checked };
  };

  const updateNewScope = (key: keyof McpTokenScopes, checked: boolean) => {
    setNewScopes((prev) => nextScopeState(prev, key, checked));
  };

  const updateEditScope = (key: keyof McpTokenScopes, checked: boolean) => {
    setEditScopes((prev) => nextScopeState(prev, key, checked));
  };

  const toggleIdsInList = (list: string[], ids: string[]): string[] => {
    const allPresent = ids.every((id) => list.includes(id));
    if (allPresent) {
      const removeSet = new Set(ids);
      return list.filter((id) => !removeSet.has(id));
    }
    const merged = new Set(list);
    for (const id of ids) merged.add(id);
    return Array.from(merged);
  };

  const createToken = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!session) return;
    const res = await fetch('/api/mcp-tokens', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${session.token}`,
      },
      body: JSON.stringify({
        label,
        scopes: newScopes,
        allowedFolderIds: newLinkMode === 'custom' ? newAllowedFolderIds : null,
        allowedNoteIds: newLinkMode === 'custom' ? newAllowedNoteIds : null,
      }),
    });
    if (res.ok) {
      const data = await res.json();
      setNewlyCreatedToken(data.token);
      const createdInfo: McpTokenInfo = {
        ...(data.info ?? {}),
        token: data.info?.token ?? data.token,
      };
      setTokens((prev) => [createdInfo, ...prev]);
      setSelectedTokenId(createdInfo.id);
      setNewLinkMode('all');
      setNewAllowedFolderIds([]);
      setNewAllowedNoteIds([]);
      await onSyncMcpBridge();
    }
  };

  const toggleTokenScope = async (token: McpTokenInfo, key: keyof McpTokenScopes) => {
    if (!session) return;
    const current = token.scopes ?? DEFAULT_NEW_SCOPES;
    const nextScopes = nextScopeState(current, key, !current[key]);

    const res = await fetch(`/api/mcp-tokens/${token.id}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${session.token}`,
      },
      body: JSON.stringify({ scopes: nextScopes }),
    });
    if (res.ok) {
      const data = await res.json();
      setTokens((prev) =>
        prev.map((t) =>
          t.id === token.id
            ? {
                ...t,
                ...(data.info ?? {}),
                scopes: data.info?.scopes ?? nextScopes,
              }
            : t,
        ),
      );
      if (editingTokenId === token.id) {
        setEditScopes(data.info?.scopes ?? nextScopes);
      }
    }
  };

  const revokeToken = async (id: string) => {
    if (!session) return;
    const res = await fetch(`/api/mcp-tokens/${id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${session.token}` },
    });
    if (res.ok) {
      setTokens((prev) => prev.filter((t) => t.id !== id));
      if (editingTokenId === id) {
        setEditingTokenId(null);
      }
      if (selectedTokenId === id) {
        setSelectedTokenId(null);
      }
    }
  };

  const startEditingToken = (token: McpTokenInfo) => {
    setEditingTokenId(token.id);
    setEditLabel(token.label);
    setEditScopes(token.scopes ?? DEFAULT_NEW_SCOPES);
    const scoped = isMcpTokenScoped(token);
    setEditLinkMode(scoped ? 'custom' : 'all');
    setEditAllowedFolderIds(token.allowedFolderIds ?? []);
    setEditAllowedNoteIds(token.allowedNoteIds ?? []);
    setTokenEditError(null);
  };

  const saveTokenChanges = async (id: string) => {
    if (!session) return;
    const nextLabel = editLabel.trim();
    if (!nextLabel) {
      setTokenEditError('Connection name cannot be empty.');
      return;
    }
    setSavingToken(true);
    setTokenEditError(null);
    try {
      const nextAllowedFolderIds = editLinkMode === 'custom' ? editAllowedFolderIds : null;
      const nextAllowedNoteIds = editLinkMode === 'custom' ? editAllowedNoteIds : null;
      const res = await fetch(`/api/mcp-tokens/${id}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session.token}`,
        },
        body: JSON.stringify({
          label: nextLabel,
          scopes: editScopes,
          allowedFolderIds: nextAllowedFolderIds,
          allowedNoteIds: nextAllowedNoteIds,
        }),
      });
      if (!res.ok) {
        setTokenEditError('Failed to save MCP connection settings.');
        return;
      }
      const data = await res.json();
      setTokens((prev) =>
        prev.map((t) =>
          t.id === id
            ? {
                ...t,
                ...(data.info ?? {}),
                label: data.info?.label ?? nextLabel,
                scopes: data.info?.scopes ?? editScopes,
                allowedFolderIds:
                  data.info?.allowedFolderIds !== undefined
                    ? data.info.allowedFolderIds
                    : nextAllowedFolderIds,
                allowedNoteIds:
                  data.info?.allowedNoteIds !== undefined
                    ? data.info.allowedNoteIds
                    : nextAllowedNoteIds,
              }
            : t,
        ),
      );
      setEditingTokenId(null);
      await onSyncMcpBridge();
    } finally {
      setSavingToken(false);
    }
  };

  const handleSyncBridge = async () => {
    setSyncingBridge(true);
    try {
      const count = await onSyncMcpBridge();
      setTestResult(`Synced ${count} MCP-shared note(s) and folder permissions to the bridge.`);
    } finally {
      setSyncingBridge(false);
    }
  };

  const selectedTokenObj =
    tokens.find((t) => t.id === selectedTokenId) ?? tokens.find((t) => Boolean(t.token)) ?? null;
  const activeTokenSecret = selectedTokenObj?.token || newlyCreatedToken || null;

  const handleTestConnection = async () => {
    const tokenToTest = activeTokenSecret;
    if (!tokenToTest) {
      setTestResult(
        'Generate an MCP token above first (or select a saved token) to run a live JSON-RPC check.',
      );
      return;
    }
    setTesting(true);
    setTestResult(null);
    try {
      await onSyncMcpBridge();
      const res = await fetch('/api/mcp', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${tokenToTest}`,
        },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
      });
      const data = await res.json();
      if (data.result?.tools) {
        const names = (data.result.tools as Array<{ name: string }>).map((t) => t.name).join(', ');
        const tokenLabel = selectedTokenObj ? ` (${selectedTokenObj.label})` : '';
        setTestResult(`MCP endpoint ready${tokenLabel} · Permitted tools: ${names || 'none'}`);
      } else {
        setTestResult(data.error?.message || 'Unexpected MCP response');
      }
    } catch (err) {
      setTestResult(err instanceof Error ? err.message : 'MCP check failed');
    } finally {
      setTesting(false);
    }
  };

  const applyAllPermission = (permission: McpAccessLevel) => {
    for (const rootNode of folderTree.roots) {
      onSetFolderMcpPermission(rootNode.folder.id, permission, false);
    }
    const rootNoteIds = folderTree.rootNotes.map((n) => n.id);
    if (rootNoteIds.length > 0) {
      onSetNotesMcpPermission(rootNoteIds, permission, false);
    }
  };

  const tokenDisplay = activeTokenSecret || '<YOUR_MCP_TOKEN>';
  const activePreset = MCP_PRESETS.find((p) => p.id === selectedClient) ?? MCP_PRESETS[0];
  const generatedConfig = activePreset.buildConfig(origin, tokenDisplay);

  const copyText = (text: string, id: string) => {
    navigator.clipboard.writeText(text);
    setCopied(id);
    setTimeout(() => setCopied(null), 1600);
  };

  const normalizedFilter = filterQuery.trim().toLowerCase();

  const noteMatchesViewFilter = (n: NoteItem): boolean => {
    const perm = getEffectiveNoteMcpPermission(n);
    if (section2ViewFilter === 'shared') return perm !== 'none';
    if (section2ViewFilter === 'off') return perm === 'none';
    return true;
  };

  const matchesTreeNode = (node: FolderTreeNode): boolean => {
    const stats = getFolderMcpStats(node);
    const folderMatchesView =
      section2ViewFilter === 'all' ||
      (section2ViewFilter === 'shared' && stats.folderPermission !== 'none') ||
      (section2ViewFilter === 'off' && stats.folderPermission === 'none');
    const anyChildMatches = node.children.some(matchesTreeNode);
    const anyNoteMatchesView = node.notes.some(noteMatchesViewFilter);

    if (!folderMatchesView && !anyChildMatches && !anyNoteMatchesView) {
      return false;
    }

    if (!normalizedFilter) return true;
    const folderMatchesSearch = node.folder.name.toLowerCase().includes(normalizedFilter);
    const noteMatchesSearchAndView = node.notes.some(
      (n) =>
        noteMatchesViewFilter(n) &&
        (n.title || 'Untitled Note').toLowerCase().includes(normalizedFilter),
    );
    if (folderMatchesSearch && (folderMatchesView || anyNoteMatchesView)) return true;
    if (noteMatchesSearchAndView) return true;
    return anyChildMatches;
  };

  const toggleFolderCollapsed = (id: string) => {
    setCollapsedFolderIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const allCollapsibleFolderIds = [
    ...activeFolders.map((f) => f.id),
    ...(folderTree.rootNotes.length > 0 ? ['__root__'] : []),
  ];
  const areAnyFoldersExpanded = allCollapsibleFolderIds.some((id) => !collapsedFolderIds[id]);
  const toggleExpandCollapseAll = () => {
    if (areAnyFoldersExpanded) {
      const next: Record<string, boolean> = {};
      for (const id of allCollapsibleFolderIds) next[id] = true;
      setCollapsedFolderIds(next);
    } else {
      setCollapsedFolderIds({});
    }
  };

  const formatPermissionChip = (perm: McpAccessLevel, allowDiagrams: boolean) => {
    if (perm === 'none') {
      return {
        label: 'Off',
        className: 'text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/50 border-amber-200 dark:border-amber-800',
      };
    }
    if (perm === 'read') {
      return {
        label: 'Read',
        className: 'text-sky-700 dark:text-sky-300 bg-sky-50 dark:bg-sky-950/50 border-sky-200 dark:border-sky-800',
      };
    }
    if (allowDiagrams) {
      return {
        label: 'R&W + Diagrams',
        className: 'text-indigo-700 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-950/50 border-indigo-200 dark:border-indigo-800',
      };
    }
    return {
      label: 'Read & Write',
      className: 'text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800',
    };
  };

  const renderTokenLinksPicker = (
    selectedFolderIds: string[],
    selectedNoteIds: string[],
    onToggleFolders: (ids: string[]) => void,
    onToggleNote: (noteId: string) => void,
    pickerScopeLabel: string,
  ) => {
    const renderPickerFolderNode = (node: FolderTreeNode, depth = 0): React.ReactNode => {
      const stats = getFolderMcpStats(node);
      const colorMeta = FOLDER_COLORS[node.folder.color ?? 'indigo'] ?? FOLDER_COLORS.indigo;
      const folderChecked = selectedFolderIds.includes(node.folder.id);
      const subtreeIds = collectFolderSubtreeIds(node);
      const permBadge = formatPermissionChip(stats.folderPermission, stats.folderAllowDiagrams);
      const padLeft = ['pl-2.5', 'pl-6', 'pl-10', 'pl-14'][Math.min(depth, 3)];
      const notePadLeft = ['pl-8', 'pl-12', 'pl-16', 'pl-20'][Math.min(depth, 3)];

      return (
        <div key={node.folder.id}>
          <div
            className={`flex flex-wrap items-center justify-between gap-2 pr-2.5 py-1.5 bg-slate-50/70 dark:bg-slate-900/50 ${padLeft}`}
          >
            <label className="flex items-center gap-2 min-w-0 cursor-pointer">
              <input
                type="checkbox"
                checked={folderChecked}
                onChange={() => onToggleFolders(subtreeIds)}
                aria-label={`Link folder ${node.folder.name} for ${pickerScopeLabel}`}
                className="h-3.5 w-3.5 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 shrink-0"
              />
              <VaultIcon
                icon={node.folder.icon}
                kind="folder"
                isOpen={true}
                className={`w-3.5 h-3.5 shrink-0 ${colorMeta.iconClass}`}
              />
              <span className="text-xs font-medium text-slate-800 dark:text-slate-100 truncate">
                {node.folder.name}
              </span>
            </label>

            <div className="flex items-center gap-1.5 shrink-0">
              <span
                className={`px-1.5 py-0.5 rounded border text-[10px] font-medium whitespace-nowrap ${permBadge.className}`}
              >
                {permBadge.label}
              </span>
              {stats.folderPermission === 'none' && (
                <>
                  <button
                    type="button"
                    onClick={() => onSetFolderMcpPermission(node.folder.id, 'read', false)}
                    className="px-1.5 py-0.5 rounded border border-sky-200 dark:border-sky-800 text-[10px] font-medium text-sky-700 dark:text-sky-300 hover:bg-sky-50 dark:hover:bg-sky-950/60 whitespace-nowrap"
                  >
                    Share Read
                  </button>
                  <button
                    type="button"
                    onClick={() => onSetFolderMcpPermission(node.folder.id, 'readwrite', false)}
                    className="px-1.5 py-0.5 rounded border border-emerald-200 dark:border-emerald-800 text-[10px] font-medium text-emerald-700 dark:text-emerald-300 hover:bg-emerald-50 dark:hover:bg-emerald-950/60 whitespace-nowrap"
                  >
                    Share R&amp;W
                  </button>
                </>
              )}
            </div>
          </div>

          {node.notes.map((n) => {
            const notePerm = getEffectiveNoteMcpPermission(n);
            const noteDiag = getEffectiveNoteAllowDiagrams(n);
            const notePermBadge = formatPermissionChip(notePerm, noteDiag);
            const noteColorMeta = n.color ? FOLDER_COLORS[n.color] : null;
            const titleText = n.title || 'Untitled Note';
            const checked = folderChecked || selectedNoteIds.includes(n.id);
            return (
              <div
                key={n.id}
                className={`flex flex-wrap items-center justify-between gap-2 pr-2.5 py-1 text-[11px] ${notePadLeft}`}
              >
                <label className="flex items-center gap-2 min-w-0 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={checked}
                    disabled={folderChecked}
                    onChange={() => onToggleNote(n.id)}
                    aria-label={`Link note ${titleText} for ${pickerScopeLabel}`}
                    className="h-3.5 w-3.5 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 disabled:opacity-50 shrink-0"
                  />
                  <VaultIcon
                    icon={n.icon}
                    kind="note"
                    className={`w-3.5 h-3.5 shrink-0 ${
                      noteColorMeta ? noteColorMeta.iconClass : 'text-slate-400'
                    }`}
                  />
                  <span className="text-slate-700 dark:text-slate-200 truncate">{titleText}</span>
                  {folderChecked && (
                    <span className="text-[10px] text-slate-400 dark:text-slate-500 shrink-0">
                      (via folder)
                    </span>
                  )}
                </label>

                <div className="flex items-center gap-1.5 shrink-0">
                  <span
                    className={`px-1.5 py-0.5 rounded border text-[10px] font-medium whitespace-nowrap ${notePermBadge.className}`}
                  >
                    {notePermBadge.label}
                  </span>
                  {notePerm === 'none' && (
                    <button
                      type="button"
                      onClick={() => onSetNotesMcpPermission([n.id], 'read', false)}
                      className="px-1.5 py-0.5 rounded border border-sky-200 dark:border-sky-800 text-[10px] font-medium text-sky-700 dark:text-sky-300 hover:bg-sky-50 dark:hover:bg-sky-950/60 whitespace-nowrap"
                    >
                      Share Read
                    </button>
                  )}
                </div>
              </div>
            );
          })}

          {node.children.map((child) => renderPickerFolderNode(child, depth + 1))}
        </div>
      );
    };

    const rootFolderChecked = selectedFolderIds.includes('__root__');

    return (
      <div className="max-h-48 overflow-y-auto divide-y divide-slate-200 dark:divide-slate-800 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950">
        {folderTree.roots.map((rootNode) => renderPickerFolderNode(rootNode, 0))}

        {folderTree.rootNotes.length > 0 && (
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2 pl-2.5 pr-2.5 py-1.5 bg-slate-50/70 dark:bg-slate-900/50">
              <label className="flex items-center gap-2 min-w-0 cursor-pointer">
                <input
                  type="checkbox"
                  checked={rootFolderChecked}
                  onChange={() => onToggleFolders(['__root__'])}
                  aria-label={`Link folder Root (Unfiled) for ${pickerScopeLabel}`}
                  className="h-3.5 w-3.5 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 shrink-0"
                />
                <VaultIcon kind="folder" isOpen={true} className="w-3.5 h-3.5 shrink-0 text-slate-400" />
                <span className="text-xs font-medium text-slate-700 dark:text-slate-200 truncate">
                  Root (Unfiled)
                </span>
              </label>
            </div>
            {folderTree.rootNotes.map((n) => {
              const notePerm = getEffectiveNoteMcpPermission(n);
              const noteDiag = getEffectiveNoteAllowDiagrams(n);
              const notePermBadge = formatPermissionChip(notePerm, noteDiag);
              const noteColorMeta = n.color ? FOLDER_COLORS[n.color] : null;
              const titleText = n.title || 'Untitled Note';
              const checked = rootFolderChecked || selectedNoteIds.includes(n.id);
              return (
                <div
                  key={n.id}
                  className="flex flex-wrap items-center justify-between gap-2 pl-8 pr-2.5 py-1 text-[11px]"
                >
                  <label className="flex items-center gap-2 min-w-0 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={checked}
                      disabled={rootFolderChecked}
                      onChange={() => onToggleNote(n.id)}
                      aria-label={`Link note ${titleText} for ${pickerScopeLabel}`}
                      className="h-3.5 w-3.5 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 disabled:opacity-50 shrink-0"
                    />
                    <VaultIcon
                      icon={n.icon}
                      kind="note"
                      className={`w-3.5 h-3.5 shrink-0 ${
                        noteColorMeta ? noteColorMeta.iconClass : 'text-slate-400'
                      }`}
                    />
                    <span className="text-slate-700 dark:text-slate-200 truncate">{titleText}</span>
                    {rootFolderChecked && (
                      <span className="text-[10px] text-slate-400 dark:text-slate-500 shrink-0">
                        (via folder)
                      </span>
                    )}
                  </label>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <span
                      className={`px-1.5 py-0.5 rounded border text-[10px] font-medium whitespace-nowrap ${notePermBadge.className}`}
                    >
                      {notePermBadge.label}
                    </span>
                    {notePerm === 'none' && (
                      <button
                        type="button"
                        onClick={() => onSetNotesMcpPermission([n.id], 'read', false)}
                        className="px-1.5 py-0.5 rounded border border-sky-200 dark:border-sky-800 text-[10px] font-medium text-sky-700 dark:text-sky-300 hover:bg-sky-50 dark:hover:bg-sky-950/60 whitespace-nowrap"
                      >
                        Share Read
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {activeFolders.length === 0 && activeNotes.length === 0 && (
          <div className="px-3 py-3 text-[11px] text-center text-slate-400">
            No folders or notes in your vault yet.
          </div>
        )}
      </div>
    );
  };

  const renderLinkedTokensText = (matchingTokens: McpTokenInfo[]) => {
    if (!session || tokens.length === 0) return null;
    if (matchingTokens.length === 0) {
      return (
        <span
          title="No active MCP tokens are currently linked to this item"
          className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/50 text-[10px] font-medium text-amber-700 dark:text-amber-300 shrink-0"
        >
          No tokens linked
        </span>
      );
    }
    const labels = matchingTokens.map((t) => t.label);
    const preview =
      labels.length <= 2 ? labels.join(', ') : `${labels.slice(0, 2).join(', ')} +${labels.length - 2}`;
    return (
      <span
        title={`Accessible by MCP tokens: ${labels.join(', ')}`}
        className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded border border-indigo-200/80 dark:border-indigo-800/70 bg-indigo-50/80 dark:bg-indigo-950/50 text-[10px] font-medium text-indigo-700 dark:text-indigo-300 max-w-[200px] truncate shrink-0"
      >
        <Link2 className="w-2.5 h-2.5 shrink-0" />
        <span className="truncate">{preview}</span>
      </span>
    );
  };

  const getRowAccentClass = (perm: McpAccessLevel, isFolder: boolean) => {
    if (perm === 'readwrite') {
      return isFolder
        ? 'border-l-4 border-l-emerald-500 bg-emerald-50/45 dark:bg-emerald-950/20 hover:bg-emerald-50/75 dark:hover:bg-emerald-950/35'
        : 'border-l-4 border-l-emerald-500/80 bg-emerald-50/25 dark:bg-emerald-950/10 hover:bg-emerald-50/50 dark:hover:bg-emerald-950/25';
    }
    if (perm === 'read') {
      return isFolder
        ? 'border-l-4 border-l-sky-500 bg-sky-50/45 dark:bg-sky-950/20 hover:bg-sky-50/75 dark:hover:bg-sky-950/35'
        : 'border-l-4 border-l-sky-500/80 bg-sky-50/25 dark:bg-sky-950/10 hover:bg-sky-50/50 dark:hover:bg-sky-950/25';
    }
    return isFolder
      ? 'border-l-4 border-l-transparent bg-slate-50/80 dark:bg-slate-800/35 hover:bg-slate-100/80 dark:hover:bg-slate-800/60'
      : 'border-l-4 border-l-transparent hover:bg-slate-50 dark:hover:bg-slate-800/30';
  };

  const renderFolderBranch = (node: FolderTreeNode, depth = 0): React.ReactNode => {
    if (!matchesTreeNode(node)) return null;
    const stats = getFolderMcpStats(node);
    const isCollapsed =
      normalizedFilter || section2ViewFilter !== 'all'
        ? false
        : Boolean(collapsedFolderIds[node.folder.id]);
    const colorMeta = FOLDER_COLORS[node.folder.color ?? 'indigo'] ?? FOLDER_COLORS.indigo;
    const folderMatches =
      !normalizedFilter || node.folder.name.toLowerCase().includes(normalizedFilter);
    const visibleNotes = node.notes.filter(
      (n) =>
        noteMatchesViewFilter(n) &&
        (folderMatches || (n.title || 'Untitled Note').toLowerCase().includes(normalizedFilter)),
    );
    const linkedFolderTokens =
      stats.folderPermission !== 'none'
        ? tokens.filter((t) => doesMcpTokenAccessFolder(t, node.folder.id))
        : [];

    const folderIndentClass = ['pl-2.5', 'pl-6', 'pl-10', 'pl-14'][Math.min(depth, 3)];
    const noteIndentClass = ['pl-8', 'pl-12', 'pl-16', 'pl-20'][Math.min(depth, 3)];

    return (
      <div key={node.folder.id}>
        <div
          className={`flex flex-wrap items-center justify-between gap-2 pr-3 py-2 transition-colors ${folderIndentClass} ${getRowAccentClass(stats.folderPermission, true)}`}
        >
          <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
            <button
              type="button"
              onClick={() => toggleFolderCollapsed(node.folder.id)}
              aria-label={`Toggle folder ${node.folder.name}`}
              aria-expanded={!isCollapsed}
              className="p-0.5 rounded text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
            >
              {isCollapsed ? (
                <ChevronRight className="w-3.5 h-3.5" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5" />
              )}
            </button>
            <VaultIcon
              icon={node.folder.icon}
              kind="folder"
              isOpen={!isCollapsed}
              className={`w-4 h-4 shrink-0 ${colorMeta.iconClass}`}
            />
            <button
              type="button"
              onClick={() => toggleFolderCollapsed(node.folder.id)}
              title={`${node.folder.name} (${getVaultIconMeta(node.folder.icon).label})`}
              className="text-xs font-semibold text-slate-800 dark:text-slate-100 truncate text-left"
            >
              {node.folder.name}
            </button>
            <span className="text-[11px] text-slate-400 dark:text-slate-500 tabular-nums shrink-0">
              {stats.total === 0
                ? 'Empty'
                : `${stats.shared}/${stats.total} shared`}
            </span>
            {stats.folderPermission !== 'none' && renderLinkedTokensText(linkedFolderTokens)}
          </div>

          <AccessSegmentedControl
            value={stats.folderPermission}
            allowDiagrams={stats.folderAllowDiagrams}
            targetLabel={`folder ${node.folder.name}`}
            onChangeLevel={(lvl) =>
              onSetFolderMcpPermission(
                node.folder.id,
                lvl,
                lvl === 'readwrite' ? stats.folderAllowDiagrams : false,
              )
            }
            onToggleDiagrams={() =>
              onSetFolderMcpPermission(
                node.folder.id,
                'readwrite',
                !stats.folderAllowDiagrams,
              )
            }
          />
        </div>

        {!isCollapsed && (
          <div className="divide-y divide-slate-100 dark:divide-slate-800/70">
            {visibleNotes.map((n) => {
              const noteColorMeta = n.color ? FOLDER_COLORS[n.color] : null;
              const perm = getEffectiveNoteMcpPermission(n);
              const allowDiag = getEffectiveNoteAllowDiagrams(n);
              const titleText = n.title || 'Untitled Note';
              const linkedNoteTokens =
                perm !== 'none' ? tokens.filter((t) => doesMcpTokenAccessNote(t, n)) : [];
              return (
                <div
                  key={n.id}
                  className={`flex flex-wrap items-center justify-between gap-2 pr-3 py-1.5 text-xs transition-colors ${noteIndentClass} ${getRowAccentClass(perm, false)}`}
                >
                  <span className="inline-flex items-center gap-2 min-w-0 flex-wrap text-slate-700 dark:text-slate-200">
                    <VaultIcon
                      icon={n.icon}
                      kind="note"
                      className={`w-3.5 h-3.5 shrink-0 ${
                        noteColorMeta ? noteColorMeta.iconClass : 'text-slate-400'
                      }`}
                    />
                    <span className="truncate">{titleText}</span>
                    {noteColorMeta && (
                      <span
                        className="w-2 h-2 rounded-full shrink-0"
                        style={{ backgroundColor: noteColorMeta.swatch }}
                        aria-hidden="true"
                      />
                    )}
                    {perm !== 'none' && renderLinkedTokensText(linkedNoteTokens)}
                  </span>

                  <AccessSegmentedControl
                    value={perm}
                    allowDiagrams={allowDiag}
                    targetLabel={`note ${titleText}`}
                    onChangeLevel={(lvl) =>
                      onSetNotesMcpPermission(
                        [n.id],
                        lvl,
                        lvl === 'readwrite' ? allowDiag : false,
                      )
                    }
                    onToggleDiagrams={() =>
                      onSetNotesMcpPermission([n.id], 'readwrite', !allowDiag)
                    }
                  />
                </div>
              );
            })}
            {node.children.map((child) => renderFolderBranch(child, depth + 1))}
          </div>
        )}
      </div>
    );
  };

  const visibleRootNotes = folderTree.rootNotes.filter(
    (n) =>
      noteMatchesViewFilter(n) &&
      (!normalizedFilter ||
        (n.title || 'Untitled Note').toLowerCase().includes(normalizedFilter)),
  );
  const rootNoteIds = folderTree.rootNotes.map((n) => n.id);
  const rootReadWriteCount = folderTree.rootNotes.filter(
    (n) => getEffectiveNoteMcpPermission(n) === 'readwrite',
  ).length;
  const rootSharedCount = folderTree.rootNotes.filter(
    (n) => getEffectiveNoteMcpPermission(n) !== 'none',
  ).length;
  const rootPermission: McpAccessLevel =
    rootReadWriteCount > 0 ? 'readwrite' : rootSharedCount > 0 ? 'read' : 'none';
  const rootAllowDiagrams =
    rootPermission === 'readwrite' &&
    folderTree.rootNotes.some((n) => getEffectiveNoteAllowDiagrams(n));
  const isRootCollapsed = normalizedFilter ? false : Boolean(collapsedFolderIds.__root__);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/65">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="mcp-modal-title"
        className="w-full max-w-3xl 2xl:max-w-4xl max-h-[90vh] flex flex-col rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden"
      >
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 dark:border-slate-800">
          <div className="flex items-center gap-2.5">
            <Plug className="w-5 h-5 text-indigo-600 dark:text-indigo-400" />
            <h2 id="mcp-modal-title" className="text-base font-semibold text-slate-900 dark:text-white">
              MCP Connect — Coding Agents & Permissions
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close MCP Connect dialog"
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-6 space-y-6 text-sm">
          {!session ? (
            <div className="p-4 rounded-xl border border-amber-200 dark:border-amber-900 bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-200 text-xs leading-relaxed">
              You are currently in Offline-Only Local Mode. Sign in to your Docker server account to
              mint scoped MCP tokens. Folder and note access permissions configured below are saved in
              your vault and applied automatically once signed in.
            </div>
          ) : (
            <>
              {/* 1. Token management (requires signed-in session) */}
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                    1. Mint & Scope MCP Tokens
                  </h3>
                  <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                    {sharedCount} / {activeNotes.length} notes shared with MCP
                  </span>
                </div>

                <form onSubmit={createToken} className="space-y-2.5">
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      aria-label="MCP token label"
                      value={label}
                      onChange={(e) => setLabel(e.target.value)}
                      placeholder="Token label (e.g. OpenCode Project A)"
                      className="flex-1 px-3 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                    />
                    <button
                      type="submit"
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-medium whitespace-nowrap shrink-0"
                    >
                      <KeyRound className="w-3.5 h-3.5" />
                      Generate Token
                    </button>
                  </div>

                  <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-slate-600 dark:text-slate-300">
                    <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                      Capabilities:
                    </span>
                    <label className="inline-flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={newScopes.read}
                        onChange={(e) => updateNewScope('read', e.target.checked)}
                        className="h-3.5 w-3.5 rounded border-slate-300 text-sky-600 focus:ring-sky-500"
                      />
                      <span>Read & Search</span>
                    </label>
                    <label className="inline-flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={newScopes.write}
                        onChange={(e) => updateNewScope('write', e.target.checked)}
                        className="h-3.5 w-3.5 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                      />
                      <span>Write & Tag Notes</span>
                    </label>
                    <label className="inline-flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={newScopes.diagrams}
                        onChange={(e) => updateNewScope('diagrams', e.target.checked)}
                        className="h-3.5 w-3.5 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                      />
                      <span>Add / Edit Diagrams</span>
                    </label>
                  </div>

                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                        Link Access:
                      </span>
                      <div
                        role="group"
                        aria-label="New token folder access scope"
                        className="inline-flex rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-0.5"
                      >
                        <button
                          type="button"
                          aria-pressed={newLinkMode === 'all'}
                          onClick={() => setNewLinkMode('all')}
                          className={`px-2 py-0.5 text-[11px] rounded transition-colors whitespace-nowrap ${
                            newLinkMode === 'all'
                              ? 'bg-slate-800 dark:bg-slate-100 text-white dark:text-slate-900 font-semibold'
                              : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                          }`}
                        >
                          All shared folders &amp; notes
                        </button>
                        <button
                          type="button"
                          aria-pressed={newLinkMode === 'custom'}
                          onClick={() => setNewLinkMode('custom')}
                          className={`px-2 py-0.5 text-[11px] rounded transition-colors whitespace-nowrap ${
                            newLinkMode === 'custom'
                              ? 'bg-indigo-600 text-white font-semibold'
                              : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                          }`}
                        >
                          Specific folders &amp; notes
                        </button>
                      </div>
                    </div>

                    {newLinkMode === 'custom' &&
                      renderTokenLinksPicker(
                        newAllowedFolderIds,
                        newAllowedNoteIds,
                        (ids) => setNewAllowedFolderIds((prev) => toggleIdsInList(prev, ids)),
                        (noteId) => setNewAllowedNoteIds((prev) => toggleIdsInList(prev, [noteId])),
                        'new token',
                      )}
                  </div>
                </form>

                {newlyCreatedToken && (
                  <div className="p-3 rounded-lg border border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/40 space-y-1.5">
                    <div className="text-xs font-medium text-emerald-800 dark:text-emerald-200">
                      New token ready — saved securely so you can reveal, copy, or reuse it anytime:
                    </div>
                    <div className="flex items-center gap-2">
                      <code className="flex-1 px-2 py-1 rounded bg-white dark:bg-slate-950 text-xs font-mono text-slate-800 dark:text-slate-100 overflow-x-auto">
                        {newlyCreatedToken}
                      </code>
                      <button
                        type="button"
                        onClick={() => copyText(newlyCreatedToken, 'token')}
                        aria-label="Copy new MCP token"
                        className="px-2.5 py-1 rounded bg-emerald-600 text-white text-xs font-medium inline-flex items-center gap-1 whitespace-nowrap shrink-0"
                      >
                        {copied === 'token' ? (
                          <Check className="w-3.5 h-3.5" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                        {copied === 'token' ? 'Copied' : 'Copy'}
                      </button>
                    </div>
                  </div>
                )}

                {tokens.length > 0 && (
                  <div className="divide-y divide-slate-200 dark:divide-slate-800 rounded-lg border border-slate-200 dark:border-slate-800">
                    {tokens.map((t) => {
                      const isEditing = editingTokenId === t.id;
                      const scopes = t.scopes ?? DEFAULT_NEW_SCOPES;
                      const scoped = isMcpTokenScoped(t);
                      const linkSummary = formatMcpTokenLinkSummary(t, activeFolders, activeNotes);
                      const noLinkedItems = scoped && linkSummary === 'No folders or notes linked';
                      const isRevealed = Boolean(revealedTokenIds[t.id]);
                      const isSelectedForConfig = selectedTokenObj?.id === t.id;
                      return (
                        <div key={t.id} className="text-xs">
                          {isEditing ? (
                            <form
                              onSubmit={(e) => {
                                e.preventDefault();
                                void saveTokenChanges(t.id);
                              }}
                              className="p-3 space-y-3 bg-slate-50/90 dark:bg-slate-950/70"
                            >
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <span className="text-[11px] font-semibold text-indigo-700 dark:text-indigo-300">
                                  Editing MCP Connection · <code className="font-mono">{t.prefix}...</code>
                                </span>
                                <div className="flex items-center gap-1.5">
                                  <button
                                    type="submit"
                                    disabled={savingToken}
                                    className="px-2.5 py-1 rounded bg-indigo-600 text-white text-[11px] font-medium hover:bg-indigo-700 disabled:opacity-60 whitespace-nowrap"
                                  >
                                    {savingToken ? 'Saving...' : 'Save Changes'}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setEditingTokenId(null);
                                      setTokenEditError(null);
                                    }}
                                    className="px-2 py-1 rounded border border-slate-200 dark:border-slate-700 text-[11px] text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
                                  >
                                    Cancel
                                  </button>
                                </div>
                              </div>

                              <div className="space-y-1">
                                <label
                                  htmlFor={`edit-token-name-${t.id}`}
                                  className="block text-[11px] font-medium text-slate-600 dark:text-slate-300"
                                >
                                  Connection Name
                                </label>
                                <input
                                  id={`edit-token-name-${t.id}`}
                                  type="text"
                                  autoFocus
                                  aria-label={`Edit name for MCP token ${t.label}`}
                                  value={editLabel}
                                  onChange={(e) => setEditLabel(e.target.value)}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Escape') {
                                      setEditingTokenId(null);
                                      setTokenEditError(null);
                                    }
                                  }}
                                  className="w-full px-2.5 py-1.5 text-xs rounded-md border border-indigo-400 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                                />
                              </div>

                              <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-slate-600 dark:text-slate-300">
                                <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                                  Capabilities:
                                </span>
                                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                                  <input
                                    type="checkbox"
                                    checked={editScopes.read}
                                    onChange={(e) => updateEditScope('read', e.target.checked)}
                                    className="h-3.5 w-3.5 rounded border-slate-300 text-sky-600 focus:ring-sky-500"
                                  />
                                  <span>Read &amp; Search</span>
                                </label>
                                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                                  <input
                                    type="checkbox"
                                    checked={editScopes.write}
                                    onChange={(e) => updateEditScope('write', e.target.checked)}
                                    className="h-3.5 w-3.5 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                                  />
                                  <span>Write &amp; Tag Notes</span>
                                </label>
                                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                                  <input
                                    type="checkbox"
                                    checked={editScopes.write && editScopes.diagrams}
                                    onChange={(e) => updateEditScope('diagrams', e.target.checked)}
                                    className="h-3.5 w-3.5 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                                  />
                                  <span>Add / Edit Diagrams</span>
                                </label>
                              </div>

                              <div className="space-y-2">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <span className="text-[11px] font-medium text-slate-600 dark:text-slate-300">
                                    Linked Folders &amp; Notes:
                                  </span>
                                  <div
                                    role="group"
                                    aria-label={`Linked folder scope for token ${t.label}`}
                                    className="inline-flex rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-0.5"
                                  >
                                    <button
                                      type="button"
                                      aria-pressed={editLinkMode === 'all'}
                                      onClick={() => setEditLinkMode('all')}
                                      className={`px-2 py-0.5 text-[11px] rounded transition-colors whitespace-nowrap ${
                                        editLinkMode === 'all'
                                          ? 'bg-slate-800 dark:bg-slate-100 text-white dark:text-slate-900 font-semibold'
                                          : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                                      }`}
                                    >
                                      All shared folders &amp; notes
                                    </button>
                                    <button
                                      type="button"
                                      aria-pressed={editLinkMode === 'custom'}
                                      onClick={() => setEditLinkMode('custom')}
                                      className={`px-2 py-0.5 text-[11px] rounded transition-colors whitespace-nowrap ${
                                        editLinkMode === 'custom'
                                          ? 'bg-indigo-600 text-white font-semibold'
                                          : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                                      }`}
                                    >
                                      Specific folders &amp; notes
                                    </button>
                                  </div>
                                </div>

                                {editLinkMode === 'custom' ? (
                                  renderTokenLinksPicker(
                                    editAllowedFolderIds,
                                    editAllowedNoteIds,
                                    (ids) =>
                                      setEditAllowedFolderIds((prev) => toggleIdsInList(prev, ids)),
                                    (noteId) =>
                                      setEditAllowedNoteIds((prev) =>
                                        toggleIdsInList(prev, [noteId]),
                                      ),
                                    t.label,
                                  )
                                ) : (
                                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                                    This token can access any folder or note enabled in Section 2
                                    below. Switch to &ldquo;Specific folders &amp; notes&rdquo; to
                                    lock it to selected folders or files.
                                  </p>
                                )}
                              </div>

                              {tokenEditError && (
                                <p className="text-[11px] text-rose-600 dark:text-rose-400">
                                  {tokenEditError}
                                </p>
                              )}
                            </form>
                          ) : (
                            <div className="px-3 py-2.5 space-y-2">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <div className="min-w-0 space-y-0.5">
                                  <div className="flex items-center flex-wrap gap-1.5">
                                    <span className="font-medium text-slate-800 dark:text-slate-100 truncate">
                                      {t.label}
                                    </span>
                                    <span className="text-slate-400">·</span>
                                    <code className="text-slate-500 font-mono">{t.prefix}...</code>
                                    {t.token && (
                                      <button
                                        type="button"
                                        onClick={() => setSelectedTokenId(t.id)}
                                        aria-pressed={isSelectedForConfig}
                                        aria-label={`Use token ${t.label} in client config`}
                                        className={`px-1.5 py-0.5 rounded border text-[10px] font-medium whitespace-nowrap ${
                                          isSelectedForConfig
                                            ? 'border-indigo-500 bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300'
                                            : 'border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400 hover:text-indigo-600 dark:hover:text-indigo-300'
                                        }`}
                                      >
                                        {isSelectedForConfig ? 'Active in Config' : 'Use in Config'}
                                      </button>
                                    )}
                                  </div>
                                  <div
                                    className={`flex items-center gap-1 text-[11px] ${
                                      noLinkedItems
                                        ? 'text-amber-600 dark:text-amber-400 font-medium'
                                        : scoped
                                          ? 'text-indigo-600 dark:text-indigo-300 font-medium'
                                          : 'text-slate-500 dark:text-slate-400'
                                    }`}
                                  >
                                    <Link2 className="w-3 h-3 shrink-0" />
                                    <span className="truncate">{linkSummary}</span>
                                  </div>
                                </div>

                                <div className="flex items-center gap-1.5 shrink-0 flex-wrap">
                                  <div
                                    role="group"
                                    aria-label={`Capability scopes for token ${t.label}`}
                                    className="inline-flex items-center gap-1"
                                  >
                                    <button
                                      type="button"
                                      aria-pressed={scopes.read}
                                      aria-label={`Toggle Read scope for token ${t.label}`}
                                      onClick={() => void toggleTokenScope(t, 'read')}
                                      className={`px-2 py-0.5 rounded border text-[11px] font-medium whitespace-nowrap ${
                                        scopes.read
                                          ? 'border-sky-600 bg-sky-600 text-white'
                                          : 'border-slate-200 dark:border-slate-700 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200'
                                      }`}
                                    >
                                      Read
                                    </button>
                                    <button
                                      type="button"
                                      aria-pressed={scopes.write}
                                      aria-label={`Toggle Write scope for token ${t.label}`}
                                      onClick={() => void toggleTokenScope(t, 'write')}
                                      className={`px-2 py-0.5 rounded border text-[11px] font-medium whitespace-nowrap ${
                                        scopes.write
                                          ? 'border-emerald-600 bg-emerald-600 text-white'
                                          : 'border-slate-200 dark:border-slate-700 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200'
                                      }`}
                                    >
                                      Write
                                    </button>
                                    <button
                                      type="button"
                                      aria-pressed={scopes.write && scopes.diagrams}
                                      aria-label={`Toggle Diagrams scope for token ${t.label}`}
                                      onClick={() => void toggleTokenScope(t, 'diagrams')}
                                      className={`px-2 py-0.5 rounded border text-[11px] font-medium whitespace-nowrap ${
                                        scopes.write && scopes.diagrams
                                          ? 'border-indigo-600 bg-indigo-600 text-white'
                                          : 'border-slate-200 dark:border-slate-700 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200'
                                      }`}
                                    >
                                      Diagrams
                                    </button>
                                  </div>

                                  {t.token ? (
                                    <>
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setRevealedTokenIds((prev) => ({
                                            ...prev,
                                            [t.id]: !prev[t.id],
                                          }))
                                        }
                                        aria-label={
                                          isRevealed
                                            ? `Hide token ${t.label}`
                                            : `Show token ${t.label}`
                                        }
                                        title={isRevealed ? 'Hide token' : 'Reveal token'}
                                        className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
                                      >
                                        {isRevealed ? (
                                          <EyeOff className="w-3.5 h-3.5" />
                                        ) : (
                                          <Eye className="w-3.5 h-3.5" />
                                        )}
                                        <span className="text-[11px] font-medium">
                                          {isRevealed ? 'Hide' : 'Show'}
                                        </span>
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => copyText(t.token!, `tok-${t.id}`)}
                                        aria-label={`Copy token ${t.label}`}
                                        title="Copy token"
                                        className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-slate-500 hover:text-emerald-600 dark:hover:text-emerald-400 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
                                      >
                                        {copied === `tok-${t.id}` ? (
                                          <Check className="w-3.5 h-3.5 text-emerald-600" />
                                        ) : (
                                          <Copy className="w-3.5 h-3.5" />
                                        )}
                                        <span className="text-[11px] font-medium">
                                          {copied === `tok-${t.id}` ? 'Copied' : 'Copy'}
                                        </span>
                                      </button>
                                    </>
                                  ) : (
                                    <span
                                      title="Legacy token created before encrypted vaulting — generate a new token if you need to copy it again"
                                      className="text-[10px] text-slate-400 dark:text-slate-500"
                                    >
                                      Legacy key
                                    </span>
                                  )}

                                  <button
                                    type="button"
                                    onClick={() => startEditingToken(t)}
                                    aria-label={`Edit MCP token ${t.label}`}
                                    title="Edit name, scopes & linked folders"
                                    className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-slate-500 hover:text-indigo-600 dark:hover:text-indigo-400 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
                                  >
                                    <Pencil className="w-3 h-3" />
                                    <span className="text-[11px] font-medium">Edit</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => revokeToken(t.id)}
                                    aria-label={`Revoke MCP token ${t.label}`}
                                    title="Revoke key"
                                    className="p-1 text-slate-400 hover:text-rose-600 dark:hover:text-rose-400"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              </div>

                              {isRevealed && t.token && (
                                <div className="flex items-center gap-2 pt-1">
                                  <code className="flex-1 px-2 py-1 rounded bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-[11px] font-mono text-slate-800 dark:text-slate-100 overflow-x-auto select-all">
                                    {t.token}
                                  </code>
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </>
          )}

          {/* 2. Folder & Per-File Permission Matrix */}
          <div className="space-y-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/40 dark:bg-slate-900/40 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-xs font-semibold text-slate-800 dark:text-slate-100">
                  {session
                    ? '2. Folder & File Access Permissions'
                    : 'Folder & File Access Permissions'}
                </h3>
                <div className="inline-flex items-center gap-2 text-[11px] tabular-nums">
                  <span className="text-sky-600 dark:text-sky-400 font-medium">
                    {sharedReadOnlyCount} Read
                  </span>
                  <span className="text-slate-300 dark:text-slate-700">·</span>
                  <span className="text-emerald-600 dark:text-emerald-400 font-medium">
                    {sharedReadWriteCount} R&amp;W
                  </span>
                  {sharedDiagramCount > 0 && (
                    <>
                      <span className="text-slate-300 dark:text-slate-700">·</span>
                      <span className="text-indigo-600 dark:text-indigo-400 font-medium">
                        {sharedDiagramCount} Diagrams
                      </span>
                    </>
                  )}
                  <span className="text-slate-300 dark:text-slate-700">·</span>
                  <span className="text-slate-500 dark:text-slate-400">{offCount} Off</span>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => applyAllPermission('read')}
                  className="px-2 py-1 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-[11px] font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
                >
                  All Read-Only
                </button>
                <button
                  type="button"
                  onClick={() => applyAllPermission('readwrite')}
                  className="px-2 py-1 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-[11px] font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
                >
                  All Read & Write
                </button>
                <button
                  type="button"
                  onClick={() => applyAllPermission('none')}
                  className="px-2 py-1 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-[11px] font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
                >
                  Clear All
                </button>
                {session && (
                  <button
                    type="button"
                    onClick={handleSyncBridge}
                    disabled={syncingBridge}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${syncingBridge ? 'animate-spin' : ''}`} />
                    Sync MCP Bridge
                  </button>
                )}
              </div>
            </div>

            <p className="text-xs text-slate-500 dark:text-slate-400">
              Colored left borders highlight shared folders and files at a glance (blue = Read,
              green = Read &amp; Write). Notes set to Off remain zero-knowledge encrypted.
            </p>

            <div className="flex flex-wrap items-center gap-2">
              <div className="relative flex-1 min-w-[180px]">
                <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  type="search"
                  aria-label="Filter MCP folders and notes"
                  value={filterQuery}
                  onChange={(e) => setFilterQuery(e.target.value)}
                  placeholder="Filter folders or notes..."
                  className="w-full pl-8 pr-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500/40"
                />
              </div>

              <div
                role="group"
                aria-label="Filter permission rows by sharing status"
                className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 p-0.5 shrink-0"
              >
                <button
                  type="button"
                  aria-pressed={section2ViewFilter === 'all'}
                  onClick={() => setSection2ViewFilter('all')}
                  className={`px-2 py-1 text-[11px] rounded-md transition-colors whitespace-nowrap ${
                    section2ViewFilter === 'all'
                      ? 'bg-slate-800 dark:bg-slate-100 text-white dark:text-slate-900 font-semibold'
                      : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                  }`}
                >
                  All ({activeNotes.length})
                </button>
                <button
                  type="button"
                  aria-pressed={section2ViewFilter === 'shared'}
                  onClick={() => setSection2ViewFilter('shared')}
                  className={`px-2 py-1 text-[11px] rounded-md transition-colors whitespace-nowrap ${
                    section2ViewFilter === 'shared'
                      ? 'bg-emerald-600 text-white font-semibold'
                      : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                  }`}
                >
                  Shared ({sharedCount})
                </button>
                <button
                  type="button"
                  aria-pressed={section2ViewFilter === 'off'}
                  onClick={() => setSection2ViewFilter('off')}
                  className={`px-2 py-1 text-[11px] rounded-md transition-colors whitespace-nowrap ${
                    section2ViewFilter === 'off'
                      ? 'bg-slate-700 text-white font-semibold'
                      : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                  }`}
                >
                  Off ({offCount})
                </button>
              </div>

              {allCollapsibleFolderIds.length > 0 && (
                <button
                  type="button"
                  onClick={toggleExpandCollapseAll}
                  className="px-2 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-[11px] font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
                >
                  {areAnyFoldersExpanded ? 'Collapse All' : 'Expand All'}
                </button>
              )}
            </div>

            <div className="max-h-96 overflow-y-auto divide-y divide-slate-200 dark:divide-slate-800 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950">
              {folderTree.roots.map((rootNode) => renderFolderBranch(rootNode, 0))}

              {visibleRootNotes.length > 0 && (
                <div>
                  <div
                    className={`flex flex-wrap items-center justify-between gap-2 px-2.5 py-2 transition-colors ${getRowAccentClass(rootPermission, true)}`}
                  >
                      <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
                        <button
                          type="button"
                          onClick={() => toggleFolderCollapsed('__root__')}
                          aria-label="Toggle folder Root Notes"
                          aria-expanded={!isRootCollapsed}
                          className="p-0.5 rounded text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                        >
                          {isRootCollapsed ? (
                            <ChevronRight className="w-3.5 h-3.5" />
                          ) : (
                            <ChevronDown className="w-3.5 h-3.5" />
                          )}
                        </button>
                        <VaultIcon
                          kind="folder"
                          isOpen={!isRootCollapsed}
                          className="w-4 h-4 shrink-0 text-slate-400"
                        />
                        <button
                          type="button"
                          onClick={() => toggleFolderCollapsed('__root__')}
                          className="text-xs font-semibold text-slate-700 dark:text-slate-200 truncate"
                        >
                          Root (Unfiled)
                        </button>
                        <span className="text-[11px] text-slate-400 dark:text-slate-500 tabular-nums shrink-0">
                          {rootSharedCount}/{folderTree.rootNotes.length} shared
                        </span>
                        {rootPermission !== 'none' &&
                          renderLinkedTokensText(
                            tokens.filter((t) => doesMcpTokenAccessFolder(t, '__root__')),
                          )}
                      </div>

                      <AccessSegmentedControl
                        value={rootPermission}
                        allowDiagrams={rootAllowDiagrams}
                        targetLabel="folder Root (Unfiled)"
                        onChangeLevel={(lvl) =>
                          onSetFolderMcpPermission(
                            null,
                            lvl,
                            lvl === 'readwrite' ? rootAllowDiagrams : false,
                          )
                        }
                        onToggleDiagrams={() =>
                          onSetFolderMcpPermission(null, 'readwrite', !rootAllowDiagrams)
                        }
                      />
                    </div>

                    {(!isRootCollapsed || section2ViewFilter !== 'all') && (
                      <div className="divide-y divide-slate-100 dark:divide-slate-800/70">
                        {visibleRootNotes.map((n) => {
                          const noteColorMeta = n.color ? FOLDER_COLORS[n.color] : null;
                          const perm = getEffectiveNoteMcpPermission(n);
                          const allowDiag = getEffectiveNoteAllowDiagrams(n);
                          const titleText = n.title || 'Untitled Note';
                          const linkedRootNoteTokens =
                            perm !== 'none' ? tokens.filter((t) => doesMcpTokenAccessNote(t, n)) : [];
                          return (
                            <div
                              key={n.id}
                              className={`flex flex-wrap items-center justify-between gap-2 pl-8 pr-3 py-1.5 text-xs transition-colors ${getRowAccentClass(perm, false)}`}
                            >
                              <span className="inline-flex items-center gap-2 min-w-0 flex-wrap text-slate-700 dark:text-slate-200">
                                <VaultIcon
                                  icon={n.icon}
                                  kind="note"
                                  className={`w-3.5 h-3.5 shrink-0 ${
                                    noteColorMeta ? noteColorMeta.iconClass : 'text-slate-400'
                                  }`}
                                />
                                <span className="truncate">{titleText}</span>
                                {noteColorMeta && (
                                  <span
                                    className="w-2 h-2 rounded-full shrink-0"
                                    style={{ backgroundColor: noteColorMeta.swatch }}
                                    aria-hidden="true"
                                  />
                                )}
                                {perm !== 'none' && renderLinkedTokensText(linkedRootNoteTokens)}
                              </span>

                              <AccessSegmentedControl
                                value={perm}
                                allowDiagrams={allowDiag}
                                targetLabel={`note ${titleText}`}
                                onChangeLevel={(lvl) =>
                                  onSetNotesMcpPermission(
                                    [n.id],
                                    lvl,
                                    lvl === 'readwrite' ? allowDiag : false,
                                  )
                                }
                                onToggleDiagrams={() =>
                                  onSetNotesMcpPermission([n.id], 'readwrite', !allowDiag)
                                }
                              />
                            </div>
                          );
                        })}
                      </div>
                    )}
                </div>
              )}

              {activeNotes.length === 0 && activeFolders.length === 0 ? (
                <div className="px-3 py-4 text-xs text-center text-slate-400">
                  No notes or folders yet.
                </div>
              ) : (
                section2ViewFilter === 'shared' &&
                sharedCount === 0 &&
                !activeFolders.some((f) => f.mcpPermission && f.mcpPermission !== 'none') && (
                  <div className="px-3 py-4 text-xs text-center text-slate-400">
                    Nothing is shared with MCP yet. Switch to All to enable folders or notes.
                  </div>
                )
              )}
            </div>
          </div>

          {/* Multi-Agent MCP Presets */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                {session ? '3. Choose Coding Agent Client' : 'Supported Coding Agent Clients'}
              </h3>
              <div className="flex flex-wrap items-center gap-2">
                {session && tokens.some((t) => Boolean(t.token)) && (
                  <select
                    aria-label="Active MCP token for configuration"
                    value={selectedTokenObj?.id ?? ''}
                    onChange={(e) => setSelectedTokenId(e.target.value)}
                    className="px-2 py-1 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-700 dark:text-slate-200 max-w-[200px]"
                  >
                    {tokens
                      .filter((t) => Boolean(t.token))
                      .map((t) => (
                        <option key={t.id} value={t.id}>
                          Token: {t.label}
                        </option>
                      ))}
                  </select>
                )}
                {session && (
                  <button
                    type="button"
                    onClick={handleTestConnection}
                    disabled={testing}
                    className="px-2.5 py-1 rounded-md bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-xs font-medium hover:opacity-90 whitespace-nowrap"
                  >
                    {testing ? 'Testing...' : 'Test MCP Endpoint'}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => copyText(generatedConfig, 'config')}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
                >
                  {copied === 'config' ? (
                    <Check className="w-3.5 h-3.5" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                  {copied === 'config' ? 'Copied' : 'Copy Config'}
                </button>
              </div>
            </div>

            {/* Client Tabs */}
            <div
              role="tablist"
              aria-label="MCP client presets"
              className="flex flex-wrap gap-1.5 p-1 rounded-lg bg-slate-100 dark:bg-slate-800/80"
            >
              {MCP_PRESETS.map((preset) => {
                const active = preset.id === selectedClient;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setSelectedClient(preset.id)}
                    className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                      active
                        ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-white shadow-sm'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                    }`}
                  >
                    {preset.name}
                  </button>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
              <span>{activePreset.note}</span>
              <code className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-mono">
                {activePreset.configPath}
              </code>
            </div>

            <pre className="p-3 rounded-lg bg-slate-950 text-slate-100 text-xs font-mono overflow-x-auto border border-slate-800">
              <code>{generatedConfig}</code>
            </pre>

            {selectedClient === 'claude-desktop' && (
              <div className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 space-y-1.5 text-xs">
                <div className="font-medium text-slate-700 dark:text-slate-200">
                  Option B — Claude Desktop Settings -&gt; Connectors (Add custom connector URL, no Node.js needed):
                </div>
                <div className="flex items-center gap-2">
                  <code className="flex-1 px-2 py-1 rounded bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 font-mono text-[11px] text-slate-700 dark:text-slate-200 overflow-x-auto">
                    {`${origin}/api/mcp?token=${tokenDisplay}`}
                  </code>
                  <button
                    type="button"
                    onClick={() =>
                      copyText(`${origin}/api/mcp?token=${tokenDisplay}`, 'desktop-url')
                    }
                    className="px-2.5 py-1 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 font-medium inline-flex items-center gap-1 whitespace-nowrap hover:bg-slate-100 dark:hover:bg-slate-800"
                  >
                    {copied === 'desktop-url' ? (
                      <Check className="w-3.5 h-3.5" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                    {copied === 'desktop-url' ? 'Copied' : 'Copy URL'}
                  </button>
                </div>
              </div>
            )}

            {testResult && (
              <div className="px-3 py-2 rounded-lg border border-indigo-200 dark:border-indigo-900 bg-indigo-50 dark:bg-indigo-950/40 text-xs text-indigo-800 dark:text-indigo-200">
                {testResult}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
