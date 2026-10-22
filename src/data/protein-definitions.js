const definitions = {
  '1UBI': {
    model: 1,
    primaryChains: ['A'],
    contextChains: [],
    representativeChain: 'A',
    expectedResolvedResidues: 76,
    randomSeed: 1081,
  },
  '1EJG': {
    model: 1,
    primaryChains: ['A'],
    contextChains: [],
    representativeChain: 'A',
    expectedResolvedResidues: 46,
    randomSeed: 1547,
  },
  '1LCD': {
    model: 1,
    primaryChains: ['A'],
    contextChains: ['B', 'C'],
    representativeChain: 'A',
    expectedResolvedResidues: 51,
    randomSeed: 1643,
  },
  '1A8O': {
    model: 1,
    primaryChains: ['A'],
    contextChains: [],
    representativeChain: 'A',
    expectedResolvedResidues: 70,
    randomSeed: 1808,
  },
  '3AID': {
    model: 1,
    primaryChains: ['A', 'B'],
    contextChains: [],
    representativeChain: 'A',
    expectedResolvedResidues: 198,
    randomSeed: 3243,
  },
  '1AKE': {
    model: 1,
    primaryChains: ['A'],
    contextChains: [],
    representativeChain: 'A',
    expectedResolvedResidues: 214,
    randomSeed: 1255,
  },
  '3MHT': {
    model: 1,
    primaryChains: ['A'],
    contextChains: ['C', 'D'],
    representativeChain: 'A',
    expectedResolvedResidues: 327,
    randomSeed: 3648,
  },
  '1PWC': {
    model: 1,
    primaryChains: ['A'],
    contextChains: [],
    representativeChain: 'A',
    expectedResolvedResidues: 345,
    sourceSequenceLength: 349,
    randomSeed: 1973,
  },
  '3ENL': {
    model: 1,
    primaryChains: ['A'],
    contextChains: [],
    representativeChain: 'A',
    expectedResolvedResidues: 436,
    randomSeed: 3356,
  },
  '2BEG': {
    model: 1,
    primaryChains: ['A', 'B', 'C', 'D', 'E'],
    contextChains: [],
    representativeChain: 'A',
    expectedResolvedResidues: 130,
    randomSeed: 2216,
  },
};

export const proteinDefinitions = Object.freeze(Object.fromEntries(
  Object.entries(definitions).map(([pdbId, definition]) => [
    pdbId,
    Object.freeze({ pdbId, ...definition }),
  ]),
));

export function proteinDefinition(pdbId) {
  return proteinDefinitions[pdbId] ?? null;
}
