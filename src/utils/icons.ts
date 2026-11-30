import type { VaultIconId } from '../types';

export type VaultIconCategory =
  | 'Default'
  | 'Zero Dawn AI'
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

  // Project Zero Dawn Governing AI & All 9 Subordinate Functions
  { id: 'gaia', label: 'GAIA', category: 'Zero Dawn AI', hint: 'Governing AI — Earth & rising sprout emblem' },
  { id: 'signal', label: 'MINERVA', category: 'Zero Dawn AI', hint: 'Code-breaking signal tower inside hex' },
  { id: 'forge', label: 'HEPHAESTUS', category: 'Zero Dawn AI', hint: 'Forge cauldron flame spire inside hex' },
  { id: 'peak', label: 'AETHER', category: 'Zero Dawn AI', hint: 'Atmosphere & horizon cloud layers inside hex' },
  { id: 'wave', label: 'POSEIDON', category: 'Zero Dawn AI', hint: 'Oceanic cresting tide wave inside hex' },
  { id: 'flora', label: 'DEMETER', category: 'Zero Dawn AI', hint: 'Flora & stepped forest canopy inside hex' },
  { id: 'paw', label: 'ARTEMIS', category: 'Zero Dawn AI', hint: 'Wildlife fauna paw print inside hex' },
  { id: 'eleuthia', label: 'ELEUTHIA', category: 'Zero Dawn AI', hint: 'Human cradle & cloning nursery inside hex' },
  { id: 'archive', label: 'APOLLO', category: 'Zero Dawn AI', hint: 'Knowledge & forward spearhead inside hex' },
  { id: 'hades', label: 'HADES', category: 'Zero Dawn AI', hint: 'Extinction failsafe core ring inside hex' },
  { id: 'zero_dawn', label: 'Zero Dawn', category: 'Zero Dawn AI', hint: 'Project Zero Dawn delta prism crest' },

  // Horizon & Sci-Fi Tech
  { id: 'cyberhex', label: 'Focus Mesh', category: 'Horizon & Sci-Fi', hint: 'Triangulated Focus reticle hex' },
  { id: 'orbit', label: 'Quantum Orbit', category: 'Horizon & Sci-Fi', hint: 'Interlocking orbital rings' },
  { id: 'flame', label: 'Cauldron Core', category: 'Horizon & Sci-Fi', hint: 'Thermal Cauldron spark inside hex' },

  // Famous Chemical Elements & Molecular Geometry
  { id: 'hydrogen', label: 'Hydrogen (H)', category: 'Chemical Elements', hint: 'Element 1 single-electron shell' },
  { id: 'uranium', label: 'Uranium (U)', category: 'Chemical Elements', hint: 'Element 92 fissile trefoil core' },
  { id: 'oxygen', label: 'Oxygen (O2)', category: 'Chemical Elements', hint: 'Element 8 diatomic double bond' },
  { id: 'carbon', label: 'Carbon (C)', category: 'Chemical Elements', hint: 'Element 6 tetrahedral bond node' },
  { id: 'gold', label: 'Gold (Au)', category: 'Chemical Elements', hint: 'Element 79 solar alchemical crest' },
  { id: 'benzene', label: 'Benzene Ring', category: 'Chemical Elements', hint: 'Aromatic C6H6 hexagon ring' },
  { id: 'dna', label: 'DNA Helix', category: 'Chemical Elements', hint: 'Double-helix genetic strand' },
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
];

export const VAULT_ICON_CATEGORIES: VaultIconCategory[] = [
  'Default',
  'Zero Dawn AI',
  'Horizon & Sci-Fi',
  'Chemical Elements',
  'Puzzle & Logic',
  'Human & Emoji',
];

const VALID_ICON_SET = new Set<string>(VAULT_ICON_CATALOG.map((item) => item.id));

export function isValidVaultIconId(raw: unknown): raw is VaultIconId {
  return typeof raw === 'string' && VALID_ICON_SET.has(raw);
}

export function getVaultIconMeta(id?: VaultIconId | null): VaultIconMeta {
  if (!id) return VAULT_ICON_CATALOG[0];
  return VAULT_ICON_CATALOG.find((item) => item.id === id) ?? VAULT_ICON_CATALOG[0];
}
