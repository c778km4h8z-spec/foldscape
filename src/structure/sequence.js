function groupByChain(residues) {
  const groups = [];
  const byChain = new Map();
  residues.forEach((residue) => {
    if (!byChain.has(residue.chainId)) {
      const group = { chainId: residue.chainId, residues: [] };
      byChain.set(residue.chainId, group);
      groups.push(group);
    }
    byChain.get(residue.chainId).residues.push(residue);
  });
  return groups;
}

function sequenceOf(group) {
  return group.residues.map(({ oneLetter }) => oneLetter).join('');
}

export function createSequenceView(structure) {
  const chainGroups = groupByChain(structure?.residues ?? []);
  const referenceSequence = chainGroups.length ? sequenceOf(chainGroups[0]) : '';
  const isHomomer = chainGroups.length > 1
    && chainGroups.every((group) => sequenceOf(group) === referenceSequence);
  const displayResidues = isHomomer ? chainGroups[0].residues : (structure?.residues ?? []);
  const sourceKeyToDisplayKey = new Map();

  if (isHomomer) {
    chainGroups.forEach((group) => {
      group.residues.forEach((residue, index) => {
        sourceKeyToDisplayKey.set(residue.key, displayResidues[index]?.key ?? residue.key);
      });
    });
  } else {
    displayResidues.forEach((residue) => sourceKeyToDisplayKey.set(residue.key, residue.key));
  }

  return {
    displayResidues,
    sourceKeyToDisplayKey,
    assemblyResidueCount: structure?.residues?.length ?? 0,
    representativeChain: isHomomer ? chainGroups[0]?.chainId ?? null : null,
    isHomomer,
  };
}

export function displayKeyForResidue(sequenceView, residueKey) {
  return sequenceView?.sourceKeyToDisplayKey?.get(residueKey) ?? residueKey ?? null;
}

export function isSequenceGap(previous, current) {
  if (!previous) return false;
  if (previous.chainId !== current.chainId) return true;
  return current.resSeq > previous.resSeq + 1;
}
