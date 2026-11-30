import type { VaultIconId } from '../types';

export type SvgIconPrimitive =
  | {
      tag: 'path';
      d: string;
      fill?: string;
      fillOpacity?: number;
      strokeOpacity?: number;
    }
  | {
      tag: 'circle';
      cx: number;
      cy: number;
      r: number;
      fill?: string;
      stroke?: string;
      strokeDasharray?: string;
    }
  | {
      tag: 'polygon';
      points: string;
    }
  | {
      tag: 'rect';
      x: number;
      y: number;
      width: number;
      height: number;
      rx?: number;
    }
  | {
      tag: 'ellipse';
      cx: number;
      cy: number;
      rx: number;
      ry: number;
      transform?: string;
    };

const HEX_FRAME: SvgIconPrimitive = {
  tag: 'polygon',
  points: '12,2.2 20.5,7.1 20.5,16.9 12,21.8 3.5,16.9 3.5,7.1',
};

export function getVaultIconPrimitives(icon: VaultIconId): SvgIconPrimitive[] {
  switch (icon) {
    case 'gaia':
      return [
        { tag: 'circle', cx: 12, cy: 12.5, r: 8.8 },
        { tag: 'path', d: 'M3.4 13.4h17.2' },
        { tag: 'path', d: 'M5.2 16.5h13.6', strokeOpacity: 0.55 },
        { tag: 'path', d: 'M12 20.5V5.5' },
        { tag: 'path', d: 'M12 10.6L16.4 6v3.6L12 12.6Z', fill: 'currentColor', fillOpacity: 0.22 },
        { tag: 'path', d: 'M12 11.4L7.8 7.4v3.4L12 13.4Z', fill: 'currentColor', fillOpacity: 0.22 },
      ];

    case 'signal':
      return [
        HEX_FRAME,
        { tag: 'path', d: 'M8.5 8.5L6.5 12l2 3.5' },
        { tag: 'path', d: 'M15.5 8.5l2 3.5-2 3.5' },
        { tag: 'path', d: 'M10.5 10.2l-.9 1.8.9 1.8' },
        { tag: 'path', d: 'M13.5 10.2l.9 1.8-.9 1.8' },
        { tag: 'circle', cx: 12, cy: 12, r: 0.95, fill: 'currentColor', stroke: 'none' },
      ];

    case 'flame':
      return [
        HEX_FRAME,
        {
          tag: 'path',
          d: 'M12 6.5c2.2 2.4 3.6 4.4 3.6 6.7a3.6 3.6 0 1 1-7.2 0c0-1.5.7-2.8 1.6-3.9l.8 1.5c.6-1.5 1-2.8 1.2-4.3Z',
        },
        { tag: 'path', d: 'M12 12.2v4.3' },
      ];

    case 'forge':
      return [
        HEX_FRAME,
        { tag: 'path', d: 'M6.8 16.8h10.4' },
        { tag: 'path', d: 'M8.5 16.8v-2.6c0-1.9 1.5-3.4 3.5-3.4s3.5 1.5 3.5 3.4v2.6' },
        { tag: 'path', d: 'M12 6c1.9 1.6 3.2 3.4 3.2 5.4H8.8C8.8 9.4 10.1 7.6 12 6Z' },
      ];

    case 'archive':
      return [
        HEX_FRAME,
        { tag: 'path', d: 'M6.8 8.3L18.2 12 6.8 15.7l2-3.7Z' },
        { tag: 'path', d: 'M8.8 12h5.2' },
      ];

    case 'eleuthia':
      return [
        HEX_FRAME,
        { tag: 'circle', cx: 9.6, cy: 9.2, r: 2.05 },
        { tag: 'path', d: 'M11.1 10.7c2.3.9 3.8 2.4 3.6 4.4-.2 1.7-1.6 2.5-3.3 2.1-1.7-.4-3-1.9-3-3.6' },
        { tag: 'path', d: 'M13.6 12.8l2-1.4' },
      ];

    case 'hades':
      return [
        HEX_FRAME,
        { tag: 'path', d: 'M8.8 16.7a5.2 5.2 0 1 1 6.4 0' },
        { tag: 'circle', cx: 12, cy: 10.7, r: 2.1 },
        { tag: 'path', d: 'M12 12.9v5.3' },
        { tag: 'path', d: 'M10.2 18.2h3.6' },
      ];

    case 'zero_dawn':
      return [
        { tag: 'polygon', points: '12,2.5 21,18.5 3,18.5' },
        { tag: 'circle', cx: 12, cy: 13.2, r: 3.4 },
        { tag: 'path', d: 'M12 2.5v7.3' },
        { tag: 'path', d: 'M6.8 18.5l2.7-3.4' },
        { tag: 'path', d: 'M17.2 18.5l-2.7-3.4' },
      ];

    case 'orbit':
      return [
        { tag: 'ellipse', cx: 12, cy: 12, rx: 9.5, ry: 3.8, transform: 'rotate(30 12 12)' },
        { tag: 'ellipse', cx: 12, cy: 12, rx: 9.5, ry: 3.8, transform: 'rotate(-30 12 12)' },
        { tag: 'ellipse', cx: 12, cy: 12, rx: 9.5, ry: 3.8, transform: 'rotate(90 12 12)' },
        { tag: 'circle', cx: 12, cy: 12, r: 1.8, fill: 'currentColor', stroke: 'none' },
      ];

    case 'cyberhex':
      return [
        HEX_FRAME,
        { tag: 'polygon', points: '12,6.2 16.8,14.8 7.2,14.8' },
        { tag: 'circle', cx: 12, cy: 12.2, r: 1.4 },
      ];

    case 'wave':
      return [
        HEX_FRAME,
        { tag: 'path', d: 'M5.6 14.3c1.6-3.1 4.2-4.6 6.8-4 1.8.4 2.2 2.1.7 2.5-1.1.3-1.4-1-.6-1.4' },
        { tag: 'path', d: 'M5.8 16.2c2.1-.9 4.1-.9 6.2 0s4.1.9 6.2 0' },
      ];

    case 'peak':
      return [
        HEX_FRAME,
        { tag: 'path', d: 'M5.6 15.6h12.8' },
        { tag: 'path', d: 'M6.5 13.2c1.1-2.1 3.4-2.4 4.8-1.3 1.1-2 4.1-1.9 5.3.7.7.1 1.4.3 1.8.6' },
        { tag: 'path', d: 'M8.5 8.5h7' },
      ];

    case 'flora':
      return [
        HEX_FRAME,
        { tag: 'path', d: 'M12 18V6.4' },
        { tag: 'path', d: 'M7 16.2h10v-3.4l-2.3-1.6v-2L12 7.2 9.3 9.2v2L7 12.8Z' },
      ];

    case 'paw':
      return [
        HEX_FRAME,
        { tag: 'circle', cx: 8.2, cy: 10.2, r: 1.1 },
        { tag: 'circle', cx: 10.6, cy: 8.1, r: 1.1 },
        { tag: 'circle', cx: 13.4, cy: 8.1, r: 1.1 },
        { tag: 'circle', cx: 15.8, cy: 10.2, r: 1.1 },
        {
          tag: 'path',
          d: 'M8.8 15.5c0-2.1 1.4-3.4 3.2-3.4s3.2 1.3 3.2 3.4c0 1.1-1.3 1.5-3.2 1.5s-3.2-.4-3.2-1.5Z',
        },
      ];

    case 'benzene':
      return [
        { tag: 'polygon', points: '12,2.6 20.1,7.3 20.1,16.7 12,21.4 3.9,16.7 3.9,7.3' },
        { tag: 'circle', cx: 12, cy: 12, r: 4.3 },
        { tag: 'path', d: 'M12 2.6V1' },
        { tag: 'path', d: 'M20.1 7.3l1.4-.8' },
        { tag: 'path', d: 'M3.9 16.7l-1.4.8' },
      ];

    case 'dna':
      return [
        { tag: 'path', d: 'M7.5 3.5c0 4.5 9 4.5 9 8.5s-9 4-9 8.5' },
        { tag: 'path', d: 'M16.5 3.5c0 4.5-9 4.5-9 8.5s9 4 9 8.5' },
        { tag: 'path', d: 'M8.5 6.2h7' },
        { tag: 'path', d: 'M8.5 17.8h7' },
        { tag: 'path', d: 'M10 12h4' },
      ];

    case 'crystal':
      return [
        { tag: 'polygon', points: '12,2.2 18.5,8.2 15.8,20.8 8.2,20.8 5.5,8.2' },
        { tag: 'path', d: 'M5.5 8.2h13' },
        { tag: 'path', d: 'M12 2.2v18.6' },
        { tag: 'path', d: 'M8.8 8.2L12 20.8l3.2-12.6' },
      ];

    case 'isotope':
      return [
        { tag: 'polygon', points: '12,2.5 20.2,7.25 20.2,16.75 12,21.5 3.8,16.75 3.8,7.25' },
        { tag: 'circle', cx: 12, cy: 12, r: 2.1 },
        { tag: 'circle', cx: 12, cy: 6.4, r: 1.1, fill: 'currentColor', stroke: 'none' },
        { tag: 'circle', cx: 17.2, cy: 15, r: 1.1, fill: 'currentColor', stroke: 'none' },
        { tag: 'circle', cx: 6.8, cy: 15, r: 1.1, fill: 'currentColor', stroke: 'none' },
      ];

    case 'beaker':
      return [
        { tag: 'path', d: 'M9 3h6' },
        { tag: 'path', d: 'M10 3v5.2l-5.2 9.4A2 2 0 0 0 6.5 20.5h11a2 2 0 0 0 1.7-2.9L14 8.2V3' },
        { tag: 'path', d: 'M6.8 14.5h10.4' },
        { tag: 'circle', cx: 10.5, cy: 17.2, r: 0.9, fill: 'currentColor', stroke: 'none' },
        { tag: 'circle', cx: 14, cy: 16.5, r: 0.7, fill: 'currentColor', stroke: 'none' },
      ];

    case 'hydrogen':
      return [
        { tag: 'circle', cx: 12, cy: 12, r: 9.2, strokeDasharray: '38 6' },
        { tag: 'circle', cx: 18.6, cy: 5.6, r: 1.4, fill: 'currentColor', stroke: 'none' },
        { tag: 'path', d: 'M9.2 8.2v7.6' },
        { tag: 'path', d: 'M14.8 8.2v7.6' },
        { tag: 'path', d: 'M9.2 12h5.6' },
      ];

    case 'uranium':
      return [
        { tag: 'circle', cx: 12, cy: 12, r: 9.4 },
        { tag: 'circle', cx: 12, cy: 12, r: 1.6, fill: 'currentColor', stroke: 'none' },
        { tag: 'path', d: 'M10.4 9.2L7.5 4.5a8 8 0 0 0-3 6.2h5.4c.1-.6.3-1.1.5-1.5Z' },
        { tag: 'path', d: 'M13.6 9.2L16.5 4.5a8 8 0 0 1 3 6.2h-5.4c-.1-.6-.3-1.1-.5-1.5Z' },
        { tag: 'path', d: 'M10.2 14.6L7.4 19.3a8.2 8.2 0 0 0 9.2 0l-2.8-4.7c-.5.3-1.2.4-1.8.4s-1.3-.1-1.8-.4Z' },
      ];

    case 'oxygen':
      return [
        { tag: 'circle', cx: 7, cy: 12, r: 4.1 },
        { tag: 'circle', cx: 17, cy: 12, r: 4.1 },
        { tag: 'path', d: 'M11.1 10.6h1.8' },
        { tag: 'path', d: 'M11.1 13.4h1.8' },
        { tag: 'circle', cx: 7, cy: 12, r: 1.2, fill: 'currentColor', stroke: 'none' },
        { tag: 'circle', cx: 17, cy: 12, r: 1.2, fill: 'currentColor', stroke: 'none' },
      ];

    case 'carbon':
      return [
        { tag: 'polygon', points: '12,2.4 20.3,7.2 20.3,16.8 12,21.6 3.7,16.8 3.7,7.2' },
        { tag: 'circle', cx: 12, cy: 12, r: 2.1, fill: 'currentColor', stroke: 'none' },
        { tag: 'path', d: 'M12 9.9V4.8' },
        { tag: 'path', d: 'M10.2 13.1L6 15.6' },
        { tag: 'path', d: 'M13.8 13.1L18 15.6' },
        { tag: 'circle', cx: 12, cy: 4.8, r: 1.1 },
        { tag: 'circle', cx: 6, cy: 15.6, r: 1.1 },
        { tag: 'circle', cx: 18, cy: 15.6, r: 1.1 },
      ];

    case 'gold':
      return [
        HEX_FRAME,
        { tag: 'circle', cx: 12, cy: 12, r: 4.8 },
        { tag: 'circle', cx: 12, cy: 12, r: 1.4, fill: 'currentColor', stroke: 'none' },
        { tag: 'path', d: 'M12 4.8v1.6' },
        { tag: 'path', d: 'M12 17.6v1.6' },
      ];

    case 'puzzle':
      return [
        {
          tag: 'path',
          d: 'M19.5 11.2a2.2 2.2 0 0 1 0 4.4V19a1 1 0 0 1-1 1h-3.6a2.2 2.2 0 0 0-4.4 0H6.8a1 1 0 0 1-1-1v-3.6a2.2 2.2 0 0 1 0-4.4V7.4a1 1 0 0 1 1-1h3.6a2.2 2.2 0 0 1 4.4 0h3.7a1 1 0 0 1 1 1v3.8Z',
        },
      ];

    case 'puzzle_duo':
      return [
        { tag: 'path', d: 'M4 5.5a1.5 1.5 0 0 1 1.5-1.5H11v3.2a1.7 1.7 0 0 1 0 3.4V13H4V5.5Z' },
        { tag: 'path', d: 'M13 11h7v7.5a1.5 1.5 0 0 1-1.5 1.5H13v-2.8a1.7 1.7 0 0 1 0-3.4V11Z' },
        { tag: 'path', d: 'M4 15.2h5.2V20H5.5A1.5 1.5 0 0 1 4 18.5v-3.3Z' },
      ];

    case 'tangram':
      return [
        { tag: 'rect', x: 3.5, y: 3.5, width: 17, height: 17, rx: 1.5 },
        { tag: 'path', d: 'M3.5 3.5L20.5 20.5' },
        { tag: 'path', d: 'M20.5 3.5L12 12' },
        { tag: 'path', d: 'M12 12v8.5' },
        { tag: 'path', d: 'M3.5 12h8.5' },
      ];

    case 'smile':
      return [
        { tag: 'circle', cx: 12, cy: 12, r: 9.3 },
        { tag: 'circle', cx: 8.8, cy: 9.8, r: 1.15, fill: 'currentColor', stroke: 'none' },
        { tag: 'circle', cx: 15.2, cy: 9.8, r: 1.15, fill: 'currentColor', stroke: 'none' },
        { tag: 'path', d: 'M8.1 14.3a4.6 4.6 0 0 0 7.8 0' },
      ];

    case 'wink':
      return [
        { tag: 'circle', cx: 12, cy: 12, r: 9.3 },
        { tag: 'circle', cx: 8.7, cy: 9.9, r: 1.15, fill: 'currentColor', stroke: 'none' },
        { tag: 'path', d: 'M13.8 10.1c.6-1 2.2-1 2.8 0' },
        { tag: 'path', d: 'M8.1 14.2a4.6 4.6 0 0 0 7.9.2' },
      ];

    case 'cool':
      return [
        { tag: 'circle', cx: 12, cy: 12, r: 9.3 },
        { tag: 'rect', x: 5.4, y: 8.2, width: 5.3, height: 3.6, rx: 1 },
        { tag: 'rect', x: 13.3, y: 8.2, width: 5.3, height: 3.6, rx: 1 },
        { tag: 'path', d: 'M10.7 9.6h2.6' },
        { tag: 'path', d: 'M8.6 15.1c1.3 1.2 4.6 1.2 6.8-.3' },
      ];

    case 'person':
      return [
        { tag: 'circle', cx: 12, cy: 7.6, r: 3.6 },
        { tag: 'path', d: 'M4.8 19.6a7.2 7.2 0 0 1 14.4 0' },
      ];

    case 'brain':
      return [
        {
          tag: 'path',
          d: 'M12 4.5a3.5 3.5 0 0 0-3.5 3.5c-1.8.4-3.2 2-3.2 4a3.8 3.8 0 0 0 1.3 2.9 3.2 3.2 0 0 0 3.2 4.3h2.2V4.5Z',
        },
        {
          tag: 'path',
          d: 'M12 4.5a3.5 3.5 0 0 1 3.5 3.5c1.8.4 3.2 2 3.2 4a3.8 3.8 0 0 1-1.3 2.9 3.2 3.2 0 0 1-3.2 4.3H12V4.5Z',
        },
        { tag: 'path', d: 'M8.6 10.6c1 .4 1.6 1.1 1.6 2.1' },
        { tag: 'path', d: 'M15.4 10.6c-1 .4-1.6 1.1-1.6 2.1' },
      ];

    default:
      return [];
  }
}

