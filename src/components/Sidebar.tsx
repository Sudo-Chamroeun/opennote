import React, { useMemo, useState } from 'react';
import {
  Archive,
  ArchiveRestore,
  ChevronDown,
  ChevronRight,
  Download,
  FilePlus2,
  FolderInput,
  FolderPlus,
  Hash,
  MoreHorizontal,
  Palette,
  Pencil,
  Printer,
  Search,
  Share2,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type { FolderColor, FolderItem, NoteItem, VaultIconId } from '../types';
import { VAULT_ICON_CATALOG } from '../utils/icons';
import {
  FOLDER_COLORS,
  buildArchivedTree,
  buildFolderTree,
  collectVaultTags,
  filterNotes,
  getArchivedNotes,
  getFolderPathOptions,
  type FolderTreeNode,
} from '../utils/vault';
import { IconColorPicker } from './IconColorPicker';
import { VaultIcon } from './VaultIcons';

interface SidebarProps {
  isOpen: boolean;
  onCloseMobile: () => void;
  folders: FolderItem[];
  notes: NoteItem[];
  activeNoteId: string | null;
  searchQuery: string;
  activeTag: string | null;
  onSearchChange: (q: string) => void;
  onSelectTag: (tag: string | null) => void;
  onSelectNote: (noteId: string) => void;
  onCreateNote: (folderId: string | null) => void;
  onCreateFolder: (
    name: string,
    parentId: string | null,
    color?: FolderColor,
    icon?: VaultIconId,
  ) => void;
  onRenameFolder: (folderId: string, name: string) => void;
  onChangeFolderColor: (folderId: string, color: FolderColor) => void;
  onChangeFolderIcon: (folderId: string, icon: VaultIconId) => void;
  onArchiveFolder: (folderId: string) => void;
  onUnarchiveFolder: (folderId: string) => void;
  onDeleteFolder: (folderId: string) => void;
  onPrintFolder: (folderId: string) => void;
  onShareFolder: (folderId: string) => void;
  onShareNote: (noteId: string) => void;
  onExportFolder: (folderId: string) => void;
  onExportNote: (noteId: string) => void;
  onOpenImportExport: (mode: 'import' | 'export') => void;
  onChangeNoteColor: (noteId: string, color: FolderColor | undefined) => void;
  onChangeNoteIcon: (noteId: string, icon: VaultIconId) => void;
  onArchiveNote: (noteId: string) => void;
  onUnarchiveNote: (noteId: string) => void;
  onDeleteNote: (noteId: string) => void;
  onMoveNote: (noteId: string, targetFolderId: string | null) => void;
  onMoveFolder: (folderId: string, targetParentId: string | null) => void;
}

const FOLDER_COLOR_KEYS = Object.keys(FOLDER_COLORS) as FolderColor[];

export const Sidebar: React.FC<SidebarProps> = ({
  isOpen,
  onCloseMobile,
  folders,
  notes,
  activeNoteId,
  searchQuery,
  activeTag,
  onSearchChange,
  onSelectTag,
  onSelectNote,
  onCreateNote,
  onCreateFolder,
  onRenameFolder,
  onChangeFolderColor,
  onChangeFolderIcon,
  onArchiveFolder,
  onUnarchiveFolder,
  onDeleteFolder,
  onPrintFolder,
  onShareFolder,
  onShareNote,
  onExportFolder,
  onExportNote,
  onOpenImportExport,
  onChangeNoteColor,
  onChangeNoteIcon,
  onArchiveNote,
  onUnarchiveNote,
  onDeleteNote,
  onMoveNote,
  onMoveFolder,
}) => {
  const [expandedFolders, setExpandedFolders] = useState<Record<string, boolean>>({
    fld_introduction: true,
    fld_architecture: true,
    fld_backend: true,
    fld_projects: true,
  });
  const [archiveExpanded, setArchiveExpanded] = useState(false);
  const [creatingFolderParent, setCreatingFolderParent] = useState<string | null | undefined>(
    undefined,
  );
  const [selectedParentDraft, setSelectedParentDraft] = useState<string>('');
  const [newFolderName, setNewFolderName] = useState('');
  const [newFolderColor, setNewFolderColor] = useState<FolderColor>('indigo');
  const [newFolderIcon, setNewFolderIcon] = useState<VaultIconId>('default');
  const [renamingFolderId, setRenamingFolderId] = useState<string | null>(null);
  const [renameText, setRenameText] = useState('');
  const [colorPickerFolderId, setColorPickerFolderId] = useState<string | null>(null);
  const [colorPickerNoteId, setColorPickerNoteId] = useState<string | null>(null);
  const [menuFolderId, setMenuFolderId] = useState<string | null>(null);
  const [dragOverTarget, setDragOverTarget] = useState<string | null>(null);

  const tree = useMemo(() => buildFolderTree(folders, notes), [folders, notes]);
  const archivedTree = useMemo(() => buildArchivedTree(folders, notes), [folders, notes]);
  const archivedNotes = useMemo(() => getArchivedNotes(notes), [notes]);
  const folderPathOptions = useMemo(() => getFolderPathOptions(folders), [folders]);
  const folderNameMap = useMemo(
    () => new Map(folders.filter((f) => !f.deleted).map((f) => [f.id, f.name])),
    [folders],
  );
  const allTags = useMemo(() => collectVaultTags(notes), [notes]);
  const isFiltering = Boolean(searchQuery.trim() || activeTag);
  const filteredNotes = useMemo(
    () => (isFiltering ? filterNotes(notes, searchQuery, activeTag) : []),
    [isFiltering, notes, searchQuery, activeTag],
  );
  const archivedFilteredNotes = useMemo(
    () =>
      searchQuery.trim()
        ? filterNotes(archivedNotes, searchQuery, activeTag, { includeArchived: true })
        : [],
    [archivedNotes, searchQuery, activeTag],
  );
  const archiveCount = archivedTree.roots.length + archivedTree.rootNotes.length;

  const toggleFolder = (folderId: string) => {
    setExpandedFolders((prev) => ({ ...prev, [folderId]: !(prev[folderId] ?? true) }));
  };

  const openFolderCreator = (parentId: string | null, inline = false) => {
    setMenuFolderId(null);
    setColorPickerFolderId(null);
    setCreatingFolderParent(parentId);
    setSelectedParentDraft(parentId ?? '');
    setNewFolderName('');
    if (inline && parentId) {
      setExpandedFolders((prev) => ({ ...prev, [parentId]: true }));
    }
  };

  const handleCreateFolderSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newFolderName.trim();
    if (!trimmed) return;
    const effectiveParentId =
      creatingFolderParent !== null && creatingFolderParent !== undefined
        ? creatingFolderParent
        : selectedParentDraft || null;
    onCreateFolder(trimmed, effectiveParentId, newFolderColor, newFolderIcon);
    if (effectiveParentId) {
      setExpandedFolders((prev) => ({ ...prev, [effectiveParentId]: true }));
    }
    setNewFolderName('');
    setNewFolderColor('indigo');
    setNewFolderIcon('default');
    setSelectedParentDraft('');
    setCreatingFolderParent(undefined);
  };

  const handleDragStartNote = (e: React.DragEvent, noteId: string) => {
    e.dataTransfer.setData('application/x-folio-type', 'note');
    e.dataTransfer.setData('application/x-folio-id', noteId);
    e.dataTransfer.effectAllowed = 'move';
  };

  const handleDragStartFolder = (e: React.DragEvent, folderId: string) => {
    e.stopPropagation();
    e.dataTransfer.setData('application/x-folio-type', 'folder');
    e.dataTransfer.setData('application/x-folio-id', folderId);
    e.dataTransfer.effectAllowed = 'move';
  };

  const handleDropOnFolder = (e: React.DragEvent, targetFolderId: string | null) => {
    e.preventDefault();
    e.stopPropagation();
    setDragOverTarget(null);
    const kind = e.dataTransfer.getData('application/x-folio-type');
    const id = e.dataTransfer.getData('application/x-folio-id');
    if (!kind || !id) return;
    if (kind === 'note') {
      onMoveNote(id, targetFolderId);
    } else if (kind === 'folder') {
      onMoveFolder(id, targetFolderId);
    }
    if (targetFolderId) {
      setExpandedFolders((prev) => ({ ...prev, [targetFolderId]: true }));
    }
  };

  const renderFolderCreateForm = (isInlineSubfolder: boolean, parentName?: string, depth = 0) => (
    <form
      onSubmit={handleCreateFolderSubmit}
      style={isInlineSubfolder ? { marginLeft: `${Math.min(depth, 5) * 14 + 14}px` } : undefined}
      className={`space-y-2 rounded-lg border border-indigo-200 dark:border-indigo-900/70 bg-white dark:bg-slate-950 p-2 ${
        isInlineSubfolder ? 'my-1 mr-1' : 'mt-1'
      }`}
    >
      {isInlineSubfolder && parentName ? (
        <div className="text-[11px] font-medium text-indigo-600 dark:text-indigo-400 truncate">
          New subfolder in {parentName}
        </div>
      ) : (
        folderPathOptions.length > 0 && (
          <div className="flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
            <span className="shrink-0">Inside:</span>
            <select
              aria-label="Parent folder"
              value={selectedParentDraft}
              onChange={(e) => setSelectedParentDraft(e.target.value)}
              className="flex-1 min-w-0 px-1.5 py-0.5 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-700 dark:text-slate-200"
            >
              <option value="">Root (Top-level)</option>
              {folderPathOptions.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>
        )
      )}

      <div className="flex items-center gap-1.5">
        <input
          type="text"
          autoFocus
          aria-label="New folder name"
          placeholder={isInlineSubfolder ? 'Subfolder name (e.g. A.1)...' : 'Folder name...'}
          value={newFolderName}
          onChange={(e) => setNewFolderName(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              e.preventDefault();
              setCreatingFolderParent(undefined);
            }
          }}
          className="flex-1 min-w-0 px-2 py-1 text-xs rounded border border-indigo-400 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
        />
        <button
          type="submit"
          className="px-2 py-1 text-xs font-medium rounded bg-indigo-600 text-white hover:bg-indigo-700 shrink-0"
        >
          Add
        </button>
        <button
          type="button"
          onClick={() => setCreatingFolderParent(undefined)}
          className="px-1.5 py-1 text-xs text-slate-500 hover:text-slate-700 dark:hover:text-slate-200 shrink-0"
        >
          Cancel
        </button>
      </div>

      <div className="flex items-center gap-1.5" role="group" aria-label="New folder color">
        {FOLDER_COLOR_KEYS.map((colorKey) => {
          const spec = FOLDER_COLORS[colorKey];
          return (
            <button
              key={colorKey}
              type="button"
              aria-label={`New folder color ${spec.label}`}
              onClick={() => setNewFolderColor(colorKey)}
              className={`w-4 h-4 rounded-full border-2 transition-transform ${
                newFolderColor === colorKey
                  ? 'border-slate-900 dark:border-white scale-110'
                  : 'border-transparent'
              }`}
              style={{ backgroundColor: spec.swatch }}
            />
          );
        })}
      </div>

      <div className="flex flex-wrap items-center gap-1" role="group" aria-label="New folder icon">
        {VAULT_ICON_CATALOG.map((item) => {
          const selected = newFolderIcon === item.id;
          const spec = FOLDER_COLORS[newFolderColor] ?? FOLDER_COLORS.indigo;
          return (
            <button
              key={item.id}
              type="button"
              title={item.label}
              aria-label={`New folder icon ${item.label}`}
              onClick={() => setNewFolderIcon(item.id)}
              className={`p-1 rounded border transition-colors ${
                selected
                  ? `border-indigo-500 bg-indigo-50 dark:bg-indigo-950/60 ${spec.iconClass}`
                  : 'border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              <VaultIcon icon={item.id} kind="folder" isOpen className="w-3.5 h-3.5" />
            </button>
          );
        })}
      </div>
    </form>
  );

  const renderNoteRow = (note: NoteItem, depth: number, archivedView = false) => {
    const isActive = note.id === activeNoteId;
    const noteColorSpec = note.color ? FOLDER_COLORS[note.color] : null;
    const showNoteColorPicker = !archivedView && colorPickerNoteId === note.id;
    const originFolderName =
      archivedView && note.folderId ? folderNameMap.get(note.folderId) : null;
    const padLeft = archivedView
      ? Math.min(depth, 5) * 14 + 22
      : Math.min(depth, 5) * 14 + 10;

    return (
      <div key={note.id}>
        <div
          draggable
          onDragStart={(e) => handleDragStartNote(e, note.id)}
          style={{ paddingLeft: `${padLeft}px` }}
          className={`group flex items-center justify-between gap-1 pr-2 py-1.5 rounded-lg text-sm transition-colors ${
            isActive
              ? archivedView
                ? 'bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-200 font-medium'
                : 'bg-indigo-50 dark:bg-indigo-950/70 text-indigo-700 dark:text-indigo-200 font-medium'
              : archivedView
                ? 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800/70'
                : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/70'
          }`}
        >
          <button
            type="button"
            onClick={() => {
              onSelectNote(note.id);
              onCloseMobile();
            }}
            className="flex items-center gap-2 min-w-0 flex-1 text-left"
          >
            <VaultIcon
              icon={note.icon}
              kind="note"
              className={`w-3.5 h-3.5 shrink-0 ${
                noteColorSpec ? noteColorSpec.iconClass : 'opacity-75'
              }`}
            />
            <span className="truncate">{note.title || 'Untitled Note'}</span>
            {noteColorSpec && (
              <span
                className="w-2 h-2 rounded-full shrink-0"
                style={{ backgroundColor: noteColorSpec.swatch }}
                aria-hidden="true"
              />
            )}
            {originFolderName && depth === 0 && (
              <span className="text-[10px] text-slate-400 dark:text-slate-500 truncate shrink-0 max-w-[70px]">
                {originFolderName}
              </span>
            )}
          </button>

          {archivedView ? (
            <div className="flex lg:hidden lg:group-hover:flex lg:focus-within:flex items-center gap-0.5 shrink-0">
              <button
                type="button"
                aria-label={`Restore note '${note.title || 'Untitled Note'}' from archive`}
                title={
                  originFolderName ? `Restore to ${originFolderName}` : 'Restore from Archive'
                }
                onClick={(e) => {
                  e.stopPropagation();
                  onUnarchiveNote(note.id);
                }}
                className="p-1 rounded text-slate-400 hover:text-emerald-600 dark:hover:text-emerald-400"
              >
                <ArchiveRestore className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                aria-label={`Delete note '${note.title || 'Untitled Note'}'`}
                title="Delete permanently"
                onClick={(e) => {
                  e.stopPropagation();
                  onDeleteNote(note.id);
                }}
                className="p-1 rounded text-slate-400 hover:text-rose-600 dark:hover:text-rose-400"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          ) : (
            <div className="flex lg:hidden lg:group-hover:flex lg:focus-within:flex items-center gap-0.5 shrink-0">
              <button
                type="button"
                aria-label={`Share note '${note.title || 'Untitled Note'}'`}
                title="Share note over HTTPS"
                onClick={(e) => {
                  e.stopPropagation();
                  onShareNote(note.id);
                }}
                className="p-1 rounded text-slate-400 hover:text-indigo-600 dark:hover:text-indigo-400"
              >
                <Share2 className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                aria-label={`Export note '${note.title || 'Untitled Note'}'`}
                title="Export note"
                onClick={(e) => {
                  e.stopPropagation();
                  onExportNote(note.id);
                }}
                className="p-1 rounded text-slate-400 hover:text-indigo-600 dark:hover:text-indigo-400"
              >
                <Download className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                aria-label={`Customize icon and color for file '${note.title || 'Untitled Note'}'`}
                title="File icon & color"
                onClick={(e) => {
                  e.stopPropagation();
                  setColorPickerFolderId(null);
                  setMenuFolderId(null);
                  setColorPickerNoteId((prev) => (prev === note.id ? null : note.id));
                }}
                className="p-1 rounded text-slate-400 hover:text-indigo-600 dark:hover:text-indigo-400"
              >
                <Palette className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                aria-label={`Archive note '${note.title || 'Untitled Note'}'`}
                title="Move to Archive"
                onClick={(e) => {
                  e.stopPropagation();
                  onArchiveNote(note.id);
                }}
                className="p-1 rounded text-slate-400 hover:text-amber-600 dark:hover:text-amber-400"
              >
                <Archive className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                aria-label={`Delete note '${note.title || 'Untitled Note'}'`}
                onClick={(e) => {
                  e.stopPropagation();
                  onDeleteNote(note.id);
                }}
                className="p-1 rounded text-slate-400 hover:text-rose-600 dark:hover:text-rose-400"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
        </div>

        {showNoteColorPicker && (
          <div style={{ paddingLeft: `${padLeft}px` }} className="py-1.5 pr-1">
            <IconColorPicker
              kind="note"
              targetLabel={note.title || 'Untitled Note'}
              currentColor={note.color}
              currentIcon={note.icon}
              allowResetColor
              onSelectColor={(c) => {
                onChangeNoteColor(note.id, c);
              }}
              onSelectIcon={(ic) => {
                onChangeNoteIcon(note.id, ic);
                setColorPickerNoteId(null);
              }}
            />
          </div>
        )}
      </div>
    );
  };

  const renderFolderBranch = (branch: FolderTreeNode, depth = 0) => {
    const isExpanded = expandedFolders[branch.folder.id] ?? true;
    const isDropOver = dragOverTarget === branch.folder.id;
    const folderColorKey: FolderColor = branch.folder.color ?? 'indigo';
    const folderColorSpec = FOLDER_COLORS[folderColorKey] ?? FOLDER_COLORS.indigo;
    const showColorPicker = colorPickerFolderId === branch.folder.id;
    const showMenu = menuFolderId === branch.folder.id;
    const showInlineSubfolderForm = creatingFolderParent === branch.folder.id;
    const moveTargets = getFolderPathOptions(folders, branch.folder.id);
    const padLeft = Math.min(depth, 5) * 14 + 6;

    return (
      <div key={branch.folder.id}>
        <div
          draggable
          onDragStart={(e) => handleDragStartFolder(e, branch.folder.id)}
          onDragOver={(e) => {
            e.preventDefault();
            e.stopPropagation();
            setDragOverTarget(branch.folder.id);
          }}
          onDragLeave={() => setDragOverTarget(null)}
          onDrop={(e) => handleDropOnFolder(e, branch.folder.id)}
          style={{ paddingLeft: `${padLeft}px` }}
          className={`group flex items-center justify-between gap-1 pr-2 py-1.5 rounded-lg text-sm transition-colors ${
            isDropOver
              ? 'bg-indigo-100 dark:bg-indigo-900/50 ring-1 ring-indigo-500'
              : 'text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800/70'
          }`}
        >
          {renamingFolderId === branch.folder.id ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const trimmed = renameText.trim();
                if (trimmed && trimmed !== branch.folder.name) {
                  onRenameFolder(branch.folder.id, trimmed);
                }
                setRenamingFolderId(null);
              }}
              className="flex-1 flex items-center gap-1"
            >
              <input
                type="text"
                autoFocus
                aria-label="Rename folder"
                value={renameText}
                onChange={(e) => setRenameText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    e.preventDefault();
                    setRenamingFolderId(null);
                  }
                }}
                onBlur={() => {
                  const trimmed = renameText.trim();
                  if (trimmed && trimmed !== branch.folder.name) {
                    onRenameFolder(branch.folder.id, trimmed);
                  }
                  setRenamingFolderId(null);
                }}
                className="w-full px-1.5 py-0.5 text-xs rounded border border-indigo-400 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
              />
            </form>
          ) : (
            <button
              type="button"
              onClick={() => toggleFolder(branch.folder.id)}
              onDoubleClick={() => {
                setRenamingFolderId(branch.folder.id);
                setRenameText(branch.folder.name);
              }}
              aria-expanded={isExpanded}
              className="flex items-center gap-1.5 min-w-0 flex-1 text-left font-medium"
            >
              {isExpanded ? (
                <ChevronDown className="w-3.5 h-3.5 shrink-0 text-slate-400" />
              ) : (
                <ChevronRight className="w-3.5 h-3.5 shrink-0 text-slate-400" />
              )}
              <VaultIcon
                icon={branch.folder.icon}
                kind="folder"
                isOpen={isExpanded}
                className={`w-4 h-4 shrink-0 ${folderColorSpec.iconClass}`}
              />
              <span className="truncate">{branch.folder.name}</span>
            </button>
          )}

          {/* Keep row actions compact (4 icons max) so folder names never get crushed */}
          <div className="flex lg:hidden lg:group-hover:flex lg:focus-within:flex items-center gap-0.5 shrink-0">
            <button
              type="button"
              aria-label={`New note in ${branch.folder.name}`}
              title="New note in folder"
              onClick={() => {
                setExpandedFolders((prev) => ({ ...prev, [branch.folder.id]: true }));
                onCreateNote(branch.folder.id);
              }}
              className="p-1 rounded text-slate-400 hover:text-indigo-600 dark:hover:text-indigo-400"
            >
              <FilePlus2 className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              aria-label={`New subfolder in ${branch.folder.name}`}
              title="New subfolder inside this folder"
              onClick={() => openFolderCreator(branch.folder.id, true)}
              className="p-1 rounded text-slate-400 hover:text-indigo-600 dark:hover:text-indigo-400"
            >
              <FolderPlus className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              aria-label={`Archive folder '${branch.folder.name}'`}
              title="Archive folder and its contents"
              onClick={(e) => {
                e.stopPropagation();
                onArchiveFolder(branch.folder.id);
              }}
              className="p-1 rounded text-slate-400 hover:text-amber-600 dark:hover:text-amber-400"
            >
              <Archive className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              aria-label={`More actions for folder '${branch.folder.name}'`}
              aria-expanded={showMenu}
              title="More folder options"
              onClick={(e) => {
                e.stopPropagation();
                setColorPickerFolderId(null);
                setMenuFolderId((prev) => (prev === branch.folder.id ? null : branch.folder.id));
              }}
              className="p-1 rounded text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
            >
              <MoreHorizontal className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Clean compact folder options drawer */}
        {showMenu && (
          <div
            style={{ marginLeft: `${padLeft + 10}px` }}
            className="my-1 mr-1 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 shadow-sm p-1.5 space-y-1 text-xs"
          >
            <div className="grid grid-cols-2 gap-1">
              <button
                type="button"
                onClick={() => {
                  setMenuFolderId(null);
                  setRenamingFolderId(branch.folder.id);
                  setRenameText(branch.folder.name);
                }}
                className="flex items-center gap-1.5 px-2 py-1 rounded hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-left"
              >
                <Pencil className="w-3 h-3 shrink-0 text-slate-400" />
                <span className="truncate">Rename</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setMenuFolderId(null);
                  setColorPickerNoteId(null);
                  setColorPickerFolderId(branch.folder.id);
                }}
                className="flex items-center gap-1.5 px-2 py-1 rounded hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-left"
              >
                <Palette className="w-3 h-3 shrink-0 text-slate-400" />
                <span className="truncate">Icon &amp; Color</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setMenuFolderId(null);
                  onShareFolder(branch.folder.id);
                }}
                className="flex items-center gap-1.5 px-2 py-1 rounded hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-left"
              >
                <Share2 className="w-3 h-3 shrink-0 text-slate-400" />
                <span className="truncate">Share</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setMenuFolderId(null);
                  onExportFolder(branch.folder.id);
                }}
                className="flex items-center gap-1.5 px-2 py-1 rounded hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-left"
              >
                <Download className="w-3 h-3 shrink-0 text-slate-400" />
                <span className="truncate">Export</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setMenuFolderId(null);
                  onPrintFolder(branch.folder.id);
                }}
                className="flex items-center gap-1.5 px-2 py-1 rounded hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-left"
              >
                <Printer className="w-3 h-3 shrink-0 text-slate-400" />
                <span className="truncate">Print</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setMenuFolderId(null);
                  onDeleteFolder(branch.folder.id);
                }}
                className="flex items-center gap-1.5 px-2 py-1 rounded hover:bg-rose-50 dark:hover:bg-rose-950/40 text-rose-600 dark:text-rose-400 text-left"
              >
                <Trash2 className="w-3 h-3 shrink-0" />
                <span className="truncate">Delete</span>
              </button>
            </div>

            {/* Move folder into another folder (or Root) */}
            <div className="flex items-center gap-1.5 pt-1 border-t border-slate-100 dark:border-slate-800">
              <FolderInput className="w-3.5 h-3.5 shrink-0 text-slate-400" />
              <select
                aria-label={`Move folder '${branch.folder.name}' inside`}
                value={branch.folder.parentId ?? ''}
                onChange={(e) => {
                  const target = e.target.value || null;
                  onMoveFolder(branch.folder.id, target);
                  if (target) {
                    setExpandedFolders((prev) => ({ ...prev, [target]: true }));
                  }
                  setMenuFolderId(null);
                }}
                className="flex-1 min-w-0 px-1.5 py-0.5 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-[11px] text-slate-700 dark:text-slate-200"
              >
                <option value="">Move to: Root (Top-level)</option>
                {moveTargets.map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    Inside: {opt.label}
                  </option>
                ))}
              </select>
            </div>
          </div>
        )}

        {showColorPicker && (
          <div style={{ paddingLeft: `${padLeft + 2}px` }} className="py-1.5 pr-1">
            <IconColorPicker
              kind="folder"
              targetLabel={branch.folder.name}
              currentColor={folderColorKey}
              currentIcon={branch.folder.icon}
              onSelectColor={(colorKey) => {
                if (colorKey) onChangeFolderColor(branch.folder.id, colorKey);
              }}
              onSelectIcon={(iconId) => {
                onChangeFolderIcon(branch.folder.id, iconId);
                setColorPickerFolderId(null);
              }}
            />
          </div>
        )}

        {isExpanded && (
          <div className="mt-0.5 space-y-0.5">
            {showInlineSubfolderForm &&
              renderFolderCreateForm(true, branch.folder.name, depth)}
            {branch.children.map((child) => renderFolderBranch(child, depth + 1))}
            {branch.notes.map((note) => renderNoteRow(note, depth + 1, false))}
          </div>
        )}
      </div>
    );
  };

  const renderArchivedFolderBranch = (branch: FolderTreeNode, depth = 0) => {
    const isExpanded = expandedFolders[branch.folder.id] ?? true;
    const folderColorKey: FolderColor = branch.folder.color ?? 'amber';
    const folderColorSpec = FOLDER_COLORS[folderColorKey] ?? FOLDER_COLORS.amber;
    const padLeft = Math.min(depth, 5) * 14 + 18;

    return (
      <div key={branch.folder.id}>
        <div
          draggable
          onDragStart={(e) => handleDragStartFolder(e, branch.folder.id)}
          style={{ paddingLeft: `${padLeft}px` }}
          className="group flex items-center justify-between gap-1 pr-2 py-1.5 rounded-lg text-sm text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/70 transition-colors"
        >
          <button
            type="button"
            onClick={() => toggleFolder(branch.folder.id)}
            aria-expanded={isExpanded}
            className="flex items-center gap-1.5 min-w-0 flex-1 text-left font-medium"
          >
            {isExpanded ? (
              <ChevronDown className="w-3.5 h-3.5 shrink-0 text-slate-400" />
            ) : (
              <ChevronRight className="w-3.5 h-3.5 shrink-0 text-slate-400" />
            )}
            <VaultIcon
              icon={branch.folder.icon}
              kind="folder"
              isOpen={isExpanded}
              className={`w-4 h-4 shrink-0 ${folderColorSpec.iconClass}`}
            />
            <span className="truncate">{branch.folder.name}</span>
          </button>

          <div className="flex lg:hidden lg:group-hover:flex lg:focus-within:flex items-center gap-0.5 shrink-0">
            <button
              type="button"
              aria-label={`Restore folder '${branch.folder.name}' from archive`}
              title="Restore folder and its contents"
              onClick={(e) => {
                e.stopPropagation();
                onUnarchiveFolder(branch.folder.id);
              }}
              className="p-1 rounded text-slate-400 hover:text-emerald-600 dark:hover:text-emerald-400"
            >
              <ArchiveRestore className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              aria-label={`Delete archived folder '${branch.folder.name}'`}
              title="Delete folder"
              onClick={(e) => {
                e.stopPropagation();
                onDeleteFolder(branch.folder.id);
              }}
              className="p-1 rounded text-slate-400 hover:text-rose-600 dark:hover:text-rose-400"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {isExpanded && (
          <div className="mt-0.5 space-y-0.5">
            {branch.children.map((child) => renderArchivedFolderBranch(child, depth + 1))}
            {branch.notes.map((note) => renderNoteRow(note, depth + 1, true))}
          </div>
        )}
      </div>
    );
  };

  const content = (
    <aside
      aria-label="Vault navigation"
      className="h-full w-72 2xl:w-80 flex flex-col bg-slate-50 dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800 select-none"
    >
      {/* Sidebar Header + Search */}
      <div className="p-3 border-b border-slate-200 dark:border-slate-800 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-sm font-bold tracking-tight text-slate-900 dark:text-white">
            opennote
          </span>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => onCreateNote(null)}
              aria-label="Create new note"
              title="New Note"
              className="p-1.5 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800 transition-colors"
            >
              <FilePlus2 className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => openFolderCreator(null, false)}
              aria-label="Create new folder"
              title="New Folder"
              className="p-1.5 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800 transition-colors"
            >
              <FolderPlus className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => onOpenImportExport('import')}
              aria-label="Import folder or notes"
              title="Import (.opennote.json / .md)"
              className="p-1.5 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800 transition-colors"
            >
              <Upload className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => onOpenImportExport('export')}
              aria-label="Export folder or notes"
              title="Export notes or folders"
              className="p-1.5 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800 transition-colors"
            >
              <Download className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={onCloseMobile}
              aria-label="Close sidebar"
              className="lg:hidden p-1.5 rounded-lg text-slate-500 hover:bg-slate-200/70 dark:hover:bg-slate-800"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="relative">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            aria-label="Search notes, tags, and diagrams"
            placeholder="Search notes, tags, shapes..."
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            className="w-full pl-8 pr-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/40"
          />
        </div>

        {creatingFolderParent === null && renderFolderCreateForm(false)}
      </div>

      {/* File Tree or Filtered Results */}
      <div
        className="flex-1 overflow-y-auto p-2 space-y-1"
        onDragOver={(e) => {
          e.preventDefault();
          setDragOverTarget('__root__');
        }}
        onDragLeave={() => setDragOverTarget(null)}
        onDrop={(e) => handleDropOnFolder(e, null)}
      >
        {isFiltering ? (
          <div className="space-y-1">
            <div className="flex items-center justify-between px-2 py-1 text-xs text-slate-500 dark:text-slate-400">
              <span>
                {filteredNotes.length + archivedFilteredNotes.length}{' '}
                {filteredNotes.length + archivedFilteredNotes.length === 1 ? 'match' : 'matches'}
                {activeTag ? ` for #${activeTag}` : ''}
              </span>
              {activeTag && (
                <button
                  type="button"
                  onClick={() => onSelectTag(null)}
                  className="text-indigo-600 dark:text-indigo-400 hover:underline"
                >
                  Clear tag
                </button>
              )}
            </div>
            {filteredNotes.length === 0 && archivedFilteredNotes.length === 0 ? (
              <div className="px-2 py-6 text-center text-xs text-slate-400">
                No matching notes found.
              </div>
            ) : (
              <>
                {filteredNotes.map((note) => renderNoteRow(note, 0, false))}
                {archivedFilteredNotes.length > 0 && (
                  <div className="pt-2 mt-2 border-t border-slate-200/80 dark:border-slate-800 space-y-0.5">
                    <div className="px-2 py-1 text-[11px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                      Archive ({archivedFilteredNotes.length})
                    </div>
                    {archivedFilteredNotes.map((note) => renderNoteRow(note, 0, true))}
                  </div>
                )}
              </>
            )}
          </div>
        ) : (
          <>
            {tree.roots.map((branch) => renderFolderBranch(branch, 0))}
            {tree.rootNotes.map((note) => renderNoteRow(note, 0, false))}
            {tree.roots.length === 0 && tree.rootNotes.length === 0 && archiveCount === 0 && (
              <div className="px-3 py-8 text-center text-xs text-slate-500 dark:text-slate-400 space-y-2">
                <p>Your vault is empty.</p>
                <button
                  type="button"
                  onClick={() => onCreateNote(null)}
                  className="px-3 py-1.5 rounded-lg bg-indigo-600 text-white text-xs font-medium hover:bg-indigo-700"
                >
                  Create First Note
                </button>
              </div>
            )}

            {/* Archive Folder */}
            <div className="pt-2 mt-2 border-t border-slate-200/80 dark:border-slate-800">
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  setDragOverTarget('__archive__');
                }}
                onDragLeave={() => setDragOverTarget(null)}
                onDrop={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  setDragOverTarget(null);
                  const kind = e.dataTransfer.getData('application/x-folio-type');
                  const id = e.dataTransfer.getData('application/x-folio-id');
                  if (!id) return;
                  if (kind === 'note') {
                    onArchiveNote(id);
                    setArchiveExpanded(true);
                  } else if (kind === 'folder') {
                    onArchiveFolder(id);
                    setArchiveExpanded(true);
                  }
                }}
                className={`flex items-center justify-between gap-1 px-1.5 py-1.5 rounded-lg text-sm transition-colors ${
                  dragOverTarget === '__archive__'
                    ? 'bg-amber-100 dark:bg-amber-900/40 ring-1 ring-amber-500'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/70'
                }`}
              >
                <button
                  type="button"
                  onClick={() => setArchiveExpanded((prev) => !prev)}
                  aria-expanded={archiveExpanded}
                  aria-label="Toggle Archive folder"
                  className="flex items-center gap-1.5 min-w-0 flex-1 text-left font-medium"
                >
                  {archiveExpanded ? (
                    <ChevronDown className="w-3.5 h-3.5 shrink-0 text-slate-400" />
                  ) : (
                    <ChevronRight className="w-3.5 h-3.5 shrink-0 text-slate-400" />
                  )}
                  <Archive className="w-4 h-4 shrink-0 text-amber-600 dark:text-amber-400" />
                  <span className="truncate">Archive</span>
                </button>
                <span className="px-1.5 text-[11px] text-slate-400 dark:text-slate-500 tabular-nums shrink-0">
                  {archiveCount}
                </span>
              </div>

              {archiveExpanded && (
                <div className="mt-0.5 space-y-0.5">
                  {archiveCount === 0 ? (
                    <div className="pl-7 pr-2 py-2 text-[11px] text-slate-400 dark:text-slate-500">
                      No archived notes or folders yet.
                    </div>
                  ) : (
                    <>
                      {archivedTree.roots.map((branch) => renderArchivedFolderBranch(branch, 0))}
                      {archivedTree.rootNotes.map((note) => renderNoteRow(note, 0, true))}
                    </>
                  )}
                </div>
              )}
            </div>
          </>
        )}
      </div>

      {/* Tags Filter Footer */}
      {allTags.length > 0 && (
        <div className="p-3 border-t border-slate-200 dark:border-slate-800 max-h-40 overflow-y-auto">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              Tags
            </span>
            {activeTag && (
              <button
                type="button"
                onClick={() => onSelectTag(null)}
                className="text-[11px] text-indigo-600 dark:text-indigo-400 hover:underline"
              >
                Show all
              </button>
            )}
          </div>
          <div className="flex flex-wrap gap-1.5">
            {allTags.map(({ tag, count }) => {
              const selected = activeTag === tag;
              return (
                <button
                  key={tag}
                  type="button"
                  onClick={() => onSelectTag(selected ? null : tag)}
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-xs transition-colors whitespace-nowrap ${
                    selected
                      ? 'bg-indigo-600 text-white'
                      : 'bg-slate-200/70 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-300/70 dark:hover:bg-slate-700'
                  }`}
                >
                  <Hash className="w-3 h-3 opacity-70" />
                  <span>{tag}</span>
                  <span className="opacity-65 tabular-nums">{count}</span>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </aside>
  );

  return (
    <>
      {/* Desktop persistent sidebar */}
      <div className="hidden lg:block h-full shrink-0">{content}</div>

      {/* Mobile slide-over drawer */}
      {isOpen && (
        <div className="fixed inset-0 z-40 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-950/50 backdrop-blur-[1px]"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <div className="relative z-10 h-full">{content}</div>
        </div>
      )}
    </>
  );
};
