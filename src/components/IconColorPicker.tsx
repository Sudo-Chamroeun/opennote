import React from 'react';
import type { FolderColor, VaultIconId } from '../types';
import { VAULT_ICON_CATALOG, VAULT_ICON_CATEGORIES, getVaultIconMeta } from '../utils/icons';
import { FOLDER_COLORS } from '../utils/vault';
import { VaultIcon } from './VaultIcons';

interface IconColorPickerProps {
  kind: 'folder' | 'note';
  targetLabel: string;
  currentColor?: FolderColor;
  currentIcon?: VaultIconId;
  allowResetColor?: boolean;
  onSelectColor: (color: FolderColor | undefined) => void;
  onSelectIcon: (icon: VaultIconId) => void;
  className?: string;
}

const COLOR_KEYS = Object.keys(FOLDER_COLORS) as FolderColor[];

export const IconColorPicker: React.FC<IconColorPickerProps> = ({
  kind,
  targetLabel,
  currentColor,
  currentIcon = 'default',
  allowResetColor = false,
  onSelectColor,
  onSelectIcon,
  className = '',
}) => {
  const activeMeta = getVaultIconMeta(currentIcon);
  const colorClass = currentColor
    ? FOLDER_COLORS[currentColor]?.iconClass
    : 'text-indigo-600 dark:text-indigo-400';

  return (
    <div
      className={`rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-2.5 space-y-2.5 shadow-lg ${className}`}
      role="group"
      aria-label={`Appearance options for ${targetLabel}`}
      onClick={(e) => e.stopPropagation()}
    >
      {/* Color Swatches */}
      <div className="space-y-1">
        <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">
          Color
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {allowResetColor && (
            <button
              type="button"
              aria-label={`Reset ${kind} '${targetLabel}' color to Default`}
              title="Default color"
              onClick={() => onSelectColor(undefined)}
              className={`w-4 h-4 rounded-full border-2 flex items-center justify-center text-[9px] text-slate-500 ${
                !currentColor
                  ? 'border-slate-900 dark:border-white scale-110'
                  : 'border-slate-300 dark:border-slate-600'
              }`}
            >
              ×
            </button>
          )}
          {COLOR_KEYS.map((colorKey) => {
            const spec = FOLDER_COLORS[colorKey];
            const isCurrent = currentColor === colorKey;
            return (
              <button
                key={colorKey}
                type="button"
                aria-label={`Set ${kind} '${targetLabel}' color to ${spec.label}`}
                title={spec.label}
                onClick={() => onSelectColor(colorKey)}
                className={`w-4 h-4 rounded-full border-2 transition-transform ${
                  isCurrent
                    ? 'border-slate-900 dark:border-white scale-110'
                    : 'border-transparent hover:scale-110'
                }`}
                style={{ backgroundColor: spec.swatch }}
              />
            );
          })}
        </div>
      </div>

      {/* Categorized Sci-Fi / Horizon / Nature / Chemical Element Icons */}
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">
            Icon
          </span>
          <span className="text-[10px] font-medium text-slate-500 dark:text-slate-400 truncate">
            {activeMeta.label}
          </span>
        </div>

        <div className="space-y-1.5 max-h-60 overflow-y-auto pr-0.5">
          {VAULT_ICON_CATEGORIES.map((category) => {
            const items = VAULT_ICON_CATALOG.filter((item) => item.category === category);
            if (items.length === 0) return null;
            return (
              <div key={category} className="space-y-1">
                <div className="text-[10px] text-slate-400 dark:text-slate-500">
                  {category}
                </div>
                <div className="grid grid-cols-6 gap-1">
                  {items.map((item) => {
                    const selected = (currentIcon || 'default') === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        aria-label={`Set ${kind} '${targetLabel}' icon to ${item.label}`}
                        title={`${item.label} — ${item.hint}`}
                        onClick={() => onSelectIcon(item.id)}
                        className={`flex items-center justify-center p-1.5 rounded-lg border transition-colors ${
                          selected
                            ? `border-indigo-500 bg-indigo-50 dark:bg-indigo-950/60 ${colorClass}`
                            : 'border-slate-200/80 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                        }`}
                      >
                        <VaultIcon icon={item.id} kind={kind} isOpen className="w-4 h-4" />
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
