import type { VaultIconId } from '../types';

export type VaultIconCategory =
  | 'Default'
  | 'Horizon & Sci-Fi'
  | 'Chemical Elements'
  | 'Puzzle & Logic'
  | 'Human & Emoji'
  | 'Nature';

export interface VaultIconMeta {
  id: VaultIconId;
  label: string;
  category: VaultIconCategory;
  hint: string;
}

export const VAULT_ICON_CATALOG: VaultIconMeta[] = [
  { id: 'default', label: 'Standard', category: 'Default', hint: 'Classic folder or note icon' },

  // Horizon Zero Dawn GAIA & Subordinate Functions inspired
  { id: 'gaia', label: 'GAIA Core', category: 'Horizon & Sci-Fi', hint: 'Circular horizon sprout emblem' },
  { id: 'signal', label: 'Minerva Signal', category: 'Horizon & Sci-Fi', hint: 'Broadcast tower brackets inside hex' },
  { id: 'flame', label: 'Hades Ember', category: 'Horizon & Sci-Fi', hint: 'Core flame spire inside hex' },
  { id: 'forge', label: 'Hephaestus Forge', category: 'Horizon & Sci-Fi', hint: 'Industrial anvil core inside hex' },
  { id: 'archive', label: 'Apollo Archive', category: 'Horizon & Sci-Fi', hint: 'Knowledge pillar inside hex' },
  { id: 'orbit', label: 'Quantum Orbit', category: 'Horizon & Sci-Fi', hint: 'Interlocking orbital rings' },
  { id: 'cyberhex', label: 'Focus Mesh', category: 'Horizon & Sci-Fi', hint: 'Triangulated Focus reticle hex' },

  // Famous Chemical Elements & Molecular Geometry
  { id: 'hydrogen', label: 'Hydrogen (H)', category: 'Chemical Elements', hint: 'Element 1 single-electron shell' },
  { id: 'uranium', label: 'Uranium (U)', category: 'Chemical Elements', hint: 'Element 92 fissile trefoil core' },
  { id: 'oxygen', label: 'Oxygen (O2)', category: 'Chemical Elements', hint: 'Element 8 diatomic double bond' },
  { id: 'carbon', label: 'Carbon (C)', category: 'Chemical Elements', hint: 'Element 6 tetrahedral bond node' },
  { id: 'gold', label: 'Gold (Au)', category: 'Chemical Elements', hint: 'Element 79 solar alchemical crest' },
  { id: 'benzene', label: 'Benzene Ring', category: 'Chemical Elements', hint: 'Aromatic C6H6 hexagon ring' },
  { id: 'dna', label: 'Eleuthia Helix', category: 'Chemical Elements', hint: 'Double-helix life strand' },
  { id: 'crystal', label: 'Crystal Lattice', category: 'Chemical Elements', hint: 'Faceted mineral crystal' },
  { id: 'isotope', label: 'Element Shell', category: 'Chemical Elements', hint: 'Atomic nucleus & hex shell' },
  { id: 'beaker', label: 'Synthesis Flask', category: 'Chemical Elements', hint: 'Laboratory reagent vessel' },

  // Puzzle Shapes & Geometric Logic
  { id: 'puzzle', label: 'Jigsaw Piece', category: 'Puzzle & Logic', hint: 'Interlocking puzzle tab tile' },
  { id: 'puzzle_duo', label: 'Puzzle Lock', category: 'Puzzle & Logic', hint: 'Paired interlocking blocks' },
  { id: 'tangram', label: 'Tangram Poly', category: 'Puzzle & Logic', hint: 'Modular geometric tangram square' },

  // Human & Emoji Expressions
  { id: 'smile', label: 'Happy Emoji', category: 'Human & Emoji', hint: 'Smiling expression badge' },
  { id: 'wink', label: 'Wink Emoji', category: 'Human & Emoji', hint: 'Playful winking face' },
  { id: 'cool', label: 'Cool Emoji', category: 'Human & Emoji', hint: 'Shades expression glyph' },
  { id: 'person', label: 'Human Profile', category: 'Human & Emoji', hint: 'Clean user/person silhouette' },
  { id: 'brain', label: 'Human Mind', category: 'Human & Emoji', hint: 'Neural hemispheres & insight' },

  // Nature & Biosphere
  { id: 'wave', label: 'Poseidon Wave', category: 'Nature', hint: 'Cresting ocean tide inside hex' },
  { id: 'peak', label: 'Aether Horizon', category: 'Nature', hint: 'Mountain ridge & sky inside hex' },
  { id: 'flora', label: 'Demeter Flora', category: 'Nature', hint: 'Botanical stem & leaf inside hex' },
  { id: 'paw', label: 'Artemis Fauna', category: 'Nature', hint: 'Wild track print inside hex' },
];

export const VAULT_ICON_CATEGORIES: VaultIconCategory[] = [
  'Default',
  'Horizon & Sci-Fi',
  'Chemical Elements',
  'Puzzle & Logic',
  'Human & Emoji',
  'Nature',
];

const VALID_ICON_SET = new Set<string>(VAULT_ICON_CATALOG.map((item) => item.id));

export function isValidVaultIconId(raw: unknown): raw is VaultIconId {
  return typeof raw === 'string' && VALID_ICON_SET.has(raw);
}

export function getVaultIconMeta(id?: VaultIconId | null): VaultIconMeta {
  if (!id) return VAULT_ICON_CATALOG[0];
  return VAULT_ICON_CATALOG.find((item) => item.id === id) ?? VAULT_ICON_CATALOG[0];
}
