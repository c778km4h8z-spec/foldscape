/**
 * Raw PDB text for the ten built-in proteins, bundled for offline use.
 * The web build (vite.web.config.js) swaps this module for pdb-sources.web.js.
 */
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

export const pdbSources = new Map([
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
