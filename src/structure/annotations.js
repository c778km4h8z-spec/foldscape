import { aminoAcidInfo, secondaryLabel } from './residue-data.js';

const HYDROPHOBIC = new Set(['A', 'V', 'I', 'L', 'M', 'F', 'W', 'Y']);

function runsMatching(residues, predicate) {
  const runs = [];
  let current = [];
  residues.forEach((residue) => {
    const previous = current.at(-1);
    const contiguous = previous
      && previous.chainId === residue.chainId
      && residue.resSeq <= previous.resSeq + 1;
    if (!predicate(residue) || (current.length && !contiguous)) {
      if (current.length) runs.push(current);
      current = [];
    }
    if (predicate(residue)) current.push(residue);
  });
  if (current.length) runs.push(current);
  return runs;
}

function longestRun(residues, predicate) {
  return runsMatching(residues, predicate)
    .sort((first, second) => second.length - first.length)[0] ?? null;
}

function centreResidue(run) {
  return run?.[Math.floor(run.length / 2)] ?? null;
}

function rangeText(run) {
  if (!run?.length) return '';
  const first = run[0];
  const last = run.at(-1);
  const range = first.resSeq === last.resSeq ? `${first.resSeq}` : `${first.resSeq}–${last.resSeq}`;
  return `Residues ${range} · Chain ${first.chainId}.`;
}

function closestHydrophobicResidue(structure) {
  const { center } = structure.bounds;
  return structure.residues
    .filter((residue) => residue.ca && HYDROPHOBIC.has(residue.oneLetter))
    .sort((first, second) => {
      const firstDistance = Math.hypot(first.ca.x - center.x, first.ca.y - center.y, first.ca.z - center.z);
      const secondDistance = Math.hypot(second.ca.x - center.x, second.ca.y - center.y, second.ca.z - center.z);
      return firstDistance - secondDistance;
    })[0] ?? null;
}

export function createAnnotationAnchors(structure) {
  if (!structure?.residues?.length) return {};
  const betaRun = longestRun(structure.residues, (residue) => residue.secondary === 'E');
  const loopRun = longestRun(structure.residues, (residue) => residue.secondary === 'C');
  const helixRun = longestRun(structure.residues, (residue) => ['H', 'G', 'I'].includes(residue.secondary));
  const coreResidue = closestHydrophobicResidue(structure);
  const betaResidue = centreResidue(betaRun);
  const loopResidue = centreResidue(loopRun);
  const helixResidue = centreResidue(helixRun);

  return {
    beta: betaResidue ? {
      residueKey: betaResidue.key,
      title: 'Beta sheet',
      description: `${rangeText(betaRun)} Extended strands align and hydrogen-bond side by side.`,
    } : null,
    loop: loopResidue ? {
      residueKey: loopResidue.key,
      title: 'Flexible loop',
      description: `${rangeText(loopRun)} This flexible connector often supports protein motion.`,
    } : null,
    core: coreResidue ? {
      residueKey: coreResidue.key,
      title: 'Hydrophobic core',
      description: `${aminoAcidInfo(coreResidue.oneLetter).name} ${coreResidue.resSeq} · Chain ${coreResidue.chainId} is packed close to the structure centre.`,
    } : null,
    helix: helixResidue ? {
      residueKey: helixResidue.key,
      title: secondaryLabel(helixResidue.secondary),
      description: `${rangeText(helixRun)} The backbone forms a hydrogen-bonded helical segment.`,
    } : null,
  };
}
