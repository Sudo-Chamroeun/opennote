import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Eye,
  EyeOff,
  KeyRound,
  Layers,
  Plus,
  RefreshCw,
  Search,
  Terminal,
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
import { buildApiUrl, getPublicServerOrigin } from '../utils/apiClient';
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
  serverUrl?: string;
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

type ModalViewMode = 'inspect' | 'create' | 'vault';

interface McpPreset {
  id: McpClientId;
  name: string;
  configPath: string;
  note: string;
  buildConfig: (origin: string, token: string) => string;
}

const DEFAULT_SCOPES: McpTokenScopes = {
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
    note: 'In LM Studio open Program -> Install -> Edit mcp.json.',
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
    note: 'Add to claude_desktop_config.json or paste the Connector URL below in Settings -> Connectors.',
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

type AccessDropdownValue = 'none' | 'read' | 'readwrite' | 'readwrite_diagrams';

function toAccessDropdownValue(perm: McpAccessLevel, allowDiagrams: boolean): AccessDropdownValue {
  if (perm === 'none') return 'none';
  if (perm === 'read') return 'read';
  return allowDiagrams ? 'readwrite_diagrams' : 'readwrite';
}

function fromAccessDropdownValue(val: AccessDropdownValue): {
  permission: McpAccessLevel;
  allowDiagrams: boolean;
} {
  if (val === 'none') return { permission: 'none', allowDiagrams: false };
  if (val === 'read') return { permission: 'read', allowDiagrams: false };
  if (val === 'readwrite') return { permission: 'readwrite', allowDiagrams: false };
  return { permission: 'readwrite', allowDiagrams: true };
}

function maskTokenSecret(secret: string): string {
  if (secret.length <= 14) return `${secret.slice(0, 6)}••••••••`;
  return `${secret.slice(0, 12)}••••••••••••••••${secret.slice(-4)}`;
}

function formatScopeTag(scopes?: McpTokenScopes): string {
  const s = scopes ?? DEFAULT_SCOPES;
  if (!s.read && !s.write) return 'No access';
  if (s.read && !s.write) return 'Read';
  if (s.write && s.diagrams) return 'R&W + Diagrams';
  if (s.write) return 'Read & Write';
  return 'Read';
}

export const McpModal: React.FC<McpModalProps> = ({
  isOpen,
  onClose,
  session,
  serverUrl,
  folders,
  notes,
  onSetNotesMcpPermission,
  onSetFolderMcpPermission,
  onSyncMcpBridge,
}) => {
  const [tokens, setTokens] = useState<McpTokenInfo[]>([]);
  const [loadedTokensOnce, setLoadedTokensOnce] = useState(false);

  // Master-detail navigation state
  const [viewMode, setViewMode] = useState<ModalViewMode>('inspect');
  const [selectedTokenId, setSelectedTokenId] = useState<string | null>(null);

  // Create new connection state (folders/notes checkboxes SHOWN by default)
  const [newLabel, setNewLabel] = useState('');
  const [newScopes, setNewScopes] = useState<McpTokenScopes>(DEFAULT_SCOPES);
  const [newLinkMode, setNewLinkMode] = useState<'custom' | 'all'>('custom');
  const [newAllowedFolderIds, setNewAllowedFolderIds] = useState<string[]>([]);
  const [newAllowedNoteIds, setNewAllowedNoteIds] = useState<string[]>([]);
  const [newFilterQuery, setNewFilterQuery] = useState('');
  const [creatingToken, setCreatingToken] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  // Inspect selected connection state
  const [inspectNameDraft, setInspectNameDraft] = useState('');
  const [savingName, setSavingName] = useState(false);
  const [savingScopeOrLinks, setSavingScopeOrLinks] = useState(false);
  const [inspectError, setInspectError] = useState<string | null>(null);
  const [revealedTokenIds, setRevealedTokenIds] = useState<Record<string, boolean>>({});
  const [inspectFilterQuery, setInspectFilterQuery] = useState('');
  const [inspectShowMode, setInspectShowMode] = useState<'all' | 'checked'>('all');
  const [showClientConfig, setShowClientConfig] = useState(false);

  // Client setup / endpoint check
  const [selectedClient, setSelectedClient] = useState<McpClientId>('antigravity');
  const [copied, setCopied] = useState<string | null>(null);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<string | null>(null);

  // Vault overview state
  const [vaultFilterQuery, setVaultFilterQuery] = useState('');
  const [vaultViewFilter, setVaultViewFilter] = useState<'all' | 'shared' | 'off'>('all');
  const [collapsedFolderIds, setCollapsedFolderIds] = useState<Record<string, boolean>>({});
  const [syncingBridge, setSyncingBridge] = useState(false);

  const origin = getPublicServerOrigin(serverUrl);

  const activeNotes = useMemo(() => notes.filter((n) => !n.deleted && !n.archived), [notes]);
  const activeFolders = useMemo(
    () => folders.filter((f) => !f.deleted && !f.archived),
    [folders],
  );
  const folderTree = useMemo(
    () => buildFolderTree(activeFolders, activeNotes),
    [activeFolders, activeNotes],
  );

  const sharedNotes = useMemo(
    () => activeNotes.filter((n) => getEffectiveNoteMcpPermission(n) !== 'none'),
    [activeNotes],
  );
  const sharedCount = sharedNotes.length;
  const offCount = Math.max(0, activeNotes.length - sharedCount);

  const onSyncMcpBridgeRef = useRef(onSyncMcpBridge);
  onSyncMcpBridgeRef.current = onSyncMcpBridge;

  useEffect(() => {
    if (!isOpen) return;
    setTestResult(null);
    setCreateError(null);
    setInspectError(null);

    if (!session) {
      setViewMode('vault');
      setLoadedTokensOnce(true);
      return;
    }

    let cancelled = false;
    fetch(buildApiUrl('/api/mcp-tokens', serverUrl), {
      headers: { Authorization: `Bearer ${session.token}` },
    })
      .then((res) => (res.ok ? res.json() : { tokens: [] }))
      .then((data) => {
        if (cancelled) return;
        const fetched = (data.tokens ?? []) as McpTokenInfo[];
        setTokens(fetched);
        setLoadedTokensOnce(true);
        setSelectedTokenId((prev) => {
          if (prev && fetched.some((t) => t.id === prev)) return prev;
          return fetched[0]?.id ?? null;
        });
        setViewMode((prev) => {
          if (prev === 'vault' || prev === 'create') {
            return fetched.length === 0 && prev !== 'vault' ? 'create' : prev;
          }
          return fetched.length > 0 ? 'inspect' : 'create';
        });
      })
      .catch(() => {
        if (!cancelled) setLoadedTokensOnce(true);
      });

    void onSyncMcpBridgeRef.current();

    return () => {
      cancelled = true;
    };
  }, [isOpen, session]);

  const selectedToken = useMemo(
    () => tokens.find((t) => t.id === selectedTokenId) ?? tokens[0] ?? null,
    [tokens, selectedTokenId],
  );

  useEffect(() => {
    if (selectedToken) {
      setInspectNameDraft(selectedToken.label);
      setInspectError(null);
      setTestResult(null);
    }
  }, [selectedToken?.id, selectedToken?.label]);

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

  const toggleIdsInList = (list: string[], ids: string[]): { next: string[]; added: boolean } => {
    const allPresent = ids.every((id) => list.includes(id));
    if (allPresent) {
      const removeSet = new Set(ids);
      return { next: list.filter((id) => !removeSet.has(id)), added: false };
    }
    const merged = new Set(list);
    for (const id of ids) merged.add(id);
    return { next: Array.from(merged), added: true };
  };

  const findTreeNodeById = (
    nodes: FolderTreeNode[],
    folderId: string,
  ): FolderTreeNode | null => {
    for (const node of nodes) {
      if (node.folder.id === folderId) return node;
      const found = findTreeNodeById(node.children, folderId);
      if (found) return found;
    }
    return null;
  };

  // Ensure any checked folders/notes whose vault MCP permission is 'none' are promoted
  const promoteVaultPermissionsForSelection = (
    folderIds: string[],
    noteIds: string[],
    scopes: McpTokenScopes,
  ) => {
    const perm: McpAccessLevel = scopes.write ? 'readwrite' : 'read';
    const diag = Boolean(scopes.write && scopes.diagrams);
    let promoted = false;

    for (const fid of folderIds) {
      if (fid === '__root__') {
        const anyRootShared = folderTree.rootNotes.some(
          (n) => getEffectiveNoteMcpPermission(n) !== 'none',
        );
        if (!anyRootShared && folderTree.rootNotes.length > 0) {
          onSetFolderMcpPermission(null, perm, diag);
          promoted = true;
        }
        continue;
      }
      const node = findTreeNodeById(folderTree.roots, fid);
      if (!node) continue;
      const stats = getFolderMcpStats(node);
      if (stats.folderPermission === 'none') {
        onSetFolderMcpPermission(fid, perm, diag);
        promoted = true;
      }
    }

    const notesToPromote: string[] = [];
    for (const nid of noteIds) {
      const note = activeNotes.find((n) => n.id === nid);
      if (note && getEffectiveNoteMcpPermission(note) === 'none') {
        notesToPromote.push(nid);
      }
    }
    if (notesToPromote.length > 0) {
      onSetNotesMcpPermission(notesToPromote, perm, diag);
      promoted = true;
    }
    return promoted;
  };

  const seedCustomListsFromVault = (): { folderIds: string[]; noteIds: string[] } => {
    const folderIds: string[] = [];
    const walk = (node: FolderTreeNode) => {
      const stats = getFolderMcpStats(node);
      if (stats.folderPermission !== 'none') {
        folderIds.push(node.folder.id);
      }
      node.children.forEach(walk);
    };
    folderTree.roots.forEach(walk);

    const folderSet = new Set(folderIds);
    const noteIds = sharedNotes
      .filter((n) => !n.folderId || !folderSet.has(n.folderId))
      .map((n) => n.id);
    if (
      folderTree.rootNotes.length > 0 &&
      folderTree.rootNotes.every((n) => getEffectiveNoteMcpPermission(n) !== 'none')
    ) {
      folderIds.push('__root__');
    }
    return { folderIds, noteIds };
  };

  const copyText = (text: string, id: string) => {
    navigator.clipboard.writeText(text);
    setCopied(id);
    setTimeout(() => setCopied(null), 1600);
  };

  const handleOpenCreate = () => {
    setCreateError(null);
    setNewLabel('');
    setNewScopes(DEFAULT_SCOPES);
    setNewLinkMode('custom');
    setNewAllowedFolderIds([]);
    setNewAllowedNoteIds([]);
    setNewFilterQuery('');
    setViewMode('create');
  };

  const handleCreateConnection = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!session || creatingToken) return;

    const cleanLabel = newLabel.trim() || `MCP ${tokens.length + 1}`;
    if (newLinkMode === 'custom' && newAllowedFolderIds.length === 0 && newAllowedNoteIds.length === 0) {
      setCreateError('Select at least one folder or note to share with this connection.');
      return;
    }

    setCreatingToken(true);
    setCreateError(null);
    try {
      const res = await fetch(buildApiUrl('/api/mcp-tokens', serverUrl), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session.token}`,
        },
        body: JSON.stringify({
          label: cleanLabel,
          scopes: newScopes,
          allowedFolderIds: newLinkMode === 'custom' ? newAllowedFolderIds : null,
          allowedNoteIds: newLinkMode === 'custom' ? newAllowedNoteIds : null,
        }),
      });

      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setCreateError(data.error || 'Could not create MCP connection.');
        return;
      }

      const data = await res.json();
      const createdInfo: McpTokenInfo = {
        ...(data.info ?? {}),
        token: data.info?.token ?? data.token,
      };

      if (newLinkMode === 'custom') {
        promoteVaultPermissionsForSelection(newAllowedFolderIds, newAllowedNoteIds, newScopes);
      }

      setTokens((prev) => [createdInfo, ...prev]);
      setSelectedTokenId(createdInfo.id);
      setRevealedTokenIds((prev) => ({ ...prev, [createdInfo.id]: true }));
      setViewMode('inspect');
      setShowClientConfig(false);
      await onSyncMcpBridge();
    } catch (err) {
      setCreateError(err instanceof Error ? err.message : 'Failed to create connection');
    } finally {
      setCreatingToken(false);
    }
  };

  const patchSelectedToken = async (
    token: McpTokenInfo,
    patch: {
      label?: string;
      scopes?: McpTokenScopes;
      allowedFolderIds?: string[] | null;
      allowedNoteIds?: string[] | null;
    },
  ): Promise<boolean> => {
    if (!session) return false;
    setInspectError(null);
    try {
      const res = await fetch(buildApiUrl(`/api/mcp-tokens/${token.id}`, serverUrl), {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session.token}`,
        },
        body: JSON.stringify(patch),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setInspectError(data.error || 'Could not update connection settings.');
        return false;
      }
      const data = await res.json();
      setTokens((prev) =>
        prev.map((t) =>
          t.id === token.id
            ? {
                ...t,
                ...(data.info ?? {}),
                label: data.info?.label ?? patch.label ?? t.label,
                scopes: data.info?.scopes ?? patch.scopes ?? t.scopes,
                allowedFolderIds:
                  patch.allowedFolderIds !== undefined
                    ? data.info?.allowedFolderIds !== undefined
                      ? data.info.allowedFolderIds
                      : patch.allowedFolderIds
                    : t.allowedFolderIds,
                allowedNoteIds:
                  patch.allowedNoteIds !== undefined
                    ? data.info?.allowedNoteIds !== undefined
                      ? data.info.allowedNoteIds
                      : patch.allowedNoteIds
                    : t.allowedNoteIds,
              }
            : t,
        ),
      );
      return true;
    } catch (err) {
      setInspectError(err instanceof Error ? err.message : 'Failed to save changes.');
      return false;
    }
  };

  const handleSaveName = async () => {
    if (!selectedToken) return;
    const clean = inspectNameDraft.trim();
    if (!clean) {
      setInspectError('Connection name cannot be empty.');
      return;
    }
    setSavingName(true);
    try {
      await patchSelectedToken(selectedToken, { label: clean });
    } finally {
      setSavingName(false);
    }
  };

  const handleToggleInspectScope = async (key: keyof McpTokenScopes) => {
    if (!selectedToken || savingScopeOrLinks) return;
    const current = selectedToken.scopes ?? DEFAULT_SCOPES;
    const next = nextScopeState(current, key, !current[key]);
    setSavingScopeOrLinks(true);
    try {
      await patchSelectedToken(selectedToken, { scopes: next });
    } finally {
      setSavingScopeOrLinks(false);
    }
  };

  const handleSwitchInspectScopeMode = async (mode: 'custom' | 'all') => {
    if (!selectedToken || savingScopeOrLinks) return;
    const currentlyScoped = isMcpTokenScoped(selectedToken);
    if ((mode === 'custom') === currentlyScoped) return;

    setSavingScopeOrLinks(true);
    try {
      if (mode === 'all') {
        await patchSelectedToken(selectedToken, {
          allowedFolderIds: null,
          allowedNoteIds: null,
        });
      } else {
        const seeded = seedCustomListsFromVault();
        await patchSelectedToken(selectedToken, {
          allowedFolderIds: seeded.folderIds,
          allowedNoteIds: seeded.noteIds,
        });
      }
    } finally {
      setSavingScopeOrLinks(false);
    }
  };

  const handleToggleInspectFolders = async (subtreeIds: string[]) => {
    if (!selectedToken || savingScopeOrLinks) return;
    const scopes = selectedToken.scopes ?? DEFAULT_SCOPES;
    const baseFolders = isMcpTokenScoped(selectedToken)
      ? (selectedToken.allowedFolderIds ?? [])
      : seedCustomListsFromVault().folderIds;
    const baseNotes = isMcpTokenScoped(selectedToken)
      ? (selectedToken.allowedNoteIds ?? [])
      : seedCustomListsFromVault().noteIds;

    const { next: nextFolderIds, added } = toggleIdsInList(baseFolders, subtreeIds);
    setSavingScopeOrLinks(true);
    try {
      const ok = await patchSelectedToken(selectedToken, {
        allowedFolderIds: nextFolderIds,
        allowedNoteIds: baseNotes,
      });
      if (ok && added) {
        const promoted = promoteVaultPermissionsForSelection(subtreeIds, [], scopes);
        if (promoted) {
          await onSyncMcpBridge();
        }
      }
    } finally {
      setSavingScopeOrLinks(false);
    }
  };

  const handleToggleInspectNote = async (noteId: string) => {
    if (!selectedToken || savingScopeOrLinks) return;
    const scopes = selectedToken.scopes ?? DEFAULT_SCOPES;
    const baseFolders = isMcpTokenScoped(selectedToken)
      ? (selectedToken.allowedFolderIds ?? [])
      : seedCustomListsFromVault().folderIds;
    const baseNotes = isMcpTokenScoped(selectedToken)
      ? (selectedToken.allowedNoteIds ?? [])
      : seedCustomListsFromVault().noteIds;

    const { next: nextNoteIds, added } = toggleIdsInList(baseNotes, [noteId]);
    setSavingScopeOrLinks(true);
    try {
      const ok = await patchSelectedToken(selectedToken, {
        allowedFolderIds: baseFolders,
        allowedNoteIds: nextNoteIds,
      });
      if (ok && added) {
        const promoted = promoteVaultPermissionsForSelection([], [noteId], scopes);
        if (promoted) {
          await onSyncMcpBridge();
        }
      }
    } finally {
      setSavingScopeOrLinks(false);
    }
  };

  const handleRevokeToken = async (id: string) => {
    if (!session) return;
    const res = await fetch(buildApiUrl(`/api/mcp-tokens/${id}`, serverUrl), {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${session.token}` },
    });
    if (res.ok) {
      const remaining = tokens.filter((t) => t.id !== id);
      setTokens(remaining);
      if (selectedTokenId === id) {
        const nextSelected = remaining[0]?.id ?? null;
        setSelectedTokenId(nextSelected);
        if (!nextSelected) {
          setViewMode('create');
        }
      }
    }
  };

  const handleTestConnection = async () => {
    const tokenToTest = selectedToken?.token;
    if (!tokenToTest) {
      setTestResult('Select or create a connection with a visible token to test the endpoint.');
      return;
    }
    setTesting(true);
    setTestResult(null);
    try {
      await onSyncMcpBridge();
      const res = await fetch(buildApiUrl('/api/mcp', serverUrl), {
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
        setTestResult(`Connected (${selectedToken.label}) · Tools: ${names || 'none'}`);
      } else {
        setTestResult(data.error?.message || 'Unexpected MCP response');
      }
    } catch (err) {
      setTestResult(err instanceof Error ? err.message : 'MCP check failed');
    } finally {
      setTesting(false);
    }
  };

  const handleSyncBridge = async () => {
    setSyncingBridge(true);
    try {
      const count = await onSyncMcpBridge();
      setTestResult(`Synced ${count} shared note(s) to the MCP bridge.`);
    } finally {
      setSyncingBridge(false);
    }
  };

  const applyAllVaultPermission = (permission: McpAccessLevel) => {
    for (const rootNode of folderTree.roots) {
      onSetFolderMcpPermission(rootNode.folder.id, permission, false);
    }
    const rootNoteIds = folderTree.rootNotes.map((n) => n.id);
    if (rootNoteIds.length > 0) {
      onSetNotesMcpPermission(rootNoteIds, permission, false);
    }
  };

  const activeTokenDisplay = selectedToken?.token || '<YOUR_MCP_TOKEN>';
  const activePreset = MCP_PRESETS.find((p) => p.id === selectedClient) ?? MCP_PRESETS[0];
  const generatedConfig = activePreset.buildConfig(origin, activeTokenDisplay);

  const filterMatchesText = (text: string, q: string) =>
    !q.trim() || text.toLowerCase().includes(q.trim().toLowerCase());

  // Reusable clean checkbox picker tree (used in Create + Inspect modes)
  const renderConnectionAccessTree = (opts: {
    mode: 'create' | 'inspect';
    scoped: boolean;
    selectedFolderIds: string[];
    selectedNoteIds: string[];
    query: string;
    showCheckedOnly?: boolean;
    onToggleFolders: (subtreeIds: string[]) => void;
    onToggleNote: (noteId: string) => void;
    disabled?: boolean;
  }) => {
    const q = opts.query.trim().toLowerCase();

    const nodeHasCheckedOrMatches = (node: FolderTreeNode): boolean => {
      const folderChecked = opts.scoped
        ? opts.selectedFolderIds.includes(node.folder.id)
        : getFolderMcpStats(node).folderPermission !== 'none';
      const anyNoteChecked = node.notes.some((n) =>
        opts.scoped
          ? folderChecked || opts.selectedNoteIds.includes(n.id)
          : getEffectiveNoteMcpPermission(n) !== 'none',
      );
      const anyChildMatches = node.children.some(nodeHasCheckedOrMatches);

      if (opts.showCheckedOnly && !folderChecked && !anyNoteChecked && !anyChildMatches) {
        return false;
      }
      if (!q) return true;
      if (node.folder.name.toLowerCase().includes(q)) return true;
      if (node.notes.some((n) => (n.title || 'Untitled Note').toLowerCase().includes(q))) {
        return true;
      }
      return anyChildMatches;
    };

    const renderFolderNode = (node: FolderTreeNode, depth = 0): React.ReactNode => {
      if (!nodeHasCheckedOrMatches(node)) return null;
      const stats = getFolderMcpStats(node);
      const colorMeta = FOLDER_COLORS[node.folder.color ?? 'indigo'] ?? FOLDER_COLORS.indigo;
      const subtreeIds = collectFolderSubtreeIds(node);
      const folderChecked = opts.scoped
        ? opts.selectedFolderIds.includes(node.folder.id)
        : stats.folderPermission !== 'none';
      const folderAccessVal = toAccessDropdownValue(stats.folderPermission, stats.folderAllowDiagrams);
      const folderMatchesSearch = !q || node.folder.name.toLowerCase().includes(q);
      const visibleNotes = node.notes.filter((n) => {
        const noteChecked = folderChecked || (opts.scoped
          ? opts.selectedNoteIds.includes(n.id)
          : getEffectiveNoteMcpPermission(n) !== 'none');
        if (opts.showCheckedOnly && !noteChecked) return false;
        if (folderMatchesSearch) return true;
        return (n.title || 'Untitled Note').toLowerCase().includes(q);
      });

      const padLeft = ['pl-3', 'pl-7', 'pl-11', 'pl-14'][Math.min(depth, 3)];
      const notePadLeft = ['pl-8', 'pl-12', 'pl-16', 'pl-20'][Math.min(depth, 3)];

      return (
        <div key={node.folder.id}>
          <div
            className={`flex items-center justify-between gap-2 pr-3 py-2 transition-colors ${padLeft} ${
              folderChecked
                ? 'bg-indigo-50/45 dark:bg-indigo-950/20'
                : 'hover:bg-slate-50 dark:hover:bg-slate-900/50'
            }`}
          >
            <label className="flex items-center gap-2 min-w-0 flex-1 cursor-pointer">
              <input
                type="checkbox"
                checked={folderChecked}
                disabled={opts.disabled || !opts.scoped}
                onChange={() => opts.onToggleFolders(subtreeIds)}
                aria-label={`Share folder ${node.folder.name}`}
                className="h-3.5 w-3.5 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 disabled:opacity-50 shrink-0"
              />
              <VaultIcon
                icon={node.folder.icon}
                kind="folder"
                isOpen={true}
                className={`w-4 h-4 shrink-0 ${colorMeta.iconClass}`}
              />
              <span className="text-xs font-medium text-slate-800 dark:text-slate-100 truncate">
                {node.folder.name}
              </span>
              {node.notes.length > 0 && (
                <span className="text-[11px] text-slate-400 dark:text-slate-500 tabular-nums shrink-0">
                  ({node.notes.length})
                </span>
              )}
            </label>

            {opts.mode === 'inspect' && (folderChecked || stats.folderPermission !== 'none') && (
              <select
                aria-label={`Access level for folder ${node.folder.name}`}
                value={folderAccessVal}
                onChange={(e) => {
                  const next = fromAccessDropdownValue(e.target.value as AccessDropdownValue);
                  onSetFolderMcpPermission(node.folder.id, next.permission, next.allowDiagrams);
                  void onSyncMcpBridge();
                }}
                className="px-2 py-0.5 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-[11px] text-slate-700 dark:text-slate-200 shrink-0"
              >
                <option value="read">Read Only</option>
                <option value="readwrite">Read &amp; Write</option>
                <option value="readwrite_diagrams">R&amp;W + Diagrams</option>
                <option value="none">Vault: Off</option>
              </select>
            )}
          </div>

          {visibleNotes.map((n) => {
            const notePerm = getEffectiveNoteMcpPermission(n);
            const noteDiag = getEffectiveNoteAllowDiagrams(n);
            const noteAccessVal = toAccessDropdownValue(notePerm, noteDiag);
            const noteColorMeta = n.color ? FOLDER_COLORS[n.color] : null;
            const titleText = n.title || 'Untitled Note';
            const noteChecked = opts.scoped
              ? folderChecked || opts.selectedNoteIds.includes(n.id)
              : notePerm !== 'none';

            return (
              <div
                key={n.id}
                className={`flex items-center justify-between gap-2 pr-3 py-1.5 text-xs ${notePadLeft} ${
                  noteChecked
                    ? 'bg-indigo-50/20 dark:bg-indigo-950/10'
                    : 'hover:bg-slate-50 dark:hover:bg-slate-900/40'
                }`}
              >
                <label className="flex items-center gap-2 min-w-0 flex-1 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={noteChecked}
                    disabled={opts.disabled || !opts.scoped || folderChecked}
                    onChange={() => opts.onToggleNote(n.id)}
                    aria-label={`Share note ${titleText}`}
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
                  {folderChecked && opts.scoped && (
                    <span className="text-[10px] text-slate-400 dark:text-slate-500 shrink-0">
                      via folder
                    </span>
                  )}
                </label>

                {opts.mode === 'inspect' && (noteChecked || notePerm !== 'none') && (
                  <select
                    aria-label={`Access level for note ${titleText}`}
                    value={noteAccessVal}
                    onChange={(e) => {
                      const next = fromAccessDropdownValue(e.target.value as AccessDropdownValue);
                      onSetNotesMcpPermission([n.id], next.permission, next.allowDiagrams);
                      void onSyncMcpBridge();
                    }}
                    className="px-2 py-0.5 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-[11px] text-slate-700 dark:text-slate-200 shrink-0"
                  >
                    <option value="read">Read Only</option>
                    <option value="readwrite">Read &amp; Write</option>
                    <option value="readwrite_diagrams">R&amp;W + Diagrams</option>
                    <option value="none">Vault: Off</option>
                  </select>
                )}
              </div>
            );
          })}

          {node.children.map((child) => renderFolderNode(child, depth + 1))}
        </div>
      );
    };

    const rootNotesVisible = folderTree.rootNotes.filter((n) => {
      const rootChecked = opts.scoped
        ? opts.selectedFolderIds.includes('__root__')
        : folderTree.rootNotes.some((rn) => getEffectiveNoteMcpPermission(rn) !== 'none');
      const noteChecked =
        rootChecked ||
        (opts.scoped
          ? opts.selectedNoteIds.includes(n.id)
          : getEffectiveNoteMcpPermission(n) !== 'none');
      if (opts.showCheckedOnly && !noteChecked) return false;
      return filterMatchesText(n.title || 'Untitled Note', q) || filterMatchesText('Root (Unfiled)', q);
    });

    const rootFolderChecked = opts.scoped
      ? opts.selectedFolderIds.includes('__root__')
      : folderTree.rootNotes.some((n) => getEffectiveNoteMcpPermission(n) !== 'none');

    const anyRendered =
      folderTree.roots.some(nodeHasCheckedOrMatches) || rootNotesVisible.length > 0;

    return (
      <div className="max-h-64 overflow-y-auto divide-y divide-slate-200/80 dark:divide-slate-800 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950">
        {folderTree.roots.map((rootNode) => renderFolderNode(rootNode, 0))}

        {rootNotesVisible.length > 0 && (
          <div>
            <div
              className={`flex items-center justify-between gap-2 px-3 py-2 ${
                rootFolderChecked
                  ? 'bg-indigo-50/45 dark:bg-indigo-950/20'
                  : 'hover:bg-slate-50 dark:hover:bg-slate-900/50'
              }`}
            >
              <label className="flex items-center gap-2 min-w-0 flex-1 cursor-pointer">
                <input
                  type="checkbox"
                  checked={rootFolderChecked}
                  disabled={opts.disabled || !opts.scoped}
                  onChange={() => opts.onToggleFolders(['__root__'])}
                  aria-label="Share folder Root (Unfiled)"
                  className="h-3.5 w-3.5 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 disabled:opacity-50 shrink-0"
                />
                <VaultIcon kind="folder" isOpen={true} className="w-4 h-4 shrink-0 text-slate-400" />
                <span className="text-xs font-medium text-slate-700 dark:text-slate-200 truncate">
                  Root (Unfiled)
                </span>
                <span className="text-[11px] text-slate-400 dark:text-slate-500 tabular-nums shrink-0">
                  ({folderTree.rootNotes.length})
                </span>
              </label>
            </div>
            {rootNotesVisible.map((n) => {
              const notePerm = getEffectiveNoteMcpPermission(n);
              const noteDiag = getEffectiveNoteAllowDiagrams(n);
              const noteAccessVal = toAccessDropdownValue(notePerm, noteDiag);
              const noteColorMeta = n.color ? FOLDER_COLORS[n.color] : null;
              const titleText = n.title || 'Untitled Note';
              const noteChecked = opts.scoped
                ? rootFolderChecked || opts.selectedNoteIds.includes(n.id)
                : notePerm !== 'none';
              return (
                <div
                  key={n.id}
                  className={`flex items-center justify-between gap-2 pl-8 pr-3 py-1.5 text-xs ${
                    noteChecked
                      ? 'bg-indigo-50/20 dark:bg-indigo-950/10'
                      : 'hover:bg-slate-50 dark:hover:bg-slate-900/40'
                  }`}
                >
                  <label className="flex items-center gap-2 min-w-0 flex-1 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={noteChecked}
                      disabled={opts.disabled || !opts.scoped || rootFolderChecked}
                      onChange={() => opts.onToggleNote(n.id)}
                      aria-label={`Share note ${titleText}`}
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
                    {rootFolderChecked && opts.scoped && (
                      <span className="text-[10px] text-slate-400 dark:text-slate-500 shrink-0">
                        via folder
                      </span>
                    )}
                  </label>

                  {opts.mode === 'inspect' && (noteChecked || notePerm !== 'none') && (
                    <select
                      aria-label={`Access level for note ${titleText}`}
                      value={noteAccessVal}
                      onChange={(e) => {
                        const next = fromAccessDropdownValue(e.target.value as AccessDropdownValue);
                        onSetNotesMcpPermission([n.id], next.permission, next.allowDiagrams);
                        void onSyncMcpBridge();
                      }}
                      className="px-2 py-0.5 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-[11px] text-slate-700 dark:text-slate-200 shrink-0"
                    >
                      <option value="read">Read Only</option>
                      <option value="readwrite">Read &amp; Write</option>
                      <option value="readwrite_diagrams">R&amp;W + Diagrams</option>
                      <option value="none">Vault: Off</option>
                    </select>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {!anyRendered && (
          <div className="px-4 py-6 text-xs text-center text-slate-400">
            {activeFolders.length === 0 && activeNotes.length === 0
              ? 'No folders or notes in your vault yet.'
              : opts.showCheckedOnly
                ? 'No folders or notes selected for this connection yet. Switch to "All" to select items.'
                : 'No folders or notes match your search.'}
          </div>
        )}
      </div>
    );
  };

  // Vault Access Overview helpers
  const normalizedVaultFilter = vaultFilterQuery.trim().toLowerCase();
  const noteMatchesVaultFilter = (n: NoteItem): boolean => {
    const perm = getEffectiveNoteMcpPermission(n);
    if (vaultViewFilter === 'shared') return perm !== 'none';
    if (vaultViewFilter === 'off') return perm === 'none';
    return true;
  };
  const matchesVaultTreeNode = (node: FolderTreeNode): boolean => {
    const stats = getFolderMcpStats(node);
    const folderMatchesView =
      vaultViewFilter === 'all' ||
      (vaultViewFilter === 'shared' && stats.folderPermission !== 'none') ||
      (vaultViewFilter === 'off' && stats.folderPermission === 'none');
    const anyChild = node.children.some(matchesVaultTreeNode);
    const anyNote = node.notes.some(noteMatchesVaultFilter);
    if (!folderMatchesView && !anyChild && !anyNote) return false;
    if (!normalizedVaultFilter) return true;
    const folderHit = node.folder.name.toLowerCase().includes(normalizedVaultFilter);
    const noteHit = node.notes.some(
      (n) =>
        noteMatchesVaultFilter(n) &&
        (n.title || 'Untitled Note').toLowerCase().includes(normalizedVaultFilter),
    );
    if (folderHit && (folderMatchesView || anyNote)) return true;
    if (noteHit) return true;
    return anyChild;
  };

  const renderVaultOverviewBranch = (node: FolderTreeNode, depth = 0): React.ReactNode => {
    if (!matchesVaultTreeNode(node)) return null;
    const stats = getFolderMcpStats(node);
    const isCollapsed =
      normalizedVaultFilter || vaultViewFilter !== 'all'
        ? false
        : Boolean(collapsedFolderIds[node.folder.id]);
    const colorMeta = FOLDER_COLORS[node.folder.color ?? 'indigo'] ?? FOLDER_COLORS.indigo;
    const folderMatches =
      !normalizedVaultFilter || node.folder.name.toLowerCase().includes(normalizedVaultFilter);
    const visibleNotes = node.notes.filter(
      (n) =>
        noteMatchesVaultFilter(n) &&
        (folderMatches || (n.title || 'Untitled Note').toLowerCase().includes(normalizedVaultFilter)),
    );
    const folderTokens =
      stats.folderPermission !== 'none'
        ? tokens.filter((t) => doesMcpTokenAccessFolder(t, node.folder.id))
        : [];
    const padLeft = ['pl-2.5', 'pl-6', 'pl-10', 'pl-14'][Math.min(depth, 3)];
    const notePadLeft = ['pl-8', 'pl-12', 'pl-16', 'pl-20'][Math.min(depth, 3)];

    return (
      <div key={node.folder.id}>
        <div
          className={`flex items-center justify-between gap-2 pr-3 py-2 bg-slate-50/70 dark:bg-slate-900/40 ${padLeft}`}
        >
          <div className="flex items-center gap-1.5 min-w-0">
            <button
              type="button"
              onClick={() =>
                setCollapsedFolderIds((prev) => ({
                  ...prev,
                  [node.folder.id]: !prev[node.folder.id],
                }))
              }
              aria-label={`Toggle folder ${node.folder.name}`}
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
            <span
              title={`${node.folder.name} (${getVaultIconMeta(node.folder.icon).label})`}
              className="text-xs font-semibold text-slate-800 dark:text-slate-100 truncate"
            >
              {node.folder.name}
            </span>
            {folderTokens.length > 0 && (
              <span className="text-[11px] text-indigo-600 dark:text-indigo-400 truncate">
                · {folderTokens.map((t) => t.label).join(', ')}
              </span>
            )}
          </div>

          <select
            aria-label={`Vault MCP access for folder ${node.folder.name}`}
            value={toAccessDropdownValue(stats.folderPermission, stats.folderAllowDiagrams)}
            onChange={(e) => {
              const next = fromAccessDropdownValue(e.target.value as AccessDropdownValue);
              onSetFolderMcpPermission(node.folder.id, next.permission, next.allowDiagrams);
            }}
            className="px-2 py-0.5 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-[11px] text-slate-700 dark:text-slate-200 shrink-0"
          >
            <option value="none">Off</option>
            <option value="read">Read Only</option>
            <option value="readwrite">Read &amp; Write</option>
            <option value="readwrite_diagrams">R&amp;W + Diagrams</option>
          </select>
        </div>

        {!isCollapsed &&
          visibleNotes.map((n) => {
            const perm = getEffectiveNoteMcpPermission(n);
            const allowDiag = getEffectiveNoteAllowDiagrams(n);
            const noteColorMeta = n.color ? FOLDER_COLORS[n.color] : null;
            const titleText = n.title || 'Untitled Note';
            const noteTokens =
              perm !== 'none' ? tokens.filter((t) => doesMcpTokenAccessNote(t, n)) : [];
            return (
              <div
                key={n.id}
                className={`flex items-center justify-between gap-2 pr-3 py-1.5 text-xs ${notePadLeft}`}
              >
                <div className="flex items-center gap-2 min-w-0">
                  <VaultIcon
                    icon={n.icon}
                    kind="note"
                    className={`w-3.5 h-3.5 shrink-0 ${
                      noteColorMeta ? noteColorMeta.iconClass : 'text-slate-400'
                    }`}
                  />
                  <span className="text-slate-700 dark:text-slate-200 truncate">{titleText}</span>
                  {noteTokens.length > 0 && (
                    <span className="text-[11px] text-indigo-600 dark:text-indigo-400 truncate">
                      · {noteTokens.map((t) => t.label).join(', ')}
                    </span>
                  )}
                </div>

                <select
                  aria-label={`Vault MCP access for note ${titleText}`}
                  value={toAccessDropdownValue(perm, allowDiag)}
                  onChange={(e) => {
                    const next = fromAccessDropdownValue(e.target.value as AccessDropdownValue);
                    onSetNotesMcpPermission([n.id], next.permission, next.allowDiagrams);
                  }}
                  className="px-2 py-0.5 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-[11px] text-slate-700 dark:text-slate-200 shrink-0"
                >
                  <option value="none">Off</option>
                  <option value="read">Read Only</option>
                  <option value="readwrite">Read &amp; Write</option>
                  <option value="readwrite_diagrams">R&amp;W + Diagrams</option>
                </select>
              </div>
            );
          })}

        {!isCollapsed && node.children.map((c) => renderVaultOverviewBranch(c, depth + 1))}
      </div>
    );
  };

  const inspectIsScoped = selectedToken ? isMcpTokenScoped(selectedToken) : true;
  const inspectScopes = selectedToken?.scopes ?? DEFAULT_SCOPES;
  const inspectFolderIds = selectedToken?.allowedFolderIds ?? [];
  const inspectNoteIds = selectedToken?.allowedNoteIds ?? [];
  const inspectRevealed = selectedToken ? Boolean(revealedTokenIds[selectedToken.id]) : false;
  const inspectNameDirty = Boolean(
    selectedToken && inspectNameDraft.trim() !== selectedToken.label,
  );
  const inspectSummaryText = selectedToken
    ? formatMcpTokenLinkSummary(selectedToken, activeFolders, activeNotes)
    : '';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-3 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="MCP Connect & Agent Permissions"
    >
      <div className="w-full max-w-4xl h-[86vh] max-h-[760px] flex flex-col rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden">
        {/* Clean Header */}
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 flex items-center justify-center">
              <KeyRound className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                MCP Connect
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Manage AI connections, view tokens, and choose shared folders &amp; notes
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close MCP modal"
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Master-Detail Body */}
        <div className="flex-1 min-h-0 flex flex-col md:flex-row">
          {/* Left Rail */}
          <aside className="w-full md:w-64 shrink-0 border-b md:border-b-0 md:border-r border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 flex flex-col min-h-0">
            {session && (
              <div className="p-3 border-b border-slate-200/80 dark:border-slate-800 shrink-0">
                <button
                  type="button"
                  onClick={handleOpenCreate}
                  className={`w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                    viewMode === 'create'
                      ? 'bg-indigo-600 text-white shadow-xs'
                      : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100 hover:border-indigo-400 dark:hover:border-indigo-600'
                  }`}
                >
                  <Plus className="w-3.5 h-3.5 shrink-0" />
                  <span>New Connection</span>
                </button>
              </div>
            )}

            <div className="flex-1 min-h-0 overflow-y-auto p-2.5 space-y-1">
              {session && (
                <>
                  <div className="px-2 py-1 text-[11px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                    Connections ({tokens.length})
                  </div>

                  {!loadedTokensOnce ? (
                    <div className="px-2 py-4 text-xs text-slate-400">Loading connections...</div>
                  ) : tokens.length === 0 ? (
                    <div className="px-2 py-3 text-xs text-slate-500 dark:text-slate-400">
                      No MCP connections yet. Create one to share folders with an agent.
                    </div>
                  ) : (
                    tokens.map((t) => {
                      const active = viewMode === 'inspect' && selectedToken?.id === t.id;
                      const linkSummary = formatMcpTokenLinkSummary(
                        t,
                        activeFolders,
                        activeNotes,
                      );
                      const emptyLink =
                        isMcpTokenScoped(t) &&
                        (t.allowedFolderIds?.length ?? 0) === 0 &&
                        (t.allowedNoteIds?.length ?? 0) === 0;
                      return (
                        <button
                          key={t.id}
                          type="button"
                          onClick={() => {
                            setSelectedTokenId(t.id);
                            setViewMode('inspect');
                            setTestResult(null);
                          }}
                          className={`w-full text-left px-3 py-2 rounded-lg transition-colors border ${
                            active
                              ? 'bg-white dark:bg-slate-900 border-indigo-500/70 shadow-xs'
                              : 'border-transparent hover:bg-white/70 dark:hover:bg-slate-900/60'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span
                              className={`text-xs truncate ${
                                active
                                  ? 'font-semibold text-slate-900 dark:text-white'
                                  : 'font-medium text-slate-700 dark:text-slate-200'
                              }`}
                            >
                              {t.label}
                            </span>
                            <span className="text-[10px] font-mono text-slate-400 shrink-0">
                              {t.prefix}…
                            </span>
                          </div>
                          <div
                            className={`mt-0.5 text-[11px] truncate ${
                              emptyLink
                                ? 'text-amber-600 dark:text-amber-400'
                                : 'text-slate-500 dark:text-slate-400'
                            }`}
                          >
                            {emptyLink ? 'No folders selected' : linkSummary} ·{' '}
                            {formatScopeTag(t.scopes)}
                          </div>
                        </button>
                      );
                    })
                  )}
                </>
              )}
            </div>

            <div className="p-2.5 border-t border-slate-200/80 dark:border-slate-800 shrink-0">
              <button
                type="button"
                onClick={() => setViewMode('vault')}
                className={`w-full flex items-center justify-between gap-2 px-3 py-2 rounded-lg text-xs transition-colors border ${
                  viewMode === 'vault'
                    ? 'bg-white dark:bg-slate-900 border-indigo-500/70 font-semibold text-slate-900 dark:text-white shadow-xs'
                    : 'border-transparent text-slate-600 dark:text-slate-300 hover:bg-white/70 dark:hover:bg-slate-900/60'
                }`}
              >
                <span className="inline-flex items-center gap-2 min-w-0">
                  <Layers className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                  <span className="truncate">Vault Access Overview</span>
                </span>
                <span className="text-[11px] text-slate-400 tabular-nums shrink-0">
                  {sharedCount} shared
                </span>
              </button>
            </div>
          </aside>

          {/* Right Detail Pane */}
          <div className="flex-1 min-w-0 overflow-y-auto p-5">
            {!session && (
              <div className="mb-4 rounded-xl border border-amber-200 dark:border-amber-900/60 bg-amber-50/70 dark:bg-amber-950/30 p-3.5 text-xs text-amber-800 dark:text-amber-200">
                <strong>Offline-Only Local Mode:</strong> Sign in with a Cloud Account to generate
                live MCP connection tokens and bridge folders to external AI clients.
              </div>
            )}

            {/* VIEW 1: Inspect Selected Connection */}
            {session && viewMode === 'inspect' && selectedToken && (
              <div className="space-y-5">
                {/* Connection Name + Revoke */}
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2 flex-1 min-w-[200px]">
                    <input
                      type="text"
                      aria-label="MCP connection name"
                      value={inspectNameDraft}
                      onChange={(e) => setInspectNameDraft(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && inspectNameDirty) {
                          e.preventDefault();
                          void handleSaveName();
                        }
                      }}
                      className="flex-1 px-3 py-1.5 text-sm font-semibold rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500/40"
                    />
                    {inspectNameDirty && (
                      <button
                        type="button"
                        onClick={handleSaveName}
                        disabled={savingName}
                        className="px-3 py-1.5 rounded-lg bg-indigo-600 text-white text-xs font-medium hover:bg-indigo-700 disabled:opacity-50 whitespace-nowrap"
                      >
                        {savingName ? 'Saving...' : 'Save Name'}
                      </button>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => void handleRevokeToken(selectedToken.id)}
                    aria-label={`Revoke MCP token ${selectedToken.label}`}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-rose-600 dark:hover:text-rose-400 hover:border-rose-300 dark:hover:border-rose-800 whitespace-nowrap"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Revoke</span>
                  </button>
                </div>

                {inspectError && (
                  <div className="px-3 py-2 rounded-lg border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/40 text-xs text-rose-700 dark:text-rose-300">
                    {inspectError}
                  </div>
                )}

                {/* Token & Client Setup Card */}
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/40 p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                      Connection Token
                    </span>
                    <div className="flex items-center gap-1.5">
                      {selectedToken.token ? (
                        <>
                          <button
                            type="button"
                            onClick={() =>
                              setRevealedTokenIds((prev) => ({
                                ...prev,
                                [selectedToken.id]: !prev[selectedToken.id],
                              }))
                            }
                            aria-label={
                              inspectRevealed
                                ? `Hide token ${selectedToken.label}`
                                : `Show token ${selectedToken.label}`
                            }
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
                          >
                            {inspectRevealed ? (
                              <EyeOff className="w-3.5 h-3.5" />
                            ) : (
                              <Eye className="w-3.5 h-3.5" />
                            )}
                            <span>{inspectRevealed ? 'Hide' : 'Show'}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => copyText(selectedToken.token!, `tok-${selectedToken.id}`)}
                            aria-label={`Copy token ${selectedToken.label}`}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-xs font-medium hover:opacity-90 whitespace-nowrap"
                          >
                            {copied === `tok-${selectedToken.id}` ? (
                              <Check className="w-3.5 h-3.5" />
                            ) : (
                              <Copy className="w-3.5 h-3.5" />
                            )}
                            <span>{copied === `tok-${selectedToken.id}` ? 'Copied' : 'Copy Token'}</span>
                          </button>
                        </>
                      ) : (
                        <span className="text-xs text-slate-400">
                          Legacy key — create a new connection to view or copy
                        </span>
                      )}
                    </div>
                  </div>

                  {selectedToken.token ? (
                    <code className="block w-full px-3 py-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs font-mono text-slate-800 dark:text-slate-100 overflow-x-auto select-all">
                      {inspectRevealed ? selectedToken.token : maskTokenSecret(selectedToken.token)}
                    </code>
                  ) : (
                    <code className="block w-full px-3 py-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs font-mono text-slate-500">
                      {selectedToken.prefix}••••••••
                    </code>
                  )}

                  {/* Collapsible Client Config & Endpoint Test */}
                  <div className="pt-1 border-t border-slate-200/70 dark:border-slate-800/80">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => setShowClientConfig((prev) => !prev)}
                        aria-expanded={showClientConfig}
                        className="inline-flex items-center gap-1.5 text-xs font-medium text-indigo-600 dark:text-indigo-400 hover:underline"
                      >
                        <Terminal className="w-3.5 h-3.5" />
                        <span>
                          {showClientConfig
                            ? 'Hide Client Config'
                            : 'Client Config & Setup (OpenCode, Claude, Antigravity...)'}
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={handleTestConnection}
                        disabled={testing || !selectedToken.token}
                        className="px-2.5 py-1 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap"
                      >
                        {testing ? 'Testing...' : 'Test Connection'}
                      </button>
                    </div>

                    {testResult && (
                      <div className="mt-2.5 px-3 py-2 rounded-lg border border-indigo-200 dark:border-indigo-900 bg-indigo-50/70 dark:bg-indigo-950/40 text-xs text-indigo-800 dark:text-indigo-200">
                        {testResult}
                      </div>
                    )}

                    {showClientConfig && (
                      <div className="mt-3 space-y-2.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div
                            role="tablist"
                            aria-label="MCP client presets"
                            className="flex flex-wrap gap-1 p-1 rounded-lg bg-slate-200/60 dark:bg-slate-800/80"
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
                                  className={`px-2 py-1 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap ${
                                    active
                                      ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-white shadow-xs'
                                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                                  }`}
                                >
                                  {preset.name}
                                </button>
                              );
                            })}
                          </div>

                          <button
                            type="button"
                            onClick={() => copyText(generatedConfig, 'config')}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
                          >
                            {copied === 'config' ? (
                              <Check className="w-3.5 h-3.5" />
                            ) : (
                              <Copy className="w-3.5 h-3.5" />
                            )}
                            {copied === 'config' ? 'Copied' : 'Copy Config'}
                          </button>
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                          <span>{activePreset.note}</span>
                          <code className="px-1.5 py-0.5 rounded bg-slate-200/70 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-mono">
                            {activePreset.configPath}
                          </code>
                        </div>

                        <pre className="p-3 rounded-lg bg-slate-950 text-slate-100 text-[11px] font-mono overflow-x-auto border border-slate-800">
                          <code>{generatedConfig}</code>
                        </pre>

                        {selectedClient === 'claude-desktop' && (
                          <div className="p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-1.5 text-xs">
                            <div className="font-medium text-slate-700 dark:text-slate-200">
                              Option B — Claude Desktop Connector URL:
                            </div>
                            <div className="flex items-center gap-2">
                              <code className="flex-1 px-2 py-1 rounded bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 font-mono text-[11px] text-slate-700 dark:text-slate-200 overflow-x-auto">
                                {`${origin}/api/mcp?token=${activeTokenDisplay}`}
                              </code>
                              <button
                                type="button"
                                onClick={() =>
                                  copyText(
                                    `${origin}/api/mcp?token=${activeTokenDisplay}`,
                                    'desktop-url',
                                  )
                                }
                                className="px-2 py-1 rounded border border-slate-200 dark:border-slate-700 text-xs font-medium whitespace-nowrap"
                              >
                                {copied === 'desktop-url' ? 'Copied' : 'Copy URL'}
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                </div>

                {/* Agent Capabilities */}
                <div className="space-y-2">
                  <div className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                    Capabilities
                  </div>
                  <div className="flex flex-wrap items-center gap-4 rounded-xl border border-slate-200 dark:border-slate-800 px-4 py-2.5 text-xs text-slate-700 dark:text-slate-200">
                    <label className="inline-flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={inspectScopes.read}
                        disabled={savingScopeOrLinks}
                        onChange={() => void handleToggleInspectScope('read')}
                        className="h-3.5 w-3.5 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                      />
                      <span>Read &amp; Search</span>
                    </label>
                    <label className="inline-flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={inspectScopes.write}
                        disabled={savingScopeOrLinks}
                        onChange={() => void handleToggleInspectScope('write')}
                        className="h-3.5 w-3.5 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                      />
                      <span>Write &amp; Tag Notes</span>
                    </label>
                    <label className="inline-flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={inspectScopes.write && inspectScopes.diagrams}
                        disabled={savingScopeOrLinks}
                        onChange={() => void handleToggleInspectScope('diagrams')}
                        className="h-3.5 w-3.5 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                      />
                      <span>Add / Edit Diagrams</span>
                    </label>
                  </div>
                </div>

                {/* Folders & Notes Linked to This Connection */}
                <div className="space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                        Shared Folders &amp; Notes
                      </div>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        {inspectSummaryText}. Check folders or notes to grant this connection access.
                      </p>
                    </div>

                    <div
                      role="group"
                      aria-label="Connection folder scope mode"
                      className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 p-0.5 shrink-0"
                    >
                      <button
                        type="button"
                        onClick={() => void handleSwitchInspectScopeMode('custom')}
                        className={`px-2.5 py-1 text-[11px] rounded-md transition-colors whitespace-nowrap ${
                          inspectIsScoped
                            ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white font-semibold shadow-xs'
                            : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                        }`}
                      >
                        Selected items
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleSwitchInspectScopeMode('all')}
                        className={`px-2.5 py-1 text-[11px] rounded-md transition-colors whitespace-nowrap ${
                          !inspectIsScoped
                            ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white font-semibold shadow-xs'
                            : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                        }`}
                      >
                        All shared items
                      </button>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <div className="relative flex-1 min-w-[180px]">
                      <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
                      <input
                        type="search"
                        aria-label="Filter folders or notes for this connection"
                        value={inspectFilterQuery}
                        onChange={(e) => setInspectFilterQuery(e.target.value)}
                        placeholder="Filter folders or notes..."
                        className="w-full pl-8 pr-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500/40"
                      />
                    </div>

                    <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 p-0.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => setInspectShowMode('all')}
                        className={`px-2.5 py-1 text-[11px] rounded-md whitespace-nowrap ${
                          inspectShowMode === 'all'
                            ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white font-semibold shadow-xs'
                            : 'text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        All
                      </button>
                      <button
                        type="button"
                        onClick={() => setInspectShowMode('checked')}
                        className={`px-2.5 py-1 text-[11px] rounded-md whitespace-nowrap ${
                          inspectShowMode === 'checked'
                            ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white font-semibold shadow-xs'
                            : 'text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        Shared here only
                      </button>
                    </div>
                  </div>

                  {renderConnectionAccessTree({
                    mode: 'inspect',
                    scoped: inspectIsScoped,
                    selectedFolderIds: inspectFolderIds,
                    selectedNoteIds: inspectNoteIds,
                    query: inspectFilterQuery,
                    showCheckedOnly: inspectShowMode === 'checked',
                    onToggleFolders: (ids) => void handleToggleInspectFolders(ids),
                    onToggleNote: (id) => void handleToggleInspectNote(id),
                    disabled: savingScopeOrLinks,
                  })}
                </div>
              </div>
            )}

            {/* VIEW 2: Create New Connection */}
            {session && viewMode === 'create' && (
              <form onSubmit={handleCreateConnection} className="space-y-5">
                <div>
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                    New MCP Connection
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Name this agent connection, pick its capabilities, and check the folders or
                    notes it can access.
                  </p>
                </div>

                {createError && (
                  <div className="px-3 py-2 rounded-lg border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/40 text-xs text-rose-700 dark:text-rose-300">
                    {createError}
                  </div>
                )}

                <div className="space-y-1.5">
                  <label
                    htmlFor="new-mcp-label"
                    className="block text-xs font-semibold text-slate-700 dark:text-slate-200"
                  >
                    Connection Name
                  </label>
                  <input
                    id="new-mcp-label"
                    type="text"
                    value={newLabel}
                    onChange={(e) => setNewLabel(e.target.value)}
                    placeholder={`e.g. MCP ${tokens.length + 1} (OpenCode / Project A)`}
                    className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500/40"
                  />
                </div>

                <div className="space-y-2">
                  <div className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                    Capabilities
                  </div>
                  <div className="flex flex-wrap items-center gap-4 rounded-xl border border-slate-200 dark:border-slate-800 px-4 py-2.5 text-xs text-slate-700 dark:text-slate-200">
                    <label className="inline-flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={newScopes.read}
                        onChange={(e) =>
                          setNewScopes((prev) => nextScopeState(prev, 'read', e.target.checked))
                        }
                        className="h-3.5 w-3.5 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                      />
                      <span>Read &amp; Search</span>
                    </label>
                    <label className="inline-flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={newScopes.write}
                        onChange={(e) =>
                          setNewScopes((prev) => nextScopeState(prev, 'write', e.target.checked))
                        }
                        className="h-3.5 w-3.5 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                      />
                      <span>Write &amp; Tag Notes</span>
                    </label>
                    <label className="inline-flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={newScopes.write && newScopes.diagrams}
                        onChange={(e) =>
                          setNewScopes((prev) =>
                            nextScopeState(prev, 'diagrams', e.target.checked),
                          )
                        }
                        className="h-3.5 w-3.5 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                      />
                      <span>Add / Edit Diagrams</span>
                    </label>
                  </div>
                </div>

                {/* Folder & Note Checkboxes SHOWN by default */}
                <div className="space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                      Select Folders &amp; Notes
                    </span>

                    <div
                      role="group"
                      aria-label="New connection folder scope"
                      className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 p-0.5 shrink-0"
                    >
                      <button
                        type="button"
                        onClick={() => setNewLinkMode('custom')}
                        className={`px-2.5 py-1 text-[11px] rounded-md whitespace-nowrap ${
                          newLinkMode === 'custom'
                            ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white font-semibold shadow-xs'
                            : 'text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        Selected folders &amp; notes
                      </button>
                      <button
                        type="button"
                        onClick={() => setNewLinkMode('all')}
                        className={`px-2.5 py-1 text-[11px] rounded-md whitespace-nowrap ${
                          newLinkMode === 'all'
                            ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white font-semibold shadow-xs'
                            : 'text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        All shared items
                      </button>
                    </div>
                  </div>

                  {newLinkMode === 'custom' ? (
                    <div className="space-y-2">
                      <div className="relative">
                        <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
                        <input
                          type="search"
                          aria-label="Filter folders or notes for new connection"
                          value={newFilterQuery}
                          onChange={(e) => setNewFilterQuery(e.target.value)}
                          placeholder="Filter folders or notes..."
                          className="w-full pl-8 pr-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500/40"
                        />
                      </div>

                      {renderConnectionAccessTree({
                        mode: 'create',
                        scoped: true,
                        selectedFolderIds: newAllowedFolderIds,
                        selectedNoteIds: newAllowedNoteIds,
                        query: newFilterQuery,
                        onToggleFolders: (ids) =>
                          setNewAllowedFolderIds((prev) => toggleIdsInList(prev, ids).next),
                        onToggleNote: (id) =>
                          setNewAllowedNoteIds((prev) => toggleIdsInList(prev, [id]).next),
                      })}
                    </div>
                  ) : (
                    <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 px-3.5 py-3 text-xs text-slate-600 dark:text-slate-300">
                      This connection will be able to access any folder or note enabled in{' '}
                      <strong>Vault Access Overview</strong> ({sharedCount} currently shared).
                    </div>
                  )}
                </div>

                <div className="flex items-center justify-end gap-2 pt-2">
                  {tokens.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setViewMode('inspect')}
                      className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                    >
                      Cancel
                    </button>
                  )}
                  <button
                    type="submit"
                    disabled={creatingToken}
                    className="px-4 py-2 rounded-lg bg-indigo-600 text-white text-xs font-medium hover:bg-indigo-700 disabled:opacity-50 whitespace-nowrap"
                  >
                    {creatingToken ? 'Creating...' : 'Create Connection'}
                  </button>
                </div>
              </form>
            )}

            {/* VIEW 3: Vault Access Overview */}
            {viewMode === 'vault' && (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                      Vault Access Overview
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {sharedCount} shared · {offCount} encrypted/off
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => applyAllVaultPermission('read')}
                      className="px-2.5 py-1 rounded-md border border-slate-200 dark:border-slate-700 text-[11px] font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
                    >
                      All Read-Only
                    </button>
                    <button
                      type="button"
                      onClick={() => applyAllVaultPermission('readwrite')}
                      className="px-2.5 py-1 rounded-md border border-slate-200 dark:border-slate-700 text-[11px] font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
                    >
                      All Read &amp; Write
                    </button>
                    <button
                      type="button"
                      onClick={() => applyAllVaultPermission('none')}
                      className="px-2.5 py-1 rounded-md border border-slate-200 dark:border-slate-700 text-[11px] font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
                    >
                      Clear All
                    </button>
                    {session && (
                      <button
                        type="button"
                        onClick={handleSyncBridge}
                        disabled={syncingBridge}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-slate-200 dark:border-slate-700 text-[11px] font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
                      >
                        <RefreshCw
                          className={`w-3 h-3 ${syncingBridge ? 'animate-spin' : ''}`}
                        />
                        <span>Sync Bridge</span>
                      </button>
                    )}
                  </div>
                </div>

                {testResult && (
                  <div className="px-3 py-2 rounded-lg border border-indigo-200 dark:border-indigo-900 bg-indigo-50/70 dark:bg-indigo-950/40 text-xs text-indigo-800 dark:text-indigo-200">
                    {testResult}
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-2">
                  <div className="relative flex-1 min-w-[180px]">
                    <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
                    <input
                      type="search"
                      aria-label="Filter vault MCP permissions"
                      value={vaultFilterQuery}
                      onChange={(e) => setVaultFilterQuery(e.target.value)}
                      placeholder="Filter folders or notes..."
                      className="w-full pl-8 pr-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500/40"
                    />
                  </div>

                  <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 p-0.5 shrink-0">
                    {(['all', 'shared', 'off'] as const).map((mode) => (
                      <button
                        key={mode}
                        type="button"
                        onClick={() => setVaultViewFilter(mode)}
                        className={`px-2.5 py-1 text-[11px] rounded-md capitalize whitespace-nowrap ${
                          vaultViewFilter === mode
                            ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white font-semibold shadow-xs'
                            : 'text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        {mode}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="max-h-[430px] overflow-y-auto divide-y divide-slate-200 dark:divide-slate-800 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950">
                  {folderTree.roots.map((rootNode) => renderVaultOverviewBranch(rootNode, 0))}

                  {folderTree.rootNotes.filter(noteMatchesVaultFilter).length > 0 && (
                    <div>
                      <div className="flex items-center justify-between gap-2 px-3 py-2 bg-slate-50/70 dark:bg-slate-900/40">
                        <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                          Root (Unfiled)
                        </span>
                      </div>
                      {folderTree.rootNotes
                        .filter(
                          (n) =>
                            noteMatchesVaultFilter(n) &&
                            filterMatchesText(n.title || 'Untitled Note', vaultFilterQuery),
                        )
                        .map((n) => {
                          const perm = getEffectiveNoteMcpPermission(n);
                          const allowDiag = getEffectiveNoteAllowDiagrams(n);
                          const titleText = n.title || 'Untitled Note';
                          const noteColorMeta = n.color ? FOLDER_COLORS[n.color] : null;
                          const noteTokens =
                            perm !== 'none'
                              ? tokens.filter((t) => doesMcpTokenAccessNote(t, n))
                              : [];
                          return (
                            <div
                              key={n.id}
                              className="flex items-center justify-between gap-2 pl-8 pr-3 py-1.5 text-xs"
                            >
                              <div className="flex items-center gap-2 min-w-0">
                                <VaultIcon
                                  icon={n.icon}
                                  kind="note"
                                  className={`w-3.5 h-3.5 shrink-0 ${
                                    noteColorMeta ? noteColorMeta.iconClass : 'text-slate-400'
                                  }`}
                                />
                                <span className="text-slate-700 dark:text-slate-200 truncate">
                                  {titleText}
                                </span>
                                {noteTokens.length > 0 && (
                                  <span className="text-[11px] text-indigo-600 dark:text-indigo-400 truncate">
                                    · {noteTokens.map((t) => t.label).join(', ')}
                                  </span>
                                )}
                              </div>
                              <select
                                aria-label={`Vault MCP access for note ${titleText}`}
                                value={toAccessDropdownValue(perm, allowDiag)}
                                onChange={(e) => {
                                  const next = fromAccessDropdownValue(
                                    e.target.value as AccessDropdownValue,
                                  );
                                  onSetNotesMcpPermission([n.id], next.permission, next.allowDiagrams);
                                }}
                                className="px-2 py-0.5 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-[11px] text-slate-700 dark:text-slate-200 shrink-0"
                              >
                                <option value="none">Off</option>
                                <option value="read">Read Only</option>
                                <option value="readwrite">Read &amp; Write</option>
                                <option value="readwrite_diagrams">R&amp;W + Diagrams</option>
                              </select>
                            </div>
                          );
                        })}
                    </div>
                  )}

                  {activeFolders.length === 0 && activeNotes.length === 0 && (
                    <div className="px-4 py-6 text-xs text-center text-slate-400">
                      No notes or folders yet.
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
