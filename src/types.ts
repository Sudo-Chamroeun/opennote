export type ShapeKind =
  | 'square'
  | 'rounded'
  | 'circle'
  | 'hexagon'
  | 'puzzle'
  | 'diamond'
  | 'triangle'
  | 'cylinder'
  | 'label';

export type ShapeColor =
  | 'slate'
  | 'indigo'
  | 'emerald'
  | 'amber'
  | 'rose'
  | 'violet';

export interface DiagramNode {
  id: string;
  kind: ShapeKind;
  icon?: VaultIconId;
  x: number;
  y: number;
  width: number;
  height: number;
  label: string;
  color: ShapeColor;
  fontSize?: number;
}

export type EdgeRouteStyle = 'straight' | 'orthogonal' | 'curved';
export type EdgeAnchorSide = 'auto' | 'top' | 'right' | 'bottom' | 'left';

export interface DiagramPoint {
  x: number;
  y: number;
}

export interface DiagramEdge {
  id: string;
  fromId?: string;
  toId?: string;
  fromPoint?: DiagramPoint;
  toPoint?: DiagramPoint;
  fromAnchor?: EdgeAnchorSide;
  toAnchor?: EdgeAnchorSide;
  fromOffset?: number;
  toOffset?: number;
  routeStyle?: EdgeRouteStyle;
  waypoints?: DiagramPoint[];
  label?: string;
  style: 'solid' | 'dashed';
  arrowEnd: boolean;
  arrowStart?: boolean;
  color?: ShapeColor;
}

export interface ConceptDiagram {
  id: string;
  title: string;
  nodes: DiagramNode[];
  edges: DiagramEdge[];
}

export type VaultIconId =
  | 'default'
  | 'gaia'
  | 'signal'
  | 'flame'
  | 'forge'
  | 'archive'
  | 'wave'
  | 'peak'
  | 'flora'
  | 'paw'
  | 'eleuthia'
  | 'hades'
  | 'zero_dawn'
  | 'dna'
  | 'orbit'
  | 'cyberhex'
  | 'benzene'
  | 'crystal'
  | 'isotope'
  | 'beaker'
  | 'hydrogen'
  | 'uranium'
  | 'oxygen'
  | 'carbon'
  | 'gold'
  | 'puzzle'
  | 'puzzle_duo'
  | 'tangram'
  | 'smile'
  | 'wink'
  | 'cool'
  | 'person'
  | 'brain';

export type McpAccessLevel = 'none' | 'read' | 'readwrite';

export interface McpTokenScopes {
  read: boolean;
  write: boolean;
  diagrams: boolean;
}

export interface NoteItem {
  id: string;
  title: string;
  content: string;
  folderId: string | null;
  color?: FolderColor;
  icon?: VaultIconId;
  tags: string[];
  createdAt: number;
  updatedAt: number;
  version: number;
  deleted?: boolean;
  archived?: boolean;
  archivedAt?: number;
  exposeToMcp?: boolean;
  mcpPermission?: McpAccessLevel;
  allowMcpDiagrams?: boolean;
}

export type FolderColor =
  | 'slate'
  | 'indigo'
  | 'emerald'
  | 'amber'
  | 'rose'
  | 'violet'
  | 'sky'
  | 'teal';

export interface FolderItem {
  id: string;
  name: string;
  parentId: string | null;
  color?: FolderColor;
  icon?: VaultIconId;
  createdAt: number;
  updatedAt: number;
  version: number;
  deleted?: boolean;
  archived?: boolean;
  archivedAt?: number;
  mcpPermission?: McpAccessLevel;
  allowMcpDiagrams?: boolean;
}

export type EditorFontFamily =
  | 'sans'
  | 'serif'
  | 'mono'
  | 'arial'
  | 'khmer_battambang'
  | 'khmer_siemreap'
  | 'khmer_muollight';
export type EditorViewMode = 'edit' | 'split' | 'preview';
export type ThemeMode = 'light' | 'dark';

export interface EditorSettings {
  fontFamily: EditorFontFamily;
  fontSize: number;
  theme: ThemeMode;
  viewMode: EditorViewMode;
}

export interface EncryptedEnvelope {
  id: string;
  iv: string;
  ciphertext: string;
  updatedAt: number;
  version: number;
  deleted?: boolean;
}

export interface AuthSession {
  token: string;
  user: {
    id: string;
    email: string;
    name: string;
    vaultSalt: string;
    authProvider?: string;
    hasPassword?: boolean;
  };
}

export interface McpTokenInfo {
  id: string;
  label: string;
  prefix: string;
  token?: string;
  scopes: McpTokenScopes;
  allowedFolderIds: string[] | null;
  allowedNoteIds: string[] | null;
  createdAt: number;
  lastUsedAt?: number;
}

export type SharePermission = 'read' | 'readwrite';

export interface ShareLinkInfo {
  id: string;
  token: string;
  targetType: 'note' | 'folder';
  targetId: string;
  title: string;
  permission: SharePermission;
  createdAt: number;
  updatedAt: number;
}

export interface PublicSharePayload {
  id: string;
  token: string;
  targetType: 'note' | 'folder';
  targetId: string;
  title: string;
  permission: SharePermission;
  folders: FolderItem[];
  notes: NoteItem[];
  updatedAt: number;
}
