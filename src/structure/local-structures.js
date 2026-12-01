import { proteinDefinition } from '../data/protein-definitions.js';
import { isProteinResidueName, parsePdb, selectResidues } from './pdb.js';
import { pdbSources } from './pdb-sources.js';

const structureCache = new Map();

export function hasLocalStructure(pdbId) {
  return pdbSources.has(pdbId);
}

function parseLocalStructure(pdbId, source) {
  const definition = proteinDefinition(pdbId);
  if (!definition) throw new Error(`Missing ProteinDefinition for ${pdbId}.`);

  const proteinRecords = parsePdb(source, {
    model: definition.model,
    chains: definition.primaryChains,
    includeProteinHetatm: true,
  });
  const structure = selectResidues(
    proteinRecords,
    (residue) => isProteinResidueName(residue.resName),
  );

  if (structure.residues.length !== definition.expectedResolvedResidues) {
    throw new Error(
      `${pdbId} resolved ${structure.residues.length} protein residues; expected ${definition.expectedResolvedResidues}.`,
    );
  }

  const allRecords = parsePdb(source, {
    model: definition.model,
    includeHetatm: true,
  });
  const relevantChains = new Set([...definition.primaryChains, ...definition.contextChains, '_']);
  const context = selectResidues(allRecords, (residue) => (
    definition.contextChains.includes(residue.chainId)
    || (
      residue.isHetatm
      && !isProteinResidueName(residue.resName)
      && relevantChains.has(residue.chainId)
    )
  ));

  return {
    ...structure,
    pdbId,
    definition,
    context,
    resolvedResidueCount: structure.residues.length,
  };
}

export function getLocalStructure(pdbId) {
  if (!pdbSources.has(pdbId)) return null;
  if (!structureCache.has(pdbId)) {
    structureCache.set(pdbId, parseLocalStructure(pdbId, pdbSources.get(pdbId)));
  }
  return structureCache.get(pdbId);
}

export function localStructureIds() {
  return [...pdbSources.keys()];
}
