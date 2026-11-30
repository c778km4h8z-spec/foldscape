export const SECONDARY_COLOURS = {
  H: '#ee1f2b',
  E: '#1749d2',
  G: '#f36f56',
  I: '#9866d8',
  C: '#07956f',
};

const CHEMISTRY = {
  hydrophobic: new Set(['A', 'V', 'I', 'L', 'M', 'F', 'W', 'Y']),
  polar: new Set(['S', 'T', 'N', 'Q', 'C']),
  charged: new Set(['D', 'E', 'K', 'R', 'H']),
};

const CHEMISTRY_COLOURS = { hydrophobic: '#f39a2f', polar: '#2fc4aa', charged: '#805be3', special: '#ee6166' };
const CHAIN_COLOURS = ['#3e7cf1', '#ef6b68', '#31b89f', '#a06bd7', '#ed9b34', '#5c87a8'];

export const ELEMENT_COLOURS = {
  H: '#f7f7f7', C: '#4c5665', N: '#315ee7', O: '#e83f43', S: '#f1bd2f',
  P: '#e47b2c', FE: '#b76539', MG: '#56ba72', ZN: '#8b79b8', CL: '#56b957',
};

export const VDW_RADII = {
  H: 1.2, C: 1.7, N: 1.55, O: 1.52, F: 1.47, P: 1.8, S: 1.8,
  CL: 1.75, BR: 1.85, I: 1.98, FE: 1.8, MG: 1.73, ZN: 1.39,
};

function chemistryClass(oneLetter) {
  if (CHEMISTRY.hydrophobic.has(oneLetter)) return 'hydrophobic';
  if (CHEMISTRY.polar.has(oneLetter)) return 'polar';
  if (CHEMISTRY.charged.has(oneLetter)) return 'charged';
  return 'special';
}

function bFactorColour(value, minimum, maximum) {
  const range = Math.max(1e-6, maximum - minimum);
  const t = Math.max(0, Math.min(1, (value - minimum) / range));
  if (t < 0.5) {
    const local = t * 2;
    return `rgb(${Math.round(62 + 193 * local)}, ${Math.round(124 + 131 * local)}, 255)`;
  }
  const local = (t - 0.5) * 2;
  return `rgb(255, ${Math.round(255 - 174 * local)}, ${Math.round(255 - 174 * local)})`;
}

export function residueColour(residue, mode, context = {}) {
  if (mode === 'chemistry') return CHEMISTRY_COLOURS[chemistryClass(residue.oneLetter)];
  if (mode === 'chain') {
    const index = context.chains?.indexOf(residue.chainId) ?? 0;
    return CHAIN_COLOURS[Math.max(0, index) % CHAIN_COLOURS.length];
  }
  if (mode === 'bfactor') {
    const value = residue.ca?.bFactor ?? residue.atoms[0]?.bFactor ?? 0;
    return bFactorColour(value, context.bFactorMin ?? 0, context.bFactorMax ?? 100);
  }
  return SECONDARY_COLOURS[residue.secondary] || SECONDARY_COLOURS.C;
}

export function atomColour(atom, structure, mode) {
  if (mode === 'element') return ELEMENT_COLOURS[atom.element] || '#b6bbc2';
  const residue = structure.residues[atom.residueIndex];
  return residueColour(residue, mode, colourContext(structure));
}

// B-factors and chains never change while a structure is shown (folding only
// moves atoms), so the context is computed once per structure. atomColour
// used to rebuild it for every atom, which made atom and surface views
// quadratic in the atom count.
const contextCache = new WeakMap();

export function colourContext(structure) {
  if (structure && typeof structure === 'object') {
    const cached = contextCache.get(structure);
    if (cached && cached.atoms === structure.atoms) return cached.context;
    const context = computeColourContext(structure);
    contextCache.set(structure, { atoms: structure.atoms, context });
    return context;
  }
  return computeColourContext(structure);
}

function computeColourContext(structure) {
  const bFactors = structure.atoms.map(({ bFactor }) => bFactor).filter(Number.isFinite);
  return {
    chains: structure.chains,
    bFactorMin: bFactors.length ? Math.min(...bFactors) : 0,
    bFactorMax: bFactors.length ? Math.max(...bFactors) : 100,
  };
}
