/**
 * Online structure prediction through the public ESMFold API (ESM Metagenomic
 * Atlas). The request sends the bare one-letter protein sequence and the
 * service returns a single-chain PDB model whose B-factor column holds the
 * per-residue confidence (pLDDT, 0–1).
 *
 * Limits of the public service: at most 400 residues (HTTP 413 above that),
 * only the 20 standard amino acids plus B/J/Z/X (HTTP 422 otherwise), rate
 * limited, and it is not meant for bulk folding. A 400-residue sequence can
 * take around half a minute.
 */

import { isProteinResidueName, parsePdb, selectResidues } from './pdb.js';
import { applyEstimatedSecondary } from './secondary-from-ca.js';

export const ESMFOLD_ENDPOINT = 'https://api.esmatlas.com/foldSequence/v1/pdb/';
export const ESMFOLD_MAX_LENGTH = 400;
export const ESMFOLD_TIMEOUT_MS = 90_000;
const ALLOWED = /^[ACDEFGHIKLMNPQRSTVWYBJZX]+$/;

export class PredictionError extends Error {
  constructor(message, code) {
    super(message);
    this.name = 'PredictionError';
    this.code = code;
  }
}

/** Reasons a sequence cannot be sent, or null when it can. */
export function predictionBlocker(sequence) {
  if (!sequence) return 'There is no protein sequence to predict.';
  if (sequence.length > ESMFOLD_MAX_LENGTH) {
    return `ESMFold's public service folds at most ${ESMFOLD_MAX_LENGTH} amino acids; this protein has ${sequence.length}.`;
  }
  if (!ALLOWED.test(sequence)) return 'The sequence contains letters ESMFold does not accept.';
  return null;
}

/** Same-origin route the deployed Worker serves (see worker/index.js). */
export const ESMFOLD_PROXY_PATH = '/api/esmfold';

/**
 * Where to send a prediction, in order. A page served over http(s) first tries
 * its own origin's proxy, which avoids relying on CORS headers from ESMFold;
 * a page opened from disk (file://) can only call ESMFold directly.
 */
export function defaultEndpoints(location = globalThis.location) {
  const served = location && /^https?:$/.test(location.protocol);
  return served ? [ESMFOLD_PROXY_PATH, ESMFOLD_ENDPOINT] : [ESMFOLD_ENDPOINT];
}

/**
 * Ask ESMFold for a structure. Resolves with the PDB text.
 *
 * @param {string} sequence one-letter amino-acid sequence
 * @param {{ fetchImpl?: typeof fetch, endpoint?: string, endpoints?: string[], timeoutMs?: number, signal?: AbortSignal }} options
 */
export async function requestPrediction(sequence, options = {}) {
  const blocker = predictionBlocker(sequence);
  if (blocker) throw new PredictionError(blocker, 'invalid');

  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  const endpoints = options.endpoints ?? (options.endpoint ? [options.endpoint] : defaultEndpoints());
  const timeout = new AbortController();
  const timer = setTimeout(() => timeout.abort(), options.timeoutMs ?? ESMFOLD_TIMEOUT_MS);
  const onAbort = () => timeout.abort();
  options.signal?.addEventListener('abort', onAbort, { once: true });

  let response;
  try {
    for (const [index, endpoint] of endpoints.entries()) {
      const last = index === endpoints.length - 1;
      try {
        response = await fetchImpl(endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'text/plain' },
          body: sequence,
          signal: timeout.signal,
        });
      } catch (error) {
        if (options.signal?.aborted) throw new PredictionError('Prediction cancelled.', 'cancelled');
        if (timeout.signal.aborted) throw new PredictionError('ESMFold did not answer in time. Try again later.', 'timeout');
        if (last) throw new PredictionError('Could not reach ESMFold (offline, blocked, or the service is down).', 'network');
        continue;
      }
      // No proxy on this host (e.g. a plain static server): fall through to ESMFold itself.
      if (!last && (response.status === 404 || response.status === 405)) continue;
      break;
    }
  } finally {
    clearTimeout(timer);
    options.signal?.removeEventListener('abort', onAbort);
  }

  if (!response.ok) {
    const reasons = {
      413: `ESMFold rejected the sequence as too long (over ${ESMFOLD_MAX_LENGTH} residues).`,
      422: 'ESMFold rejected the sequence because of unsupported characters.',
      429: 'ESMFold is rate limiting requests. Wait a minute and try again.',
      502: 'Could not reach ESMFold (the service may be down).',
    };
    throw new PredictionError(reasons[response.status] ?? `ESMFold returned HTTP ${response.status}.`, `http-${response.status}`);
  }

  const text = await response.text();
  if (!/^ATOM {2}/m.test(text)) throw new PredictionError('ESMFold answered without a structure.', 'empty');
  return text;
}

/**
 * Parse an ESMFold PDB into the structure shape the renderer uses.
 * Confidence is rescaled to 0–100 so it reads like a usual pLDDT, and a
 * geometric secondary-structure estimate replaces the missing HELIX/SHEET.
 */
export function parsePredictedStructure(pdbText, { id = 'PREDICTED', sequence = '' } = {}) {
  const parsed = parsePdb(pdbText, { includeProteinHetatm: true });
  const structure = selectResidues(parsed, (residue) => isProteinResidueName(residue.resName));
  if (!structure.residues.length) throw new PredictionError('The predicted model has no protein residues.', 'empty');

  const confidenceIsFraction = structure.atoms.every(({ bFactor }) => bFactor <= 1.0001);
  if (confidenceIsFraction) structure.atoms.forEach((atom) => { atom.bFactor *= 100; });
  applyEstimatedSecondary(structure);

  return {
    ...structure,
    sequenceMatchesRequest: !sequence || structure.sequence === sequence,
    pdbId: id,
    predicted: true,
    bFactorLabel: 'pLDDT',
    resolvedResidueCount: structure.residues.length,
  };
}

/**
 * A residue list with no coordinates, so the sequence strip and stats can
 * show a translated protein while (or instead of) predicting a structure.
 */
export function sequenceOnlyStructure(sequence, id = 'SEQUENCE') {
  const residues = [...sequence].map((oneLetter, index) => ({
    index,
    key: `A:${index + 1}:`,
    chainId: 'A',
    resSeq: index + 1,
    insertionCode: '',
    resName: oneLetter,
    oneLetter,
    secondary: 'C',
    isHetatm: false,
    atoms: [],
    atomByName: Object.create(null),
    ca: null,
    n: null,
    c: null,
    o: null,
    cb: null,
  }));
  const zero = { x: 0, y: 0, z: 0 };
  return {
    pdbId: id,
    atoms: [],
    residues,
    chains: residues.length ? ['A'] : [],
    bounds: { min: zero, max: zero, center: zero, size: zero, radius: 0 },
    sequence,
    secondaryRanges: [],
    sequenceOnly: true,
    resolvedResidueCount: residues.length,
  };
}
