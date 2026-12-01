import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { customProteinProfile } from '../src/dna/custom-protein.js';
import { proteins, stageDescriptionFor, stages } from '../src/data/proteins.js';
import { chainSequences, compareSequences, matchBuiltInProtein } from '../src/dna/match-builtin.js';
import { CODON_TABLE, translateDna } from '../src/dna/translate.js';
import { estimateResidueFoldedness } from '../src/folding/residue-foldedness.js';
import {
  ESMFOLD_MAX_LENGTH, parsePredictedStructure, predictionBlocker, requestPrediction, sequenceOnlyStructure,
} from '../src/structure/esmfold.js';
import { isProteinResidueName, parsePdb, selectResidues } from '../src/structure/pdb.js';
import { createSequenceView } from '../src/structure/sequence.js';

const UBIQUITIN = 'MQIFVKTLTGKTITLEVEPSDTIENVKAKIQDKEGIPPDQQRLIFAGKQLEDGRTLSDYNIQKESTLHLVLRLRGG';
const ubiquitinPdb = readFileSync(new URL('../data/1UBI.pdb', import.meta.url), 'utf8');

// One DNA codon per amino acid, for building test genes.
const CODON_FOR = Object.fromEntries(
  Object.entries(CODON_TABLE).reverse().map(([codon, aminoAcid]) => [aminoAcid, codon.replaceAll('U', 'T')]),
);
const geneFor = (protein) => [...protein].map((aminoAcid) => CODON_FOR[aminoAcid]).join('') + CODON_FOR['*'];

function fakeEsmfoldPdb() {
  // ESMFold-style model: 1UBI coordinates, confidence 0–1 in the B-factor column, no HELIX/SHEET.
  return ubiquitinPdb.split('\n')
    .filter((line) => line.startsWith('ATOM'))
    .map((line) => `${line.slice(0, 60)}  0.87${line.slice(66)}`)
    .join('\n');
}

test('standard genetic code has 64 codons, 3 stops and AUG for Met', () => {
  assert.equal(Object.keys(CODON_TABLE).length, 64);
  assert.equal(Object.values(CODON_TABLE).filter((aminoAcid) => aminoAcid === '*').length, 3);
  assert.equal(CODON_TABLE.AUG, 'M');
  assert.equal(CODON_TABLE.UGG, 'W');
  assert.equal(CODON_TABLE.UGA, '*');
});

test('translation starts at the first ATG and stops at the first stop codon', () => {
  const result = translateDna('cc ATG GCC TGG taa GGG');
  assert.equal(result.mrna, 'CCAUGGCCUGGUAAGGG');
  assert.equal(result.protein, 'MAW');
  assert.equal(result.startIndex, 2);
  assert.equal(result.startFound, true);
  assert.equal(result.stopCodon, 'UAA');
});

test('FASTA headers, digits and RNA input are accepted', () => {
  assert.equal(translateDna('>my gene\n1 AUG UUU\n7 UAG').protein, 'MF');
});

test('without ATG the sequence is read from the first base', () => {
  const result = translateDna('GCCTGGAA');
  assert.equal(result.protein, 'AW');
  assert.equal(result.startFound, false);
  assert.equal(result.stopCodon, null);
  assert.equal(result.trailingBases, 2);
});

test('bad input gives a clear error', () => {
  assert.throws(() => translateDna('  '), /DNA sequence/);
  assert.throws(() => translateDna('ATGXXN'), /"X" at 4/);
  assert.throws(() => translateDna('ATGTAA'.slice(3)), /stops immediately/);
  assert.throws(() => translateDna('AT'), /shorter than one codon/);
});

test('a ubiquitin gene is recognised as the built-in 1UBI structure', () => {
  const { protein } = translateDna(geneFor(UBIQUITIN));
  assert.equal(protein, UBIQUITIN);
  const structure = selectResidues(parsePdb(ubiquitinPdb, { includeProteinHetatm: true }), (residue) => isProteinResidueName(residue.resName));
  const match = matchBuiltInProtein(protein, [{ id: '1UBI', name: 'Ubiquitin', sequences: chainSequences(structure) }]);
  assert.equal(match?.id, '1UBI');
  assert.equal(match.kind, 'exact');
});

