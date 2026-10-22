const AMINO_ACIDS = {
  A: { name: 'Alanine', chemistry: 'Hydrophobic', colour: '#f67650' },
  R: { name: 'Arginine', chemistry: 'Positively charged', colour: '#8b65df' },
  N: { name: 'Asparagine', chemistry: 'Polar', colour: '#35bea7' },
  D: { name: 'Aspartate', chemistry: 'Negatively charged', colour: '#ef5f63' },
  C: { name: 'Cysteine', chemistry: 'Polar', colour: '#35bea7' },
  Q: { name: 'Glutamine', chemistry: 'Polar', colour: '#35bea7' },
  E: { name: 'Glutamate', chemistry: 'Negatively charged', colour: '#ef5f63' },
  G: { name: 'Glycine', chemistry: 'Flexible', colour: '#4d82ef' },
  H: { name: 'Histidine', chemistry: 'Positively charged', colour: '#8b65df' },
  I: { name: 'Isoleucine', chemistry: 'Hydrophobic', colour: '#f67650' },
  L: { name: 'Leucine', chemistry: 'Hydrophobic', colour: '#f67650' },
  K: { name: 'Lysine', chemistry: 'Positively charged', colour: '#8b65df' },
  M: { name: 'Methionine', chemistry: 'Hydrophobic', colour: '#f67650' },
  F: { name: 'Phenylalanine', chemistry: 'Hydrophobic', colour: '#f67650' },
  P: { name: 'Proline', chemistry: 'Rigid', colour: '#f39a36' },
  S: { name: 'Serine', chemistry: 'Polar', colour: '#35bea7' },
  T: { name: 'Threonine', chemistry: 'Polar', colour: '#35bea7' },
  W: { name: 'Tryptophan', chemistry: 'Hydrophobic', colour: '#f67650' },
  Y: { name: 'Tyrosine', chemistry: 'Polar aromatic', colour: '#35bea7' },
  V: { name: 'Valine', chemistry: 'Hydrophobic', colour: '#f67650' },
  U: { name: 'Selenocysteine', chemistry: 'Polar', colour: '#35bea7' },
  X: { name: 'Unknown residue', chemistry: 'Unknown', colour: '#9c978f' },
};

const SECONDARY_LABELS = {
  H: 'α-Helix',
  E: 'β-Sheet',
  G: '3₁₀-Helix',
  I: 'π-Helix',
  C: 'Loop',
};

export function aminoAcidInfo(oneLetter) {
  return AMINO_ACIDS[oneLetter] ?? AMINO_ACIDS.X;
}

export function secondaryLabel(type) {
  return SECONDARY_LABELS[type] ?? SECONDARY_LABELS.C;
}

export function residueCode(residue) {
  return `${residue.oneLetter}${residue.resSeq}${residue.insertionCode || ''}`;
}

export function residueByKey(structure, residueKey) {
  return structure?.residues?.find((residue) => residue.key === residueKey) ?? null;
}
