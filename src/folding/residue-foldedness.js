import { aminoAcidInfo } from '../structure/residue-data.js';
import { foldPathwayFor } from './fold-pathway.js';

const EARLY_SECONDARY = new Set(['H', 'E', 'G', 'I']);

function clamp01(value) {
  return Math.max(0, Math.min(1, value));
}

function smoothstep(edge0, edge1, value) {
  const position = clamp01((value - edge0) / Math.max(1e-6, edge1 - edge0));
  return position * position * (3 - 2 * position);
}

function stableFraction(text) {
  let hash = 2166136261;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0) / 4294967295;
}

function segmentKeys(residues) {
  let segment = 0;
  return residues.map((residue, index) => {
    const previous = residues[index - 1];
    if (previous && (
      previous.chainId !== residue.chainId
      || previous.secondary !== residue.secondary
      || residue.resSeq > previous.resSeq + 1
    )) segment += 1;
    return `${residue.chainId}:${residue.secondary}:${segment}`;
  });
}

/**
 * Per-residue foldedness 0–1 for the sequence strip. With coordinates it comes
 * from the same folding pathway that moves the 3D model, so the strip and the
 * structure always agree. Sequence-only proteins (no 3D model) fall back to a
 * deterministic order: secondary-structure regions, then hydrophobic residues,
 * then the rest.
 */
export function estimateResidueFoldedness(structure, progress) {
  const residues = structure?.residues ?? [];
  const fraction = clamp01(progress / 100);
  const pathway = residues.some((residue) => residue.ca) ? foldPathwayFor(structure) : null;
  if (pathway?.count) {
    const values = pathway.foldednessAt(fraction);
    const foldedness = new Map(residues.map((residue) => [residue.key, fraction >= 1 ? 1 : fraction <= 0 ? 0 : fraction]));
    pathway.residues.forEach((residue, index) => foldedness.set(residue.key, values[index]));
    return foldedness;
  }

  const keys = segmentKeys(residues);
  const foldedness = new Map();

  residues.forEach((residue, index) => {
    const phase = stableFraction(keys[index]);
    const isSecondary = EARLY_SECONDARY.has(residue.secondary);
    const isHydrophobic = aminoAcidInfo(residue.oneLetter).chemistry === 'Hydrophobic';
    let threshold;

    if (isSecondary) threshold = 0.07 + phase * 0.28;
    else if (isHydrophobic) threshold = 0.27 + phase * 0.30;
    else threshold = 0.48 + phase * 0.34;

    const localOffset = (stableFraction(residue.key) - 0.5) * 0.055;
    const value = fraction >= 1
      ? 1
      : fraction <= 0
        ? 0
        : smoothstep(threshold + localOffset - 0.075, threshold + localOffset + 0.075, fraction);
    foldedness.set(residue.key, value);
  });

  return foldedness;
}

export function foldednessForDisplayResidue(sequenceView, foldedness, residueKey) {
  if (!sequenceView?.isHomomer) return foldedness.get(residueKey) ?? 0;
  const displayResidue = sequenceView.displayResidues.find((residue) => residue.key === residueKey);
  if (!displayResidue) return 0;
  const matchingValues = [];
  sequenceView.sourceKeyToDisplayKey.forEach((displayKey, sourceKey) => {
    if (displayKey === residueKey) matchingValues.push(foldedness.get(sourceKey) ?? 0);
  });
  return matchingValues.length
    ? matchingValues.reduce((sum, value) => sum + value, 0) / matchingValues.length
    : foldedness.get(residueKey) ?? 0;
}