test('near matches need high coverage; unrelated proteins do not match', () => {
  assert.equal(compareSequences(UBIQUITIN.slice(1), UBIQUITIN)?.kind, 'contained');
  assert.equal(compareSequences(UBIQUITIN.slice(0, 30), UBIQUITIN), null);
  assert.equal(matchBuiltInProtein('MKTAYIAKQRQISFVKSHFSRQ', [{ id: '1UBI', sequences: [UBIQUITIN] }]), null);
});

test('prediction is refused locally above the public length limit', async () => {
  let called = false;
  const fetchImpl = async () => { called = true; };
  assert.match(predictionBlocker('A'.repeat(ESMFOLD_MAX_LENGTH + 1)), /at most 400/);
  await assert.rejects(requestPrediction('A'.repeat(ESMFOLD_MAX_LENGTH + 1), { fetchImpl }), { code: 'invalid' });
  assert.equal(called, false);
});

test('prediction sends the bare sequence and returns the PDB text', async () => {
  let request;
  const fetchImpl = async (url, init) => {
    request = { url, ...init };
    return new Response(fakeEsmfoldPdb(), { status: 200 });
  };
  const pdb = await requestPrediction(UBIQUITIN, { fetchImpl });
  assert.equal(request.method, 'POST');
  assert.equal(request.body, UBIQUITIN);
  assert.match(request.url, /foldSequence\/v1\/pdb/);
  assert.match(pdb, /^ATOM/m);
});

test('prediction errors are turned into readable messages', async () => {
  await assert.rejects(requestPrediction('MAW', { fetchImpl: async () => new Response('', { status: 429 }) }), { code: 'http-429' });
  await assert.rejects(requestPrediction('MAW', { fetchImpl: async () => { throw new TypeError('Failed to fetch'); } }), { code: 'network' });
  await assert.rejects(requestPrediction('MAW', { fetchImpl: async () => new Response('Error', { status: 200 }) }), { code: 'empty' });
  const hang = (url, { signal }) => new Promise((resolve, reject) => signal.addEventListener('abort', () => reject(new Error('aborted'))));
  await assert.rejects(requestPrediction('MAW', { fetchImpl: hang, timeoutMs: 20 }), { code: 'timeout' });
});

test('a predicted model gets pLDDT on a 0–100 scale and estimated secondary structure', () => {
  const structure = parsePredictedStructure(fakeEsmfoldPdb(), { id: 'ESM-1', sequence: UBIQUITIN });
  assert.equal(structure.residues.length, 76);
  assert.equal(structure.sequenceMatchesRequest, true);
  assert.equal(structure.bFactorLabel, 'pLDDT');
  assert.ok(structure.atoms.every(({ bFactor }) => Math.abs(bFactor - 87) < 1e-9));
  const types = new Set(structure.residues.map(({ secondary }) => secondary));
  assert.ok(types.has('H') && types.has('E'), `expected helix and strand, got ${[...types]}`);
});

test('a sequence-only structure works with the sequence strip and foldedness', () => {
  const structure = sequenceOnlyStructure('MAWKLV', 'SEQ-1');
  const view = createSequenceView(structure);
  assert.equal(view.displayResidues.length, 6);
  assert.equal(estimateResidueFoldedness(structure, 100).get('A:1:'), 1);
});

test('custom protein read-outs scale with length', () => {
  const small = customProteinProfile('M'.repeat(50), { id: 'ESM-1' });
  const large = customProteinProfile('M'.repeat(300), { id: 'ESM-2', predicted: true });
  assert.ok(large.radius > small.radius && large.surface > small.surface && large.hBonds > small.hBonds);
  assert.equal(large.tag, 'ESMFold');
  assert.ok(small.energy < 0);
});

test('native-state text never claims experimental positions for DNA proteins', () => {
  const native = stages[4];
  const experimental = 'Every atom sits where the experiment found it';
  assert.ok(stageDescriptionFor(native, proteins[0]).startsWith(experimental));
  for (const predicted of [true, false]) {
    const text = stageDescriptionFor(native, customProteinProfile('MAWKLV', { id: 'X', predicted }));
    assert.ok(!text.includes(experimental));
  }
  assert.match(stageDescriptionFor(native, customProteinProfile('MAWKLV', { id: 'X', predicted: true })), /ESMFold predicted/);
  assert.equal(stageDescriptionFor(stages[0], customProteinProfile('MAWKLV', { id: 'X', predicted: true })), stages[0].description);
});
