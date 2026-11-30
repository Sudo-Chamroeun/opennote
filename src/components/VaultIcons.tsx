import React from 'react';
import { FileText, Folder, FolderOpen } from 'lucide-react';
import type { VaultIconId } from '../types';

interface VaultIconGlyphProps {
  icon?: VaultIconId | null;
  kind?: 'folder' | 'note';
  isOpen?: boolean;
  className?: string;
  strokeWidth?: number;
}

/**
 * Pure SVG path/primitive inner content on a 24x24 viewBox so the exact same
 * Horizon Zero Dawn, Sci-Fi, Nature, and Chemical Element glyphs can render
 * inside both React UI icons and the interactive SVG Node Graph canvas.
 */
export function renderVaultIconGlyphNodes(icon: VaultIconId): React.ReactNode {
  switch (icon) {
    case 'gaia':
      return (
        <>
          <circle cx="12" cy="12" r="9.25" />
          <path d="M3.2 13.5h17.6" />
          <path d="M12 19V7.5" />
          <path d="M12 11.5c0-3 2.4-5 5-5 0 2.6-2 4.8-5 5Z" />
          <path d="M12 12.5c0-2.5-2-4.2-4.5-4.2 0 2.2 1.8 4.2 4.5 4.2Z" />
        </>
      );

    case 'signal':
      return (
        <>
          <polygon points="12,2.2 20.5,7.1 20.5,16.9 12,21.8 3.5,16.9 3.5,7.1" />
          <path d="M8.5 8.5L6.5 12l2 3.5" />
          <path d="M15.5 8.5l2 3.5-2 3.5" />
          <path d="M10.5 10.2l-.9 1.8.9 1.8" />
          <path d="M13.5 10.2l.9 1.8-.9 1.8" />
          <circle cx="12" cy="12" r="0.9" fill="currentColor" stroke="none" />
        </>
      );

    case 'flame':
      return (
        <>
          <polygon points="12,2.2 20.5,7.1 20.5,16.9 12,21.8 3.5,16.9 3.5,7.1" />
          <path d="M12 6.5c2.2 2.4 3.6 4.4 3.6 6.7a3.6 3.6 0 1 1-7.2 0c0-1.5.7-2.8 1.6-3.9l.8 1.5c.6-1.5 1-2.8 1.2-4.3Z" />
          <path d="M12 12.2v4.3" />
        </>
      );

    case 'forge':
      return (
        <>
          <polygon points="12,2.2 20.5,7.1 20.5,16.9 12,21.8 3.5,16.9 3.5,7.1" />
          <path d="M7 9.5h10l-1.5 2.5H8.5L7 9.5Z" />
          <path d="M9.5 12v4.5h5V12" />
          <path d="M7.5 16.5h9" />
          <path d="M12 6.2v2" />
        </>
      );

    case 'archive':
      return (
        <>
          <polygon points="12,2.2 20.5,7.1 20.5,16.9 12,21.8 3.5,16.9 3.5,7.1" />
          <circle cx="12" cy="9.4" r="2.6" />
          <path d="M12 12v5.5" />
          <path d="M9 17.5h6" />
        </>
      );

    case 'orbit':
      return (
        <>
          <ellipse cx="12" cy="12" rx="9.5" ry="3.8" transform="rotate(30 12 12)" />
          <ellipse cx="12" cy="12" rx="9.5" ry="3.8" transform="rotate(-30 12 12)" />
          <ellipse cx="12" cy="12" rx="9.5" ry="3.8" transform="rotate(90 12 12)" />
          <circle cx="12" cy="12" r="1.8" fill="currentColor" stroke="none" />
        </>
      );

    case 'cyberhex':
      return (
        <>
          <polygon points="12,2.2 20.5,7.1 20.5,16.9 12,21.8 3.5,16.9 3.5,7.1" />
          <polygon points="12,6.2 16.8,14.8 7.2,14.8" />
          <circle cx="12" cy="12.2" r="1.4" />
        </>
      );

    case 'wave':
      return (
        <>
          <polygon points="12,2.2 20.5,7.1 20.5,16.9 12,21.8 3.5,16.9 3.5,7.1" />
          <path d="M5.8 13.5c1.5-2.6 3.8-4 6.2-3.5 1.8.4 2.2 2 .8 2.4-1.2.3-1.4-1.1-.6-1.4" />
          <path d="M5.8 15.8c2-.9 4-.9 6 0s4 .9 6.2 0" />
        </>
      );

    case 'peak':
      return (
        <>
          <polygon points="12,2.2 20.5,7.1 20.5,16.9 12,21.8 3.5,16.9 3.5,7.1" />
          <path d="M5.5 15.5l4.2-5.4 2.7 3.2 2.4-3 3.7 5.2Z" />
          <path d="M14.5 7.4a2.2 2.2 0 0 1 2.2 1.8" />
        </>
      );

    case 'flora':
      return (
        <>
          <polygon points="12,2.2 20.5,7.1 20.5,16.9 12,21.8 3.5,16.9 3.5,7.1" />
          <path d="M12 17.5v-9" />
          <path d="M12 13.5c0-3 2.5-4.8 4.8-4.8 0 2.7-1.9 4.8-4.8 4.8Z" />
          <path d="M12 14.5c0-2.5-2.2-4-4.2-4 0 2.3 1.7 4 4.2 4Z" />
        </>
      );

    case 'paw':
      return (
        <>
          <polygon points="12,2.2 20.5,7.1 20.5,16.9 12,21.8 3.5,16.9 3.5,7.1" />
          <circle cx="8.2" cy="10.2" r="1.1" />
          <circle cx="10.6" cy="8.1" r="1.1" />
          <circle cx="13.4" cy="8.1" r="1.1" />
          <circle cx="15.8" cy="10.2" r="1.1" />
          <path d="M8.8 15.5c0-2.1 1.4-3.4 3.2-3.4s3.2 1.3 3.2 3.4c0 1.1-1.3 1.5-3.2 1.5s-3.2-.4-3.2-1.5Z" />
        </>
      );

    case 'benzene':
      return (
        <>
          <polygon points="12,2.6 20.1,7.3 20.1,16.7 12,21.4 3.9,16.7 3.9,7.3" />
          <circle cx="12" cy="12" r="4.3" />
          <path d="M12 2.6V1" />
          <path d="M20.1 7.3l1.4-.8" />
          <path d="M3.9 16.7l-1.4.8" />
        </>
      );

    case 'dna':
      return (
        <>
          <path d="M7.5 3.5c0 4.5 9 4.5 9 8.5s-9 4-9 8.5" />
          <path d="M16.5 3.5c0 4.5-9 4.5-9 8.5s9 4 9 8.5" />
          <path d="M8.5 6.2h7" />
          <path d="M8.5 17.8h7" />
          <path d="M10 12h4" />
        </>
      );

    case 'crystal':
      return (
        <>
          <polygon points="12,2.2 18.5,8.2 15.8,20.8 8.2,20.8 5.5,8.2" />
          <path d="M5.5 8.2h13" />
          <path d="M12 2.2v18.6" />
          <path d="M8.8 8.2L12 20.8l3.2-12.6" />
        </>
      );

    case 'isotope':
      return (
        <>
          <polygon points="12,2.5 20.2,7.25 20.2,16.75 12,21.5 3.8,16.75 3.8,7.25" />
          <circle cx="12" cy="12" r="2.1" />
          <circle cx="12" cy="6.4" r="1.1" fill="currentColor" stroke="none" />
          <circle cx="17.2" cy="15" r="1.1" fill="currentColor" stroke="none" />
          <circle cx="6.8" cy="15" r="1.1" fill="currentColor" stroke="none" />
        </>
      );

    case 'beaker':
      return (
        <>
          <path d="M9 3h6" />
          <path d="M10 3v5.2l-5.2 9.4A2 2 0 0 0 6.5 20.5h11a2 2 0 0 0 1.7-2.9L14 8.2V3" />
          <path d="M6.8 14.5h10.4" />
          <circle cx="10.5" cy="17.2" r="0.9" fill="currentColor" stroke="none" />
          <circle cx="14" cy="16.5" r="0.7" fill="currentColor" stroke="none" />
        </>
      );

    case 'hydrogen':
      return (
        <>
          <circle cx="12" cy="12" r="9.2" strokeDasharray="38 6" />
          <circle cx="18.6" cy="5.6" r="1.4" fill="currentColor" stroke="none" />
          <path d="M9.2 8.2v7.6" />
          <path d="M14.8 8.2v7.6" />
          <path d="M9.2 12h5.6" />
        </>
      );

    case 'uranium':
      return (
        <>
          <circle cx="12" cy="12" r="9.4" />
          <circle cx="12" cy="12" r="1.6" fill="currentColor" stroke="none" />
          <path d="M10.4 9.2L7.5 4.5a8 8 0 0 0-3 6.2h5.4c.1-.6.3-1.1.5-1.5Z" />
          <path d="M13.6 9.2L16.5 4.5a8 8 0 0 1 3 6.2h-5.4c-.1-.6-.3-1.1-.5-1.5Z" />
          <path d="M10.2 14.6L7.4 19.3a8.2 8.2 0 0 0 9.2 0l-2.8-4.7c-.5.3-1.2.4-1.8.4s-1.3-.1-1.8-.4Z" />
        </>
      );

    case 'oxygen':
      return (
        <>
          <circle cx="7" cy="12" r="4.1" />
          <circle cx="17" cy="12" r="4.1" />
          <path d="M11.1 10.6h1.8" />
          <path d="M11.1 13.4h1.8" />
          <circle cx="7" cy="12" r="1.2" fill="currentColor" stroke="none" />
          <circle cx="17" cy="12" r="1.2" fill="currentColor" stroke="none" />
        </>
      );

    case 'carbon':
      return (
        <>
          <polygon points="12,2.4 20.3,7.2 20.3,16.8 12,21.6 3.7,16.8 3.7,7.2" />
          <circle cx="12" cy="12" r="2.1" fill="currentColor" stroke="none" />
          <path d="M12 9.9V4.8" />
          <path d="M10.2 13.1L6 15.6" />
          <path d="M13.8 13.1L18 15.6" />
          <circle cx="12" cy="4.8" r="1.1" />
          <circle cx="6" cy="15.6" r="1.1" />
          <circle cx="18" cy="15.6" r="1.1" />
        </>
      );

    case 'gold':
      return (
        <>
          <polygon points="12,2.2 20.5,7.1 20.5,16.9 12,21.8 3.5,16.9 3.5,7.1" />
          <circle cx="12" cy="12" r="4.8" />
          <circle cx="12" cy="12" r="1.4" fill="currentColor" stroke="none" />
          <path d="M12 4.8v1.6" />
          <path d="M12 17.6v1.6" />
        </>
      );

    case 'puzzle':
      return (
        <>
          <path d="M19.5 11.2a2.2 2.2 0 0 1 0 4.4V19a1 1 0 0 1-1 1h-3.6a2.2 2.2 0 0 0-4.4 0H6.8a1 1 0 0 1-1-1v-3.6a2.2 2.2 0 0 1 0-4.4V7.4a1 1 0 0 1 1-1h3.6a2.2 2.2 0 0 1 4.4 0h3.7a1 1 0 0 1 1 1v3.8Z" />
        </>
      );

    case 'puzzle_duo':
      return (
        <>
          <path d="M4 5.5a1.5 1.5 0 0 1 1.5-1.5H11v3.2a1.7 1.7 0 0 1 0 3.4V13H4V5.5Z" />
          <path d="M13 11h7v7.5a1.5 1.5 0 0 1-1.5 1.5H13v-2.8a1.7 1.7 0 0 1 0-3.4V11Z" />
          <path d="M4 15.2h5.2V20H5.5A1.5 1.5 0 0 1 4 18.5v-3.3Z" />
        </>
      );

    case 'tangram':
      return (
        <>
          <rect x="3.5" y="3.5" width="17" height="17" rx="1.5" />
          <path d="M3.5 3.5L20.5 20.5" />
          <path d="M20.5 3.5L12 12" />
          <path d="M12 12v8.5" />
          <path d="M3.5 12h8.5" />
        </>
      );

    case 'smile':
      return (
        <>
          <circle cx="12" cy="12" r="9.3" />
          <circle cx="8.8" cy="9.8" r="1.15" fill="currentColor" stroke="none" />
          <circle cx="15.2" cy="9.8" r="1.15" fill="currentColor" stroke="none" />
          <path d="M8.1 14.3a4.6 4.6 0 0 0 7.8 0" />
        </>
      );

    case 'wink':
      return (
        <>
          <circle cx="12" cy="12" r="9.3" />
          <circle cx="8.7" cy="9.9" r="1.15" fill="currentColor" stroke="none" />
          <path d="M13.8 10.1c.6-1 2.2-1 2.8 0" />
          <path d="M8.1 14.2a4.6 4.6 0 0 0 7.9.2" />
        </>
      );

    case 'cool':
      return (
        <>
          <circle cx="12" cy="12" r="9.3" />
          <rect x="5.4" y="8.2" width="5.3" height="3.6" rx="1" />
          <rect x="13.3" y="8.2" width="5.3" height="3.6" rx="1" />
          <path d="M10.7 9.6h2.6" />
          <path d="M8.6 15.1c1.3 1.2 4.6 1.2 6.8-.3" />
        </>
      );

    case 'person':
      return (
        <>
          <circle cx="12" cy="7.6" r="3.6" />
          <path d="M4.8 19.6a7.2 7.2 0 0 1 14.4 0" />
        </>
      );

    case 'brain':
      return (
        <>
          <path d="M12 4.5a3.5 3.5 0 0 0-3.5 3.5c-1.8.4-3.2 2-3.2 4a3.8 3.8 0 0 0 1.3 2.9 3.2 3.2 0 0 0 3.2 4.3h2.2V4.5Z" />
          <path d="M12 4.5a3.5 3.5 0 0 1 3.5 3.5c1.8.4 3.2 2 3.2 4a3.8 3.8 0 0 1-1.3 2.9 3.2 3.2 0 0 1-3.2 4.3H12V4.5Z" />
          <path d="M8.6 10.6c1 .4 1.6 1.1 1.6 2.1" />
          <path d="M15.4 10.6c-1 .4-1.6 1.1-1.6 2.1" />
        </>
      );

    default:
      return null;
  }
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
