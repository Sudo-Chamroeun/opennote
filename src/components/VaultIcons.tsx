import React from 'react';
import { FileText, Folder, FolderOpen } from 'lucide-react';
import type { VaultIconId } from '../types';
import { getVaultIconPrimitives } from '../utils/iconSvg';

interface VaultIconGlyphProps {
  icon?: VaultIconId | null;
  kind?: 'folder' | 'note';
  isOpen?: boolean;
  className?: string;
  strokeWidth?: number;
}

/**
 * Pure SVG path/primitive inner content on a 24x24 viewBox so the exact same
 * Zero Dawn AI, Sci-Fi, Chemical Element, Puzzle, and Human glyphs render
 * cleanly across React UI icons, Node Graph, Concept Diagrams, and Print export.
 */
export function renderVaultIconGlyphNodes(icon: VaultIconId): React.ReactNode {
  const primitives = getVaultIconPrimitives(icon);
  if (primitives.length === 0) return null;

  return primitives.map((p, idx) => {
    switch (p.tag) {
      case 'path':
        return (
          <path
            key={idx}
            d={p.d}
            fill={p.fill}
            fillOpacity={p.fillOpacity}
            strokeOpacity={p.strokeOpacity}
          />
        );
      case 'circle':
        return (
          <circle
            key={idx}
            cx={p.cx}
            cy={p.cy}
            r={p.r}
            fill={p.fill}
            stroke={p.stroke}
            strokeDasharray={p.strokeDasharray}
          />
        );
      case 'polygon':
        return <polygon key={idx} points={p.points} />;
      case 'rect':
        return <rect key={idx} x={p.x} y={p.y} width={p.width} height={p.height} rx={p.rx} />;
      case 'ellipse':
        return (
          <ellipse
            key={idx}
            cx={p.cx}
            cy={p.cy}
            rx={p.rx}
            ry={p.ry}
            transform={p.transform}
          />
        );
    }
  });
}

export const VaultIcon: React.FC<VaultIconGlyphProps> = ({
  icon,
  kind = 'note',
  isOpen = false,
  className = 'w-4 h-4',
  strokeWidth = 1.75,
}) => {
  if (!icon || icon === 'default') {
    if (kind === 'folder') {
      return isOpen ? <FolderOpen className={className} /> : <Folder className={className} />;
    }
    return <FileText className={className} />;
  }

  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      {renderVaultIconGlyphNodes(icon)}
    </svg>
  );
};
