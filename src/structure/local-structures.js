import capsidPdb from '../../data/1A8O.pdb?raw';
import adenylateKinasePdb from '../../data/1AKE.pdb?raw';
import crambinPdb from '../../data/1EJG.pdb?raw';
import lacRepressorPdb from '../../data/1LCD.pdb?raw';
import transpeptidasePdb from '../../data/1PWC.pdb?raw';
import ubiquitinPdb from '../../data/1UBI.pdb?raw';
import amyloidPdb from '../../data/2BEG.pdb?raw';
import proteasePdb from '../../data/3AID.pdb?raw';
import enolasePdb from '../../data/3ENL.pdb?raw';
import methyltransferasePdb from '../../data/3MHT.pdb?raw';
import { proteinDefinition } from '../data/protein-definitions.js';
import { isProteinResidueName, parsePdb, selectResidues } from './pdb.js';

const pdbSources = new Map([
  ['1UBI', ubiquitinPdb],
  ['1EJG', crambinPdb],
  ['1LCD', lacRepressorPdb],
  ['1A8O', capsidPdb],
  ['3AID', proteasePdb],
  ['1AKE', adenylateKinasePdb],
  ['3MHT', methyltransferasePdb],
  ['1PWC', transpeptidasePdb],
  ['3ENL', enolasePdb],
  ['2BEG', amyloidPdb],
]);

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