export function renderVaultIconSvgMarkup(icon: VaultIconId): string {
  const primitives = getVaultIconPrimitives(icon);
  return primitives
    .map((p) => {
      switch (p.tag) {
        case 'path':
          return `<path d="${p.d}"${p.fill ? ` fill="${p.fill}"` : ''}${
            p.fillOpacity !== undefined ? ` fill-opacity="${p.fillOpacity}"` : ''
          }${p.strokeOpacity !== undefined ? ` stroke-opacity="${p.strokeOpacity}"` : ''} />`;
        case 'circle':
          return `<circle cx="${p.cx}" cy="${p.cy}" r="${p.r}"${p.fill ? ` fill="${p.fill}"` : ''}${
            p.stroke ? ` stroke="${p.stroke}"` : ''
          }${p.strokeDasharray ? ` stroke-dasharray="${p.strokeDasharray}"` : ''} />`;
        case 'polygon':
          return `<polygon points="${p.points}" />`;
        case 'rect':
          return `<rect x="${p.x}" y="${p.y}" width="${p.width}" height="${p.height}"${
            p.rx !== undefined ? ` rx="${p.rx}"` : ''
          } />`;
        case 'ellipse':
          return `<ellipse cx="${p.cx}" cy="${p.cy}" rx="${p.rx}" ry="${p.ry}"${
            p.transform ? ` transform="${p.transform}"` : ''
          } />`;
      }
    })
    .join('');
}
