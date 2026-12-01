/**
 * Cloudflare Worker for the deployed site.
 *
 * Static files in ./dist are served by Workers static assets before this
 * script runs; the script only sees requests no asset matched. Its one job is
 * a narrow same-origin proxy to the public ESMFold API, so the browser does
 * not depend on api.esmatlas.com sending CORS headers.
 *
 * It also serves /data/<ID>.pdb for the ten built-in proteins by fetching the
 * file from the RCSB Protein Data Bank (cached at the edge). Only the slim web
 * build (vite.web.config.js) uses that route; the offline build bundles them.
 *
 * The proxy only forwards a POSTed protein sequence (the same limits the
 * client enforces: at most 400 residues, ESMFold's accepted letters) to the
 * one fixed ESMFold URL. It is not a general proxy.
 */

const ESMFOLD_ENDPOINT = 'https://api.esmatlas.com/foldSequence/v1/pdb/';
const MAX_LENGTH = 400;
const ALLOWED = /^[ACDEFGHIKLMNPQRSTVWYBJZX]+$/;
const PROXY_PATH = '/api/esmfold';

function text(body, status) {
  return new Response(body, {
    status,
    headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}

export async function handleEsmfold(request, fetchImpl = fetch) {
  if (request.method !== 'POST') return text('Use POST with a protein sequence.', 405);

  const origin = request.headers.get('Origin');
  if (origin && origin !== new URL(request.url).origin) return text('Cross-origin requests are not allowed.', 403);

  const sequence = (await request.text()).replace(/\s+/g, '').toUpperCase();
  if (!sequence) return text('Empty sequence.', 422);
  if (sequence.length > MAX_LENGTH) return text(`At most ${MAX_LENGTH} residues.`, 413);
  if (!ALLOWED.test(sequence)) return text('Unsupported characters.', 422);

  let upstream;
  try {
    upstream = await fetchImpl(ESMFOLD_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain' },
      body: sequence,
    });
  } catch {
    return text('Could not reach ESMFold.', 502);
  }
  return text(await upstream.text(), upstream.status);
}

const BUILT_IN_PDB_IDS = new Set(['1UBI', '1EJG', '1LCD', '1A8O', '3AID', '1AKE', '3MHT', '1PWC', '3ENL', '2BEG']);
const DATA_PATH = /^\/data\/([0-9A-Z]{4})\.pdb$/;

export async function handlePdb(id, fetchImpl = fetch) {
  if (!BUILT_IN_PDB_IDS.has(id)) return text('Unknown structure.', 404);
  let upstream;
  try {
    upstream = await fetchImpl(`https://files.rcsb.org/download/${id}.pdb`, { cf: { cacheTtl: 604800, cacheEverything: true } });
  } catch {
    return text('Could not reach the Protein Data Bank.', 502);
  }
  if (!upstream.ok) return text(`Protein Data Bank returned HTTP ${upstream.status}.`, 502);
  return new Response(await upstream.text(), {
    headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'public, max-age=86400' },
  });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === PROXY_PATH) return handleEsmfold(request);
    const data = url.pathname.match(DATA_PATH);
    if (data && request.method === 'GET') return handlePdb(data[1]);
    return env.ASSETS ? env.ASSETS.fetch(request) : text('Not found', 404);
  },
};
