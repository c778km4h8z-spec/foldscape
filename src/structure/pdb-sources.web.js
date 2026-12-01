/**
 * Web build only: the built-in PDB files are not bundled. They are fetched
 * once at start-up from the site's own /data/<ID>.pdb route, which the
 * Worker (worker/index.js) serves from the RCSB Protein Data Bank and caches.
 * Top-level await keeps the synchronous getLocalStructure() API unchanged.
 */

const IDS = ['1UBI', '1EJG', '1LCD', '1A8O', '3AID', '1AKE', '3MHT', '1PWC', '3ENL', '2BEG'];

async function load(id) {
  const response = await fetch(`./data/${id}.pdb`);
  if (!response.ok) throw new Error(`Could not load ${id}.pdb (HTTP ${response.status}).`);
  return [id, await response.text()];
}

export const pdbSources = new Map(await Promise.all(IDS.map(load)));
