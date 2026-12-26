import React from 'react';
import darkInkLogo from './logos/opennote_dark_wordmark.png';
import lightInkLogo from './logos/opennote_light_wordmark.png';
import type { ThemeMode } from '../types';

interface OpenNoteLogoProps {
  /**
   * Optional explicit theme override. When omitted, automatically follows
   * Tailwind's `.dark` class on `<html>` with zero layout shift.
   */
  theme?: ThemeMode;
  className?: string;
  alt?: string;
}

/**
 * Renders the official opennote wordmark from `src/components/logos`:
 * - Light theme uses the dark-ink logo (`opennote_dark_logo.png`)
 * - Dark theme uses the light-ink logo (`opennote_light_logo.png`)
 */
export const OpenNoteLogo: React.FC<OpenNoteLogoProps> = ({
  theme,
  className = 'h-5 w-auto',
  alt = 'opennote',
}) => {
  if (theme) {
    return (
      <img
        src={theme === 'dark' ? lightInkLogo : darkInkLogo}
        alt={alt}
        draggable={false}
        className={`select-none object-contain ${className}`}
      />
    );
  }

  return (
    <span className="inline-flex items-center shrink-0">
      <img
        src={darkInkLogo}
        alt={alt}
        draggable={false}
        className={`block dark:hidden select-none object-contain ${className}`}
      />
      <img
        src={lightInkLogo}
        alt={alt}
        draggable={false}
        className={`hidden dark:block select-none object-contain ${className}`}
      />
    </span>
  );
};
