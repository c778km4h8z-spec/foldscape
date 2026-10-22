export const stages = [
  { id: 1, name: 'Unfolded Chain', short: 'Unfolded', subtitle: 'Random coil', marker: 0, description: 'A flexible chain explores many possible shapes.' },
  { id: 2, name: 'Secondary Structure', short: 'Secondary', subtitle: 'Helices & strands nucleate', marker: 14, description: 'Local helices and sheets begin to form.' },
  { id: 3, name: 'Hydrophobic Collapse', short: 'Collapse', subtitle: 'Molten globule', marker: 40, description: 'Water-shy residues gather into a compact core.' },
  { id: 4, name: 'Tertiary Packing', short: 'Packing', subtitle: 'Core locks in', marker: 64, description: 'Long-range contacts organise the tertiary fold.' },
  { id: 5, name: 'Native State', short: 'Native', subtitle: 'Functional shape', marker: 88, description: 'Every atom sits where the experiment found it. The protein can now do its job.' },
];

export const elements = [
  { name: 'Alpha helix', subtitle: 'Coiled backbone', colour: '#f35f62', symbol: 'α' },
  { name: 'Beta sheet', subtitle: 'Aligned strands', colour: '#3d79ef', symbol: 'β' },
  { name: 'Flexible loop', subtitle: 'Mobile connector', colour: '#34bea7', symbol: '⌁' },
  { name: 'Hydrophobic core', subtitle: 'Buried side chains', colour: '#f39a36', symbol: '●' },
];

const ubiquitinSequence = 'MQIFVKTLTGKTITLEVEPSDTIENVKAKIQDKEGIPPDQQRLIFAGKQLEDGRTLSDYNIQKESTLHLVLRLRGG';

export const proteins = [
  {
    id: '1UBI', name: 'Ubiquitin', length: 76, tag: 'Fast folder', melt: 329,
    energy: -6.6, hBonds: 56, contacts: 179, salts: 7, disulfides: 0,
    radius: 11.5, surface: 4440, sequence: ubiquitinSequence,
    accent: '#5e86ed', accentSoft: '#dfe9ff', topic: 'small regulatory protein',
  },
  {
    id: '1EJG', name: 'Crambin', length: 46, tag: 'Disulfides', melt: 345,
    energy: -5.1, hBonds: 31, contacts: 96, salts: 1, disulfides: 3,
    radius: 9.6, surface: 3220, accent: '#e5a25d', accentSoft: '#fff0dc', topic: 'small plant protein',
  },
  {
    id: '1LCD', name: 'Lac Repressor Headpiece', length: 51, tag: 'All helix', melt: 329,
    energy: -5.4, hBonds: 39, contacts: 112, salts: 4, disulfides: 0,
    radius: 10.2, surface: 3480, accent: '#64b7c4', accentSoft: '#ddf5f5', topic: 'DNA binding helix',
  },
  {
    id: '1A8O', name: 'HIV Capsid Domain', length: 70, tag: 'All helix', melt: 341,
    energy: -6.2, hBonds: 51, contacts: 157, salts: 5, disulfides: 0,
    radius: 12.1, surface: 4210, accent: '#8d70cf', accentSoft: '#eee7ff', topic: 'viral capsid',
  },
  {
    id: '3AID', name: 'HIV-1 Protease', length: 198, tag: 'Homodimer', melt: 352,
    energy: -14.8, hBonds: 142, contacts: 528, salts: 11, disulfides: 0,
    radius: 17.4, surface: 9860, accent: '#df806b', accentSoft: '#ffe8e2', topic: 'viral enzyme dimer',
  },
  {
    id: '1AKE', name: 'Adenylate Kinase', length: 214, tag: 'Hinged', melt: 358,
    energy: -16.1, hBonds: 156, contacts: 604, salts: 17, disulfides: 0,
    radius: 18.8, surface: 10820, accent: '#46ab8d', accentSoft: '#dff7ed', topic: 'hinged enzyme',
  },
  {
    id: '3MHT', name: 'DNA Methyltransferase M.HhaI', length: 327, tag: 'Large α/β', melt: 361,
    energy: -22.7, hBonds: 242, contacts: 1016, salts: 31, disulfides: 0,
    radius: 20.6, surface: 15960, accent: '#658ec8', accentSoft: '#e2edfc', topic: 'DNA modification enzyme',
  },
  {
    id: '1PWC', name: 'DD-Transpeptidase', length: 345, tag: 'Large α/β', melt: 365,
    energy: -24.1, hBonds: 261, contacts: 1128, salts: 38, disulfides: 1,
    radius: 21.0, surface: 17020, accent: '#a06cbc', accentSoft: '#f2e5fa', topic: 'cell wall enzyme',
  },
  {
    id: '3ENL', name: 'Enolase', length: 436, tag: 'Barrel', melt: 342,
    energy: -26.4, hBonds: 372, contacts: 1483, salts: 55, disulfides: 0,
    radius: 21.3, surface: 20784, accent: '#3da99f', accentSoft: '#ddf5f1', topic: 'metabolic enzyme barrel',
  },
  {
    id: '2BEG', name: 'Amyloid-β Fibril', length: 130, tag: 'Misfold', melt: 314,
    energy: -10.5, hBonds: 104, contacts: 392, salts: 3, disulfides: 0,
    radius: 23.8, surface: 7920, accent: '#d16f74', accentSoft: '#ffe5e7', topic: 'amyloid fibril misfold',
  },
];

export function proteinById(id) {
  return proteins.find((protein) => protein.id === id) ?? proteins[0];
}

export function stageForProgress(progress) {
  if (progress < 14) return stages[0];
  if (progress < 40) return stages[1];
  if (progress < 64) return stages[2];
  if (progress < 88) return stages[3];
  return stages[4];
}
