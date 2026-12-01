import assert from 'node:assert/strict';
import test from 'node:test';

import { handleEsmfold, handlePdb } from '../worker/index.js';
import { defaultEndpoints, ESMFOLD_ENDPOINT, ESMFOLD_PROXY_PATH, requestPrediction } from '../src/structure/esmfold.js';

const PDB = 'ATOM      1  CA  MET A   1       0.000   0.000   0.000  1.00  0.90           C\nEND\n';
const post = (body, headers = {}) => new Request('https://site.example/api/esmfold', { method: 'POST', body, headers });

test('pages served over http(s) try the same-origin proxy first', () => {
  assert.deepEqual(defaultEndpoints({ protocol: 'https:' }), [ESMFOLD_PROXY_PATH, ESMFOLD_ENDPOINT]);
  assert.deepEqual(defaultEndpoints({ protocol: 'file:' }), [ESMFOLD_ENDPOINT]);
  assert.deepEqual(defaultEndpoints(undefined), [ESMFOLD_ENDPOINT]);
});

test('a missing proxy or a network failure on it falls back to ESMFold directly', async () => {
  const endpoints = [ESMFOLD_PROXY_PATH, ESMFOLD_ENDPOINT];
  for (const proxyFails of [async () => new Response('', { status: 404 }), async () => { throw new TypeError('Failed to fetch'); }]) {
    const urls = [];
    const fetchImpl = async (url) => { urls.push(url); return url === ESMFOLD_PROXY_PATH ? proxyFails() : new Response(PDB); };
    assert.match(await requestPrediction('MAW', { fetchImpl, endpoints }), /^ATOM/m);
    assert.deepEqual(urls, endpoints);
  }
  // A real answer from the proxy (even an error) is not retried elsewhere.
  const urls = [];
  const fetchImpl = async (url) => { urls.push(url); return new Response('', { status: 429 }); };
  await assert.rejects(requestPrediction('MAW', { fetchImpl, endpoints }), { code: 'http-429' });
  assert.deepEqual(urls, [ESMFOLD_PROXY_PATH]);
});

test('the Worker forwards only a valid sequence to the fixed ESMFold URL', async () => {
  let forwarded;
  const fetchImpl = async (url, init) => { forwarded = { url, body: init.body }; return new Response(PDB, { status: 200 }); };
  const ok = await handleEsmfold(post(' maw\n', { Origin: 'https://site.example' }), fetchImpl);
  assert.equal(ok.status, 200);
  assert.match(await ok.text(), /^ATOM/m);
  assert.deepEqual(forwarded, { url: ESMFOLD_ENDPOINT, body: 'MAW' });

  const never = async () => { throw new Error('should not be called'); };
  assert.equal((await handleEsmfold(new Request('https://site.example/api/esmfold'), never)).status, 405);
  assert.equal((await handleEsmfold(post('MAW', { Origin: 'https://evil.example' }), never)).status, 403);
  assert.equal((await handleEsmfold(post('A'.repeat(401)), never)).status, 413);
  assert.equal((await handleEsmfold(post('MAW1'), never)).status, 422);
  assert.equal((await handleEsmfold(post(''), never)).status, 422);
  assert.equal((await handleEsmfold(post('MAW'), async () => { throw new Error('down'); })).status, 502);
});

test('the Worker serves only the built-in PDB files, from RCSB', async () => {
  let url;
  const ok = await handlePdb('1UBI', async (u) => { url = u; return new Response(PDB); });
  assert.equal(ok.status, 200);
  assert.equal(url, 'https://files.rcsb.org/download/1UBI.pdb');
  assert.equal((await handlePdb('9XYZ', async () => { throw new Error('no'); })).status, 404);
  assert.equal((await handlePdb('1UBI', async () => new Response('', { status: 500 }))).status, 502);
});
