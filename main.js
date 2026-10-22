const stages = [
  { name: 'Unfolded chain', short: 'Unfolded', description: 'A flexible chain explores many possible shapes.', progress: 0, anatomy: 'The backbone is extended. Secondary structure has not locked in.', chemistry: 'Most side chains still see solvent.' },
  { name: 'Secondary structure', short: 'Secondary', description: 'Helices and strands begin to nucleate.', progress: 22, anatomy: 'Local helices and sheets form first.', chemistry: 'Backbone hydrogen-bond donors and acceptors pair locally.' },
  { name: 'Hydrophobic collapse', short: 'Collapse', description: 'Water-shy residues gather into a molten globule.', progress: 48, anatomy: 'The chain compactifies around a greasy core.', chemistry: 'Hydrophobic residues bury; polar groups stay toward water.' },
  { name: 'Tertiary packing', short: 'Packing', description: 'The core locks in and long-range contacts appear.', progress: 74, anatomy: 'Helices and sheets dock into the native tertiary fold.', chemistry: 'Salt bridges and disulfides pin the packed core.' },
  { name: 'Native state', short: 'Native', description: 'A compact functional shape emerges.', progress: 100, anatomy: 'This is the PDB coordinate frame, shown as a teaching cartoon.', chemistry: 'Residue chemistry now maps onto a stable 3D surface.' },
];

const proteins = [
  { id: '1UBI', name: 'Ubiquitin', length: 76, tag: 'Fast folder', color: ['#91b5ff', '#4f72d7'], melt: 336 },
  { id: '1EJG', name: 'Crambin', length: 46, tag: 'Disulfides', color: ['#eebd72', '#9e5c3c'], melt: 345 },
  { id: '1LCD', name: 'Lac repressor headpiece', length: 51, tag: 'All helix', color: ['#91d9e1', '#3f839e'], melt: 329 },
  { id: '1A8O', name: 'HIV capsid domain', length: 70, tag: 'All helix', color: ['#c3a3ef', '#6551a1'], melt: 341 },
  { id: '3AID', name: 'HIV-1 protease', length: 198, tag: 'Homodimer', color: ['#ee9d87', '#944e51'], melt: 352 },
  { id: '1AKE', name: 'Adenylate kinase', length: 214, tag: 'Hinged', color: ['#77d4b5', '#327d73'], melt: 358 },
  { id: '3MHT', name: 'DNA methyltransferase M.HhaI', length: 327, tag: 'Large α/β', color: ['#8fb4e9', '#3c588f'], melt: 361 },
  { id: '1PWC', name: 'DD-transpeptidase', length: 345, tag: 'Large α/β', color: ['#d5a9e9', '#734e9e'], melt: 365 },
  { id: '3ENL', name: 'Enolase', length: 436, tag: 'Barrel', color: ['#87d8d0', '#337f7d'], melt: 369 },
  { id: '2BEG', name: 'Amyloid-β fibril', length: 130, tag: 'Misfold', color: ['#e69b93', '#944d64'], melt: 314 },
];

const aminoAcids = {
  A: 'hydrophobic', V: 'hydrophobic', I: 'hydrophobic', L: 'hydrophobic', M: 'hydrophobic', F: 'hydrophobic', W: 'hydrophobic', Y: 'hydrophobic',
  S: 'polar', T: 'polar', N: 'polar', Q: 'polar', C: 'special', G: 'special', P: 'special',
  D: 'charged', E: 'charged', K: 'charged', R: 'charged', H: 'charged',
};

const threeToOne = { ALA: 'A', ARG: 'R', ASN: 'N', ASP: 'D', CYS: 'C', GLN: 'Q', GLU: 'E', GLY: 'G', HIS: 'H', ILE: 'I', LEU: 'L', LYS: 'K', MET: 'M', PHE: 'F', PRO: 'P', SER: 'S', THR: 'T', TRP: 'W', TYR: 'Y', VAL: 'V' };

const chemistryColor = { hydrophobic: '#f39a2f', polar: '#2fc4aa', charged: '#805be3', special: '#ee6166' };
const anatomyColor = { H: '#ef3340', E: '#1749d2', C: '#07956f' };
const defaultProtein = proteins.find((protein) => protein.id === '3ENL') || proteins[0];

const state = {
  protein: defaultProtein,
  position: 100,
  playing: false,
  timer: null,
  speed: 1,
  representation: 'cartoon',
  view: 'front',
  autoRotate: false,
  rotation: { x: -0.2, y: 0.38 },
  zoom: 1.06,
  showBonds: false,
  showAnnotations: true,
  mode: 'anatomy',
  structures: new Map(),
  hoverIndex: -1,
  nativeDisplayScale: 1,
};

const canvas = document.querySelector('#proteinCanvas');
const canvasWrap = document.querySelector('#canvasWrap');
let ctx = null;
const viewer = { renderer: null, scene: null, camera: null, protein: null, ribbon: null, atoms: null, bonds: null, highlight: null, floor: null, lastCoords: null };

function initViewer() {
  if (typeof THREE === 'undefined') {
    ctx = canvas.getContext('2d');
    const hint = document.querySelector('#canvasHint');
    if (hint) hint.textContent = 'Depth cartoon · drag to rotate · scroll to zoom · space to play';
    canvasWrap.classList.add('canvas-2d');
    return;
  }
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setClearColor(0x000000, 0);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.2;
  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog(0x07111f, 420, 1400);
  const camera = new THREE.PerspectiveCamera(34, 1, 2, 4000);
  camera.position.set(0, 36, 560);
  const hemi = new THREE.HemisphereLight(0xc9ddff, 0x101826, 1.05);
  const key = new THREE.DirectionalLight(0xffffff, 1.45);
  key.position.set(-220, 260, 300);
  const fill = new THREE.DirectionalLight(0x88b7ff, 0.4);
  fill.position.set(180, 40, 120);
  const rim = new THREE.DirectionalLight(0x6de3e8, 0.7);
  rim.position.set(160, -80, -220);
  scene.add(hemi, key, fill, rim);
  const protein = new THREE.Group();
  scene.add(protein);
  const floor = new THREE.Mesh(
    new THREE.RingGeometry(90, 240, 64),
    new THREE.MeshBasicMaterial({ color: 0x6ea2ff, transparent: true, opacity: 0.07, side: THREE.DoubleSide })
  );
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = -170;
  scene.add(floor);
  Object.assign(viewer, { renderer, scene, camera, protein, floor });
  canvasWrap.classList.add('webgl-on');
}

function loadThreeOnce() {
  // The high-quality Canvas renderer is fully local. A vendored Three.js file
  // can still enhance it later without making startup depend on the network.
  return Promise.resolve(typeof THREE !== 'undefined');
}

function $(selector) { return document.querySelector(selector); }
function clamp(value, min, max) { return Math.max(min, Math.min(max, value)); }
function lerp(a, b, t) { return a + (b - a) * t; }
function lerp3(a, b, t) { return { x: lerp(a.x, b.x, t), y: lerp(a.y, b.y, t), z: lerp(a.z, b.z, t) }; }
function smoothstep(t) { const x = clamp(t, 0, 1); return x * x * (3 - 2 * x); }
function seeded(index, salt = 1) { const x = Math.sin(index * 12.9898 + salt * 78.233) * 43758.5453; return x - Math.floor(x); }
function dist(a, b) { return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z); }
function add(a, b) { return { x: a.x + b.x, y: a.y + b.y, z: a.z + b.z }; }
function sub(a, b) { return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z }; }
function scale(a, s) { return { x: a.x * s, y: a.y * s, z: a.z * s }; }
function dot(a, b) { return a.x * b.x + a.y * b.y + a.z * b.z; }
function cross(a, b) { return { x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x }; }
function length(a) { return Math.hypot(a.x, a.y, a.z) || 1e-6; }
function normalize(a) { return scale(a, 1 / length(a)); }
function mixHex(a, b, t) {
  const pa = parseInt(a.slice(1), 16); const pb = parseInt(b.slice(1), 16);
  const r = Math.round(lerp((pa >> 16) & 255, (pb >> 16) & 255, t));
  const g = Math.round(lerp((pa >> 8) & 255, (pb >> 8) & 255, t));
  const bl = Math.round(lerp(pa & 255, pb & 255, t));
  return `rgb(${r},${g},${bl})`;
}

function currentStructure() { return state.structures.get(state.protein.id) || null; }
function usingNativeData() { return Boolean(currentStructure()?.coords?.length); }

function parsePdb(text) {
  const residues = [];
  const secondaryRanges = [];
  for (const raw of text.split('\n')) {
    if (raw.startsWith('ENDMDL') && residues.length) break;
    if (raw.startsWith('HELIX ')) {
      secondaryRanges.push({
        type: 'H',
        startChain: raw[19],
        start: Number(raw.slice(21, 25)),
        endChain: raw[31],
        end: Number(raw.slice(33, 37)),
      });
      continue;
    }
    if (raw.startsWith('SHEET ')) {
      secondaryRanges.push({
        type: 'E',
        startChain: raw[21],
        start: Number(raw.slice(22, 26)),
        endChain: raw[32],
        end: Number(raw.slice(33, 37)),
      });
      continue;
    }
    if (!raw.startsWith('ATOM')) continue;
    if (raw.slice(12, 16).trim() !== 'CA') continue;
    const alt = raw[16];
    if (alt && alt !== ' ' && alt !== 'A') continue;
    residues.push({
      resName: raw.slice(17, 20).trim(),
      chain: raw[21],
      resSeq: Number(raw.slice(22, 26)),
      x: Number(raw.slice(30, 38)),
      y: Number(raw.slice(38, 46)),
      z: Number(raw.slice(46, 54)),
    });
  }
  const ss = residues.map((residue) => {
    const match = secondaryRanges.find((range) => (
      residue.chain === range.startChain
      && range.startChain === range.endChain
      && residue.resSeq >= range.start
      && residue.resSeq <= range.end
    ));
    return match?.type || 'C';
  });
  return { residues, ss };
}

function assignSecondary(coords) {
  const ss = coords.map(() => 'C');
  for (let i = 0; i < coords.length - 3; i += 1) {
    const d = dist(coords[i], coords[i + 3]);
    if (d > 4.7 && d < 6.4) ss[i] = 'H';
    else if (d > 8.8 && d < 11.4) ss[i] = 'E';
  }
  for (let pass = 0; pass < 2; pass += 1) {
    for (let i = 1; i < ss.length - 1; i += 1) {
      if (ss[i - 1] === ss[i + 1] && ss[i] !== ss[i - 1]) ss[i] = ss[i - 1];
    }
  }
  for (let i = 0; i < ss.length; i += 1) {
    let run = 1;
    while (i + run < ss.length && ss[i + run] === ss[i]) run += 1;
    if ((ss[i] === 'H' && run < 4) || (ss[i] === 'E' && run < 3)) {
      for (let k = 0; k < run; k += 1) ss[i + k] = 'C';
    }
    i += run - 1;
  }
  return ss;
}

function centerScale(raw) {
  const n = raw.length;
  const center = raw.reduce((acc, p) => add(acc, scale(p, 1 / n)), { x: 0, y: 0, z: 0 });
  const centered = raw.map((p) => sub(p, center));
  const maxExtent = Math.max(...centered.map((p) => Math.max(Math.abs(p.x), Math.abs(p.y), Math.abs(p.z))), 1);
  const displayScale = 210 / maxExtent;
  return { coords: centered.map((p) => scale(p, displayScale)), displayScale };
}

function syntheticFolded(protein) {
  const length = Math.min(protein.length, 220);
  const folded = [];
  for (let i = 0; i < length; i += 1) {
    const t = i / Math.max(1, length - 1);
    const angle = t * Math.PI * 8.7;
    const radius = 55 + 29 * Math.sin(t * Math.PI * 3.2) ** 2;
    folded.push({
      x: Math.cos(angle) * radius + Math.sin(t * 19) * 24,
      y: (t - 0.5) * 210 + Math.sin(angle * 0.6) * 30,
      z: Math.sin(angle) * radius + Math.cos(t * 14) * 18,
    });
  }
  return folded;
}

function buildStructure(protein, residues, assignedSecondary = null) {
  const raw = residues.map((row) => ({ x: row.x, y: row.y, z: row.z }));
  const ss = assignedSecondary?.length === residues.length ? assignedSecondary : assignSecondary(raw);
  const { coords, displayScale } = centerScale(raw);
  const sequence = residues.map((row) => threeToOne[row.resName] || 'X').join('');
  return { coords, displayScale, sequence, ss, source: 'pdb' };
}

function fallbackStructure(protein) {
  const coords = syntheticFolded(protein);
  const sequence = 'A'.repeat(coords.length);
  return { coords, displayScale: 1, sequence, ss: assignSecondary(coords), source: 'model' };
}

async function loadLocalUbi() {
  const response = await fetch('./data/1UBI-ca.json');
  if (!response.ok) throw new Error('local 1UBI missing');
  const json = await response.json();
  const residues = json.residues.map((row) => ({ resName: row[0], x: row[1], y: row[2], z: row[3] }));
  const structure = buildStructure(proteins[0], residues);
  structure.source = 'local-pdb';
  return structure;
}

async function loadLocalEnolase() {
  const response = await fetch('./data/3ENL.pdb');
  if (!response.ok) throw new Error('local 3ENL missing');
  const parsed = parsePdb(await response.text());
  if (parsed.residues.length < 400) throw new Error('local 3ENL incomplete');
  const protein = proteins.find((item) => item.id === '3ENL') || defaultProtein;
  protein.length = parsed.residues.length;
  const structure = buildStructure(protein, parsed.residues, parsed.ss);
  structure.source = 'local-pdb';
  return structure;
}

async function loadPdb(protein) {
  if (protein.id === '1UBI') {
    try { return await loadLocalUbi(); } catch { return fallbackStructure(protein); }
  }
  if (protein.id === '3ENL') {
    try { return await loadLocalEnolase(); } catch { return fallbackStructure(protein); }
  }
  if (new URLSearchParams(window.location.search).has('offline')) return fallbackStructure(protein);
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 4000);
  try {
    const response = await fetch(`https://files.rcsb.org/view/${protein.id}.pdb`, { signal: controller.signal });
    if (!response.ok) throw new Error(`PDB ${protein.id} ${response.status}`);
    const parsed = parsePdb(await response.text());
    if (parsed.residues.length < 20) throw new Error('too few CA atoms');
    protein.length = parsed.residues.length;
    return buildStructure(protein, parsed.residues, parsed.ss);
  } catch (error) {
    console.warn(`Using teaching fallback for ${protein.id}`, error);
    return fallbackStructure(protein);
  } finally {
    window.clearTimeout(timeout);
  }
}

function framesFor(coords) {
  const n = coords.length;
  const tangents = coords.map((p, i) => {
    if (i === 0) return normalize(sub(coords[1] || p, p));
    if (i === n - 1) return normalize(sub(p, coords[n - 2]));
    return normalize(sub(coords[i + 1], coords[i - 1]));
  });
  const normals = [];
  let normal = Math.abs(tangents[0].y) < 0.9 ? { x: 0, y: 1, z: 0 } : { x: 1, y: 0, z: 0 };
  for (let i = 0; i < n; i += 1) {
    const binormal = normalize(cross(tangents[i], normal));
    normal = normalize(cross(binormal, tangents[i]));
    normals.push(normal);
  }
  return { tangents, normals };
}

function unfoldedCoord(i, n, salt) {
  const t = i / Math.max(1, n - 1);
  return {
    x: (t - 0.5) * 430 + (seeded(i, salt) - 0.5) * 38,
    y: Math.sin(t * 16) * 22 + (seeded(i, salt + 3) - 0.5) * 48,
    z: (seeded(i, salt + 7) - 0.5) * 90,
  };
}

function effectiveFoldT() {
  const t = clamp(state.position / 100, 0, 1);
  const melt = state.protein.melt;
  const temp = Number($('#temperatureSlider').value);
  const unfoldBias = clamp((temp - melt + 18) / 42, 0, 1);
  return t * (1 - unfoldBias * 0.88);
}

function coordsAt(positionT) {
  const structure = currentStructure();
  const folded = structure?.coords || syntheticFolded(state.protein);
  const ss = structure?.ss || folded.map(() => 'C');
  const n = folded.length;
  const t = clamp(positionT, 0, 1);
  const stageFloat = t * 4;
  const thermal = (Number($('#temperatureSlider').value) - 292) / 90;
  return folded.map((point, i) => {
    const frac = i / Math.max(1, n - 1);
    const nucleate = ss[i] === 'H' ? 0.08 : ss[i] === 'E' ? 0.14 : 0.22;
    const delay = nucleate + Math.abs(frac - 0.42) * 0.18;
    const local = smoothstep((t - delay) / 0.55);
    const unfolded = unfoldedCoord(i, n, 4);
    const secondary = ss[i] === 'C' ? lerp3(unfolded, point, 0.35) : lerp3(unfolded, point, 0.72);
    const collapsed = lerp3(secondary, scale(point, 1.35), 0.7);
    let a = unfolded;
    let b = secondary;
    let blend = smoothstep(stageFloat);
    if (stageFloat < 1) { a = unfolded; b = secondary; blend = smoothstep(stageFloat); }
    else if (stageFloat < 2) { a = secondary; b = collapsed; blend = smoothstep(stageFloat - 1); }
    else if (stageFloat < 3) { a = collapsed; b = point; blend = smoothstep(stageFloat - 2); }
    else { a = point; b = point; blend = 1; }
    const c = lerp3(a, b, Math.max(local * 0.35, blend));
    c.x += Math.sin(i * 1.5 + t * 8) * thermal * 7;
    c.y += Math.cos(i * 1.3 + t * 7) * thermal * 7;
    c.z += Math.sin(i * 0.7 + t * 5) * thermal * 5;
    return c;
  });
}

function parseColor(color) {
  const threeColor = new THREE.Color(color);
  return threeColor;
}

function disposeMesh(mesh) {
  if (!mesh) return;
  mesh.parent?.remove(mesh);
  mesh.geometry?.dispose();
  if (Array.isArray(mesh.material)) mesh.material.forEach((item) => item.dispose());
  else mesh.material?.dispose();
}

function tubeRadius(i) {
  const ss = currentStructure()?.ss?.[i] || 'C';
  if (state.representation === 'trace') return 1.2;
  if (ss === 'H') return 6.6;
  if (ss === 'E') return 7.4;
  return 2.35;
}

function buildTubeGeometry(coords) {
  const radial = 12;
  const { tangents, normals } = framesFor(coords);
  const n = coords.length;
  const positions = new Float32Array(n * radial * 3);
  const colors = new Float32Array(n * radial * 3);
  const indices = [];
  for (let i = 0; i < n; i += 1) {
    const tangent = tangents[i];
    const binormal = normalize(cross(tangent, normals[i]));
    const normal = normalize(cross(binormal, tangent));
    const radius = tubeRadius(i);
    const flatten = (currentStructure()?.ss?.[i] || 'C') === 'E' ? 0.35 : 1;
    const col = parseColor(colorForResidue(i, n));
    for (let k = 0; k < radial; k += 1) {
      const angle = (k / radial) * Math.PI * 2;
      const rx = Math.cos(angle) * radius;
      const ry = Math.sin(angle) * radius * flatten;
      const px = coords[i].x + normal.x * rx + binormal.x * ry;
      const py = coords[i].y + normal.y * rx + binormal.y * ry;
      const pz = coords[i].z + normal.z * rx + binormal.z * ry;
      const idx = (i * radial + k) * 3;
      positions[idx] = px; positions[idx + 1] = py; positions[idx + 2] = pz;
      colors[idx] = col.r; colors[idx + 1] = col.g; colors[idx + 2] = col.b;
    }
  }
  for (let i = 0; i < n - 1; i += 1) {
    for (let k = 0; k < radial; k += 1) {
      const a = i * radial + k;
      const b = i * radial + ((k + 1) % radial);
      const c = (i + 1) * radial + k;
      const d = (i + 1) * radial + ((k + 1) % radial);
      indices.push(a, c, b, b, c, d);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

function placeHtmlLabel(el, point, visible) {
  if (!el || !viewer.camera) return;
  if (!visible) { el.style.opacity = '0'; return; }
  const vector = new THREE.Vector3(point.x, point.y, point.z);
  viewer.protein.updateMatrixWorld();
  vector.applyMatrix4(viewer.protein.matrixWorld);
  vector.project(viewer.camera);
  const rect = canvasWrap.getBoundingClientRect();
  const x = (vector.x * 0.5 + 0.5) * rect.width;
  const y = (-vector.y * 0.5 + 0.5) * rect.height;
  const onScreen = vector.z > -1 && vector.z < 1;
  el.style.opacity = onScreen ? '1' : '0';
  el.style.transform = `translate(${x}px, ${y}px)`;
}

function render3d() {
  if (!viewer.renderer) return;
  const t = effectiveFoldT();
  const coords = coordsAt(t);
  const n = coords.length;
  if (!n) return;

  disposeMesh(viewer.ribbon);
  disposeMesh(viewer.atoms);
  disposeMesh(viewer.bonds);
  disposeMesh(viewer.highlight);

  const showRibbon = state.representation === 'cartoon' || state.representation === 'trace' || state.representation === 'surface';
  if (showRibbon) {
    const material = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.28,
      metalness: 0.12,
      transparent: state.representation === 'surface',
      opacity: state.representation === 'surface' ? 0.22 : 1,
    });
    viewer.ribbon = new THREE.Mesh(buildTubeGeometry(coords), material);
    viewer.protein.add(viewer.ribbon);
  }

  const showAtoms = state.representation === 'atoms' || state.representation === 'surface';
  if (showAtoms) {
    const sphere = new THREE.SphereGeometry(1, 18, 14);
    const material = new THREE.MeshStandardMaterial({
      roughness: 0.35,
      metalness: 0.08,
      transparent: state.representation === 'surface',
      opacity: state.representation === 'surface' ? 0.38 : 1,
      depthWrite: state.representation !== 'surface',
    });
    const mesh = new THREE.InstancedMesh(sphere, material, n);
    const dummy = new THREE.Object3D();
    const color = new THREE.Color();
    for (let i = 0; i < n; i += 1) {
      const aa = residueAt(i);
      const cls = aminoAcids[aa] || 'special';
      const radius = state.representation === 'surface' ? 11.5 : cls === 'hydrophobic' ? 4.8 : 3.6;
      dummy.position.set(coords[i].x, coords[i].y, coords[i].z);
      dummy.scale.setScalar(radius);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
      color.set(colorForResidue(i, n));
      mesh.setColorAt(i, color);
    }
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    viewer.atoms = mesh;
    viewer.protein.add(mesh);
  }

  if (state.showBonds && t > 0.28) {
    const pairs = hydrogenBonds(coords);
    if (pairs.length) {
      const positions = new Float32Array(pairs.length * 6);
      pairs.forEach(([a, b], i) => {
        positions.set([coords[a].x, coords[a].y, coords[a].z, coords[b].x, coords[b].y, coords[b].z], i * 6);
      });
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      viewer.bonds = new THREE.LineSegments(geometry, new THREE.LineBasicMaterial({ color: 0x71d7e1, transparent: true, opacity: 0.55 }));
      viewer.protein.add(viewer.bonds);
    }
  }

  if (state.hoverIndex >= 0 && coords[state.hoverIndex]) {
    const hover = coords[state.hoverIndex];
    viewer.highlight = new THREE.Mesh(
      new THREE.SphereGeometry(8.5, 20, 16),
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.18 })
    );
    viewer.highlight.position.set(hover.x, hover.y, hover.z);
    viewer.protein.add(viewer.highlight);
  }

  const showNotes = state.showAnnotations;
  placeHtmlLabel($('#labelN'), coords[0], showNotes);
  placeHtmlLabel($('#labelC'), coords[n - 1], showNotes);
  const core = coords[Math.floor(n * 0.52)];
  placeHtmlLabel($('#labelCore'), core, showNotes && t > 0.55 && state.mode === 'fold');
  viewer.lastCoords = coords;
}

function render3dFrame() {
  if (!viewer.renderer) {
    render2d();
    return;
  }
  const rect = canvasWrap.getBoundingClientRect();
  const width = Math.max(1, Math.floor(rect.width));
  const height = Math.max(1, Math.floor(rect.height));
  viewer.renderer.setSize(width, height, false);
  viewer.camera.aspect = width / height;
  viewer.camera.position.set(0, 36, 620 / state.zoom);
  viewer.camera.lookAt(0, 0, 0);
  viewer.camera.updateProjectionMatrix();
  if (state.view === 'top') viewer.protein.rotation.set(-Math.PI / 2, 0, 0);
  else if (state.view === 'side') viewer.protein.rotation.set(0, Math.PI / 2, 0);
  else viewer.protein.rotation.set(state.rotation.x, state.rotation.y, 0);
  const cube = $('#orientationCube');
  if (cube) cube.style.transform = `rotateX(${-state.rotation.x * 28}deg) rotateY(${state.rotation.y * 28}deg)`;
  const coords = viewer.lastCoords;
  if (coords?.length) {
    placeHtmlLabel($('#labelN'), coords[0], state.showAnnotations);
    placeHtmlLabel($('#labelC'), coords[coords.length - 1], state.showAnnotations);
    const core = coords[Math.floor(coords.length * 0.52)];
    placeHtmlLabel($('#labelCore'), core, state.showAnnotations && effectiveFoldT() > 0.55 && state.mode === 'fold');
  }
  viewer.renderer.render(viewer.scene, viewer.camera);
}

function rotateFor2d(point) {
  let rotationX = state.rotation.x;
  let rotationY = state.rotation.y;
  if (state.view === 'top') { rotationX = -Math.PI / 2; rotationY = 0; }
  if (state.view === 'side') { rotationX = 0; rotationY = Math.PI / 2; }
  const cosX = Math.cos(rotationX); const sinX = Math.sin(rotationX);
  const cosY = Math.cos(rotationY); const sinY = Math.sin(rotationY);
  const y = point.y * cosX - point.z * sinX;
  const z = point.y * sinX + point.z * cosX;
  return { x: point.x * cosY + z * sinY, y, z: -point.x * sinY + z * cosY };
}

function place2dLabel(element, point, visible, width, height) {
  if (!element) return;
  const onScreen = visible && point.x > 0 && point.x < width && point.y > 0 && point.y < height;
  element.style.opacity = onScreen ? '1' : '0';
  if (onScreen) element.style.transform = `translate(${point.x}px, ${point.y}px)`;
}

function catmullRomPoint(p0, p1, p2, p3, t) {
  const t2 = t * t;
  const t3 = t2 * t;
  const component = (a, b, c, d) => 0.5 * (
    (2 * b)
    + (-a + c) * t
    + (2 * a - 5 * b + 4 * c - d) * t2
    + (-a + 3 * b - 3 * c + d) * t3
  );
  return {
    x: component(p0.x, p1.x, p2.x, p3.x),
    y: component(p0.y, p1.y, p2.y, p3.y),
    z: component(p0.z, p1.z, p2.z, p3.z),
  };
}

function sampleBackbone(coords, steps = 3) {
  if (coords.length < 2) return coords.map((point, index) => ({ ...point, index }));
  const samples = [];
  for (let i = 0; i < coords.length - 1; i += 1) {
    const p0 = coords[Math.max(0, i - 1)];
    const p1 = coords[i];
    const p2 = coords[i + 1];
    const p3 = coords[Math.min(coords.length - 1, i + 2)];
    const gap = dist(p1, p2);
    if (gap > 70) {
      samples.push({ ...p1, index: i, breakAfter: true });
      continue;
    }
    for (let step = 0; step < steps; step += 1) {
      const t = step / steps;
      samples.push({ ...catmullRomPoint(p0, p1, p2, p3, t), index: Math.min(coords.length - 1, i + Math.round(t)) });
    }
  }
  samples.push({ ...coords[coords.length - 1], index: coords.length - 1 });
  return samples;
}

function projectedBackbone(coords, width, height) {
  const secondary = currentStructure()?.ss || [];
  const foldT = effectiveFoldT();
  const prepared = coords.map((point, index) => {
    if (secondary[index] !== 'E' || foldT < 0.35) return point;
    const neighbours = [index - 1, index, index + 1]
      .filter((candidate) => candidate >= 0 && candidate < coords.length && secondary[candidate] === 'E')
      .map((candidate) => coords[candidate]);
    return neighbours.reduce((sum, candidate) => add(sum, scale(candidate, 1 / neighbours.length)), { x: 0, y: 0, z: 0 });
  });
  const sampled = sampleBackbone(prepared, 4);
  const rotated = sampled.map((point) => ({ ...rotateFor2d(point), index: point.index, breakAfter: point.breakAfter }));
  const xs = rotated.map((point) => point.x);
  const ys = rotated.map((point) => point.y);
  const zs = rotated.map((point) => point.z);
  const minX = Math.min(...xs); const maxX = Math.max(...xs);
  const minY = Math.min(...ys); const maxY = Math.max(...ys);
  const minZ = Math.min(...zs); const maxZ = Math.max(...zs);
  const centerX = (minX + maxX) / 2;
  const centerY = (minY + maxY) / 2;
  const centerZ = (minZ + maxZ) / 2;
  const fit = Math.min((width * 0.88) / Math.max(1, maxX - minX), (height * 0.82) / Math.max(1, maxY - minY)) * state.zoom;
  const depthRange = Math.max(1, maxZ - minZ);
  return {
    fit,
    minZ,
    maxZ,
    points: rotated.map((point) => {
      const perspective = clamp(1 + ((point.z - centerZ) / depthRange) * 0.15, 0.84, 1.16);
      return {
        index: point.index,
        x: width / 2 + (point.x - centerX) * fit * perspective,
        y: height / 2 - (point.y - centerY) * fit * perspective,
        z: point.z,
        scale: perspective,
        breakAfter: point.breakAfter,
      };
    }),
  };
}

function cartoonWidth(ss, fit) {
  if (state.representation === 'trace') return clamp(3.2 * fit, 2.6, 5.2);
  const visualScale = clamp(fit, 0.88, 1.42);
  if (ss === 'H') return 14.5 * visualScale;
  if (ss === 'E') return 17.5 * visualScale;
  return 7.2 * visualScale;
}

function strokeSegment(context, a, b) {
  context.beginPath();
  context.moveTo(a.x, a.y);
  context.lineTo(b.x, b.y);
  context.stroke();
}

function strokePolyline(context, points) {
  if (points.length < 2) return;
  context.beginPath();
  context.moveTo(points[0].x, points[0].y);
  for (let i = 1; i < points.length; i += 1) context.lineTo(points[i].x, points[i].y);
  context.stroke();
}

function buildCartoonRuns(points, secondary, fit) {
  const runs = [];
  let run = null;
  for (let i = 0; i < points.length - 1; i += 1) {
    const point = points[i];
    if (point.breakAfter) { run = null; continue; }
    const residueIndex = point.index;
    const ss = secondary[residueIndex] || 'C';
    if (!run || run.ss !== ss) {
      run = { ss, points: [point, points[i + 1]], zSum: point.z + points[i + 1].z, count: 2, scaleSum: point.scale + points[i + 1].scale };
      runs.push(run);
    } else {
      run.points.push(points[i + 1]);
      run.zSum += points[i + 1].z;
      run.scaleSum += points[i + 1].scale;
      run.count += 1;
    }
  }
  return runs.map((item) => ({
    ...item,
    z: item.zSum / item.count,
    color: anatomyColor[item.ss] || anatomyColor.C,
    width: cartoonWidth(item.ss, fit) * (item.scaleSum / item.count),
  }));
}

function drawSheetArrow(context, segment) {
  const dx = segment.b.x - segment.a.x;
  const dy = segment.b.y - segment.a.y;
  const magnitude = Math.hypot(dx, dy) || 1;
  const ux = dx / magnitude; const uy = dy / magnitude;
  const nx = -uy; const ny = ux;
  const half = segment.width * 0.62;
  const tipX = segment.b.x + ux * segment.width * 0.66;
  const tipY = segment.b.y + uy * segment.width * 0.66;
  const baseX = segment.b.x - ux * segment.width * 0.45;
  const baseY = segment.b.y - uy * segment.width * 0.45;
  context.beginPath();
  context.moveTo(tipX, tipY);
  context.lineTo(baseX + nx * half, baseY + ny * half);
  context.lineTo(baseX - nx * half, baseY - ny * half);
  context.closePath();
  context.fill();
}

function render2d() {
  if (!ctx) return;
  const rect = canvasWrap.getBoundingClientRect();
  const width = Math.max(1, Math.floor(rect.width));
  const height = Math.max(1, Math.floor(rect.height));
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const pixelWidth = Math.floor(width * dpr);
  const pixelHeight = Math.floor(height * dpr);
  if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
    canvas.width = pixelWidth;
    canvas.height = pixelHeight;
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, width, height);

  const coords = coordsAt(effectiveFoldT());
  if (!coords.length) return;
  viewer.lastCoords = coords;
  const projection = projectedBackbone(coords, width, height);
  const { points, fit, minZ, maxZ } = projection;
  const ss = currentStructure()?.ss || [];

  if (effectiveFoldT() > 0.55) {
    const xValues = points.map((point) => point.x);
    const yValues = points.map((point) => point.y);
    const proteinWidth = Math.max(...xValues) - Math.min(...xValues);
    const proteinBottom = Math.max(...yValues);
    ctx.save();
    ctx.filter = 'blur(18px)';
    ctx.globalAlpha = 0.2;
    ctx.fillStyle = '#071827';
    ctx.beginPath();
    ctx.ellipse(width / 2, Math.min(height - 28, proteinBottom + 34), proteinWidth * 0.27, 15, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  if (state.representation !== 'atoms') {
    const segments = [];
    for (let i = 0; i < points.length - 1; i += 1) {
      if (points[i].breakAfter) continue;
      const residueIndex = clamp(points[i].index, 0, coords.length - 1);
      const secondary = ss[residueIndex] || 'C';
      const nextSecondary = ss[Math.min(coords.length - 1, residueIndex + 1)] || 'C';
      segments.push({
        a: points[i],
        b: points[i + 1],
        z: (points[i].z + points[i + 1].z) / 2,
        residueIndex,
        ss: secondary,
        sheetEnd: secondary === 'E' && nextSecondary !== 'E',
        color: colorForResidue(residueIndex, coords.length),
        width: cartoonWidth(secondary, fit) * ((points[i].scale + points[i + 1].scale) / 2),
      });
    }
    if (state.mode === 'anatomy') {
      const runs = buildCartoonRuns(points, ss, fit).sort((a, b) => a.z - b.z);
      for (const run of runs) {
        const depth = clamp((run.z - minZ) / Math.max(1, maxZ - minZ), 0, 1);
        const surfaceAlpha = state.representation === 'surface' ? 0.4 : 1;
        ctx.lineCap = run.ss === 'E' ? 'butt' : 'round';

        ctx.globalAlpha = (0.12 + depth * 0.1) * surfaceAlpha;
        ctx.strokeStyle = '#04111d';
        ctx.lineWidth = run.width + Math.max(1.5, run.width * 0.1);
        strokePolyline(ctx, run.points);

        ctx.globalAlpha = (0.86 + depth * 0.14) * surfaceAlpha;
        ctx.strokeStyle = run.color;
        ctx.lineWidth = run.width;
        strokePolyline(ctx, run.points);

        ctx.globalAlpha = (0.05 + depth * 0.07) * surfaceAlpha;
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = Math.max(0.8, run.width * 0.06);
        strokePolyline(ctx, run.points);

        if (run.ss === 'E' && state.representation === 'cartoon' && run.points.length > 2) {
          ctx.globalAlpha = surfaceAlpha;
          ctx.fillStyle = run.color;
          drawSheetArrow(ctx, {
            a: run.points[run.points.length - 2],
            b: run.points[run.points.length - 1],
            width: run.width,
          });
        }
      }
    } else {
      segments.sort((a, b) => a.z - b.z);
      for (const segment of segments) {
        const depth = clamp((segment.z - minZ) / Math.max(1, maxZ - minZ), 0, 1);
        const surfaceAlpha = state.representation === 'surface' ? 0.4 : 1;
        ctx.lineCap = segment.ss === 'E' ? 'butt' : 'round';
        ctx.globalAlpha = (0.82 + depth * 0.18) * surfaceAlpha;
        ctx.strokeStyle = segment.color;
        ctx.lineWidth = segment.width;
        strokeSegment(ctx, segment.a, segment.b);
      }
    }
  }

  if (state.representation === 'atoms' || state.representation === 'surface') {
    const seenResidues = new Set();
    const sorted = points.filter((point) => {
      if (seenResidues.has(point.index)) return false;
      seenResidues.add(point.index);
      return true;
    }).sort((a, b) => a.z - b.z);
    for (const point of sorted) {
      const aa = residueAt(point.index);
      const cls = aminoAcids[aa] || 'special';
      const base = state.representation === 'surface' ? 10.5 : cls === 'hydrophobic' ? 4.8 : 3.7;
      const radius = Math.max(2.2, base * clamp(fit, 0.8, 1.45) * point.scale);
      ctx.globalAlpha = state.representation === 'surface' ? 0.34 : 0.94;
      const atomColor = colorForResidue(point.index, coords.length);
      const atomGradient = ctx.createRadialGradient(point.x - radius * 0.32, point.y - radius * 0.38, radius * 0.08, point.x, point.y, radius);
      atomGradient.addColorStop(0, '#ffffff');
      atomGradient.addColorStop(0.25, atomColor);
      atomGradient.addColorStop(1, '#092134');
      ctx.fillStyle = atomGradient;
      ctx.beginPath();
      ctx.arc(point.x, point.y, radius, 0, Math.PI * 2);
      ctx.fill();
      if (state.representation === 'atoms') {
        ctx.globalAlpha = 0.4;
        ctx.strokeStyle = '#dbe9ff';
        ctx.lineWidth = 0.7;
        ctx.stroke();
      }
    }
  }

  if (state.showBonds && effectiveFoldT() > 0.28) {
    ctx.globalAlpha = 0.52;
    ctx.strokeStyle = '#71d7e1';
    ctx.lineWidth = 1;
    ctx.setLineDash([4, 5]);
    for (const [a, b] of hydrogenBonds(coords)) {
      const pointA = points.find((point) => point.index === a);
      const pointB = points.find((point) => point.index === b);
      if (!pointA || !pointB) continue;
      ctx.beginPath();
      ctx.moveTo(pointA.x, pointA.y);
      ctx.lineTo(pointB.x, pointB.y);
      ctx.stroke();
    }
    ctx.setLineDash([]);
  }

  const hoverPoint = points.find((point) => point.index === state.hoverIndex);
  if (state.hoverIndex >= 0 && hoverPoint) {
    const point = hoverPoint;
    ctx.globalAlpha = 0.8;
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(point.x, point.y, 10, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.restore();

  const coreIndex = Math.floor(coords.length * 0.52);
  const corePoint = points.find((point) => point.index >= coreIndex) || points[Math.floor(points.length * 0.52)];
  place2dLabel($('#labelN'), points[0], state.showAnnotations, width, height);
  place2dLabel($('#labelC'), points[points.length - 1], state.showAnnotations, width, height);
  place2dLabel($('#labelCore'), corePoint, state.showAnnotations && effectiveFoldT() > 0.55 && state.mode === 'fold', width, height);
  const cube = $('#orientationCube');
  if (cube) cube.style.transform = `rotateX(${-state.rotation.x * 28}deg) rotateY(${state.rotation.y * 28}deg)`;
}

function residueAt(index) {
  const sequence = currentStructure()?.sequence || '';
  return sequence[index] || 'X';
}

function colorForResidue(index, n) {
  const aa = residueAt(index);
  const cls = aminoAcids[aa] || 'special';
  const ss = currentStructure()?.ss?.[index] || 'C';
  if (state.mode === 'chemistry') return chemistryColor[cls];
  if (state.mode === 'anatomy') return anatomyColor[ss];
  if (cls === 'hydrophobic' && effectiveFoldT() > 0.42) return mixHex('#89aaff', '#e9b855', clamp((effectiveFoldT() - 0.42) / 0.4, 0, 1));
  return mixHex('#7ea8ff', '#efb951', index / Math.max(1, n - 1));
}

function hydrogenBonds(coords) {
  const ss = currentStructure()?.ss || [];
  const angstrom = currentStructure()?.displayScale || 1;
  const bonds = [];
  for (let i = 0; i < coords.length - 4; i += 1) {
    const d = dist(coords[i], coords[i + 4]) / angstrom;
    if (ss[i] === 'H' && ss[i + 4] === 'H' && d < 7.2) bonds.push([i, i + 4]);
  }
  for (let i = 0; i < coords.length; i += 1) {
    if (ss[i] !== 'E') continue;
    for (let j = i + 3; j < Math.min(coords.length, i + 18); j += 1) {
      if (ss[j] !== 'E') continue;
      const d = dist(coords[i], coords[j]) / angstrom;
      if (d > 4.2 && d < 7.4) bonds.push([i, j]);
    }
  }
  return bonds.slice(0, 80);
}

function draw() {
  if (viewer.renderer) {
    render3d();
    render3dFrame();
  } else render2d();
}

function resizeCanvas() {
  draw();
}

function currentStageIndex() { return Math.min(4, Math.floor(effectiveFoldT() * 4.999)); }

function updateMetrics() {
  const t = effectiveFoldT();
  const coords = coordsAt(t);
  const native = currentStructure()?.coords || coords;
  const mean = coords.reduce((acc, p) => add(acc, scale(p, 1 / coords.length)), { x: 0, y: 0, z: 0 });
  const rgDisplay = Math.sqrt(coords.reduce((sum, p) => sum + (p.x - mean.x) ** 2 + (p.y - mean.y) ** 2 + (p.z - mean.z) ** 2, 0) / coords.length);
  const scaleToA = currentStructure()?.displayScale || 1;
  const rg = rgDisplay / scaleToA;
  const rmsd = Math.sqrt(coords.reduce((sum, p, i) => sum + dist(p, native[i]) ** 2, 0) / coords.length) / scaleToA;
  const sasa = Math.max(18, 24 + (1 - t) * 64);
  const hBonds = hydrogenBonds(coords).length;
  const metrics = [
    ['RMSD', rmsd.toFixed(1), 'Å', 'distance to native', '#86aaff'],
    ['Radius of gyration', rg.toFixed(1), 'Å', 'chain compactness', '#66d5ad'],
    ['Solvent-accessible area', sasa.toFixed(0), 'nm²', 'surface exposed', '#e2aa5c'],
    ['Hydrogen bonds', hBonds, '', 'native-like contacts', '#71d7e1'],
  ];
  $('#metricsGrid').innerHTML = metrics.map(([name, value, unit, note, color]) => `<div class="metric" style="--metric-color:${color}"><div class="metric-name">${name}</div><div class="metric-value">${value}<span class="metric-unit">${unit}</span></div><div class="metric-note">${note}</div></div>`).join('');
}

function renderLibrary(filter = '') {
  const query = filter.trim().toLowerCase();
  const visible = proteins.filter((p) => `${p.name} ${p.id} ${p.tag}`.toLowerCase().includes(query));
  $('#proteinCount').textContent = visible.length;
  $('#proteinList').innerHTML = visible.map((protein) => `<button class="protein-item ${protein.id === state.protein.id ? 'active' : ''}" data-protein="${protein.id}" type="button"><span class="protein-orb" style="--orb-light:${protein.color[0]};--orb-dark:${protein.color[1]}">${protein.id.slice(-2)}</span><span><span class="protein-name">${protein.name}</span><span class="protein-meta">${protein.id} · ${protein.length} aa</span></span><span class="protein-tag">${protein.tag}</span></button>`).join('') || '<p class="library-note">No matching proteins.</p>';
  document.querySelectorAll('[data-protein]').forEach((button) => button.addEventListener('click', () => { selectProtein(button.dataset.protein); }));
}

function renderForces() {
  const structure = currentStructure();
  const t = effectiveFoldT();
  const coords = coordsAt(t);
  const seq = structure?.sequence || '';
  const n = seq.length || state.protein.length;
  const cys = (seq.match(/C/g) || []).length;
  const charged = [...seq].filter((aa) => aminoAcids[aa] === 'charged').length;
  const items = [
    ['↝', 'H-bonds', hydrogenBonds(coords).length, '#71d7e1'],
    ['◌', 'Contacts', Math.round(n * (0.18 + 0.55 * t)), '#80a7ff'],
    ['±', 'Salt bridges', Math.round(charged * 0.08 * t), '#b99af5'],
    ['S—S', 'Disulfides', state.protein.id === '1EJG' ? Math.round(Math.min(3, Math.max(0, cys / 2))) : Math.round((cys / 4) * t), '#e5a467'],
  ];
  $('#forceGrid').innerHTML = items.map(([icon, name, value, color]) => `<div class="force-item" style="--force:${color}"><span class="force-icon">${icon}</span><span>${name}<strong>${value}</strong></span></div>`).join('');
}

function legendForMode() {
  if (state.mode === 'anatomy') {
    return [
      [anatomyColor.H, 'alpha helix'],
      [anatomyColor.E, 'beta sheet'],
      [anatomyColor.C, 'loop'],
    ];
  }
  if (state.mode === 'chemistry') {
    return [
      ['#d69a43', 'hydrophobic'],
      ['#62c4c5', 'polar'],
      ['#9c91e2', 'charged'],
      ['#dc8068', 'special'],
    ];
  }
  return [
    ['#80a7ff', 'backbone'],
    ['#efb951', 'hydrophobic core'],
  ];
}

function renderLegends() {
  $('#legendChips').innerHTML = legendForMode().map(([color, label]) => `<span class="overlay-chip"><span class="legend-swatch" style="background:${color}"></span>${label}</span>`).join('');
  $('#sequenceLegend').innerHTML = legendForMode().map(([color, label]) => `<span><i style="background:${color}"></i>${label}</span>`).join('');
}

function renderSequence() {
  const structure = currentStructure();
  const seq = structure?.sequence || '';
  const residueCount = seq.length || state.protein.length;
  $('#sequenceHeading').textContent = `${residueCount} residues`;
  const limit = Math.min(residueCount, 180);
  $('#sequenceTrack').innerHTML = Array.from({ length: limit }, (_, i) => {
    const aa = seq[i] || 'X';
    const cls = aminoAcids[aa] || 'special';
    const ss = structure?.ss?.[i] || 'C';
    const tone = state.mode === 'anatomy' ? (ss === 'H' ? 'helix' : ss === 'E' ? 'sheet' : 'coil') : cls;
    return `<button class="residue ${tone}" type="button" data-index="${i}" data-aa="${aa}">${aa}</button>`;
  }).join('');
  document.querySelectorAll('.residue').forEach((residue) => {
    residue.addEventListener('mouseenter', () => {
      state.hoverIndex = Number(residue.dataset.index);
      const aa = residue.dataset.aa;
      const cls = aminoAcids[aa] || 'special';
      const ss = currentStructure()?.ss?.[state.hoverIndex] || 'C';
      const ssName = ss === 'H' ? 'helix' : ss === 'E' ? 'sheet' : 'coil';
      $('#sequenceTooltip').textContent = `Residue ${state.hoverIndex + 1} · ${aa} · ${cls} · ${ssName}`;
      residue.classList.add('hot');
      draw();
    });
    residue.addEventListener('mouseleave', () => {
      residue.classList.remove('hot');
      state.hoverIndex = -1;
      draw();
    });
  });
}

function renderStages() {
  const index = currentStageIndex();
  const stage = stages[index];
  $('#stageTitle').textContent = stage.name;
  $('#stageDescription').textContent = state.mode === 'anatomy' ? stage.anatomy : state.mode === 'chemistry' ? stage.chemistry : stage.description;
  $('#stageEyebrow').textContent = state.mode === 'fold' ? 'Current stage' : state.mode === 'anatomy' ? 'Anatomy lens' : 'Chemistry lens';
  $('#stageProgressFill').style.width = `${stage.progress}%`;
  $('#stageLabels').innerHTML = stages.map((item, i) => `<div class="stage-label ${i <= index ? 'active' : ''}">${item.short}<small>${item.progress}%</small></div>`).join('');
  const t = effectiveFoldT();
  $('#funnelBead').style.left = `${24 + t * 28}%`;
  $('#funnelBead').style.top = `${24 + t * 58}%`;
}

function renderDataStatus() {
  const badge = $('#modelBadge');
  const structure = currentStructure();
  const viewMode = viewer.renderer ? 'WebGL 3D' : 'depth cartoon';
  if (!structure) badge.innerHTML = '<span class="live-dot"></span>Loading structure…';
  else if (structure.source === 'local-pdb') badge.innerHTML = `<span class="live-dot"></span>Local PDB ${state.protein.id} · ${viewMode}`;
  else if (structure.source === 'pdb') badge.innerHTML = `<span class="live-dot"></span>PDB ${state.protein.id} · ${viewMode}`;
  else badge.innerHTML = `<span class="live-dot"></span>Teaching model · ${viewMode}`;
}

function updateView() {
  renderStages();
  renderForces();
  updateMetrics();
  renderDataStatus();
  draw();
}

function setPosition(position) {
  state.position = clamp(position, 0, 100);
  $('#timelineSlider').value = state.position;
  updateView();
}

function applyMode() {
  const hints = {
    fold: 'Drag to rotate · scroll to zoom · space to play',
    anatomy: 'Color by helix / sheet / loop from PDB secondary-structure records',
    chemistry: 'Residue colors show side-chain chemistry',
  };
  $('#canvasHint').textContent = hints[state.mode];
  renderLegends();
  renderSequence();
  updateView();
}

let proteinLoad = 0;
async function selectProtein(id) {
  const protein = proteins.find((item) => item.id === id);
  if (!protein) return;
  const loadId = ++proteinLoad;
  state.protein = protein;
  state.position = 0;
  state.hoverIndex = -1;
  $('#viewerTitle').textContent = protein.name;
  $('#viewerPdb').textContent = protein.id;
  $('#meltingValue').textContent = protein.melt;
  $('#temperatureSlider').value = 292;
  $('#temperatureValue').textContent = 292;
  $('#canvasLoading').textContent = id === '1UBI' || id === '3ENL' ? 'Loading local structure…' : 'Trying PDB once…';
  $('#canvasLoading').classList.remove('hidden');
  renderLibrary($('#proteinSearch').value);
  if (!state.structures.has(id)) state.structures.set(id, await loadPdb(protein));
  if (loadId !== proteinLoad) return;
  $('#canvasLoading').classList.add('hidden');
  renderLibrary($('#proteinSearch').value);
  renderSequence();
  applyMode();
}

function togglePlay() {
  state.playing = !state.playing;
  $('#playLabel').textContent = state.playing ? 'Pause' : 'Play';
  $('.play-icon').textContent = state.playing ? 'Ⅱ' : '▶';
  if (state.playing) {
    clearInterval(state.timer);
    state.timer = setInterval(() => {
      const next = state.position + 0.72 * state.speed;
      if (next >= 100) { setPosition(100); togglePlay(); }
      else setPosition(next);
    }, 40);
  } else clearInterval(state.timer);
}

$('#timelineSlider').addEventListener('input', (event) => setPosition(Number(event.target.value)));
$('#jumpStart').addEventListener('click', () => setPosition(0));
$('#jumpEnd').addEventListener('click', () => setPosition(100));
$('#stepBack').addEventListener('click', () => setPosition(state.position - 25));
$('#stepForward').addEventListener('click', () => setPosition(state.position + 25));
$('#playButton').addEventListener('click', togglePlay);
$('#speedSelect').addEventListener('change', (event) => {
  state.speed = Number(event.target.value);
  if (state.playing) { togglePlay(); togglePlay(); }
});
$('#proteinSearch').addEventListener('input', (event) => renderLibrary(event.target.value));
document.querySelectorAll('.mode-tab').forEach((button) => button.addEventListener('click', () => {
  document.querySelectorAll('.mode-tab').forEach((item) => item.classList.remove('active'));
  button.classList.add('active');
  state.mode = button.dataset.mode;
  applyMode();
}));
document.querySelectorAll('.segment').forEach((button) => button.addEventListener('click', () => {
  document.querySelectorAll('.segment').forEach((item) => item.classList.remove('active'));
  button.classList.add('active');
  state.representation = button.dataset.representation;
  draw();
}));
document.querySelectorAll('.view-button').forEach((button) => button.addEventListener('click', () => {
  document.querySelectorAll('.view-button').forEach((item) => item.classList.remove('active'));
  button.classList.add('active');
  state.view = button.dataset.view === 'reset' ? 'front' : button.dataset.view;
  if (button.dataset.view === 'reset') { state.rotation = { x: -0.28, y: 0.55 }; state.zoom = 1; }
  render3dFrame();
}));
$('#bondsToggle').addEventListener('change', (event) => { state.showBonds = event.target.checked; draw(); });
$('#annotationsToggle').addEventListener('change', (event) => { state.showAnnotations = event.target.checked; draw(); });
$('#autoRotateButton').addEventListener('click', (event) => {
  state.autoRotate = !state.autoRotate;
  event.currentTarget.classList.toggle('active', state.autoRotate);
});
$('#temperatureSlider').addEventListener('input', (event) => {
  $('#temperatureValue').textContent = event.target.value;
  updateView();
});

let dragging = false;
let lastPointer = { x: 0, y: 0 };
canvasWrap.addEventListener('pointerdown', (event) => {
  dragging = true;
  lastPointer = { x: event.clientX, y: event.clientY };
  canvasWrap.setPointerCapture(event.pointerId);
  state.view = 'front';
  document.querySelectorAll('.view-button').forEach((item) => item.classList.toggle('active', item.dataset.view === 'front'));
});
canvasWrap.addEventListener('pointermove', (event) => {
  if (!dragging) return;
  state.rotation.y += (event.clientX - lastPointer.x) * 0.008;
  state.rotation.x += (event.clientY - lastPointer.y) * 0.008;
  lastPointer = { x: event.clientX, y: event.clientY };
  render3dFrame();
});
canvasWrap.addEventListener('pointerup', () => { dragging = false; });
canvasWrap.addEventListener('pointercancel', () => { dragging = false; });
canvasWrap.addEventListener('wheel', (event) => {
  event.preventDefault();
  state.zoom = clamp(state.zoom - event.deltaY * 0.001, 0.55, 2.1);
  render3dFrame();
}, { passive: false });
document.addEventListener('keydown', (event) => {
  if (event.code === 'Space' && document.activeElement.tagName !== 'INPUT' && document.activeElement.tagName !== 'SELECT') {
    event.preventDefault();
    togglePlay();
  }
  if (event.key === 'ArrowRight') setPosition(state.position + 5);
  if (event.key === 'ArrowLeft') setPosition(state.position - 5);
});
const aboutDialog = $('#aboutDialog');
$('#aboutButton').addEventListener('click', () => aboutDialog.showModal());
$('#footerAbout').addEventListener('click', () => aboutDialog.showModal());
$('#closeAbout').addEventListener('click', () => aboutDialog.close());
setInterval(() => { if (state.autoRotate && !dragging) { state.rotation.y += 0.012; render3dFrame(); } }, 30);
window.addEventListener('resize', resizeCanvas);

renderLibrary();
renderLegends();
renderStages();

(async function boot() {
  const rendererReady = loadThreeOnce();
  $('#canvasLoading').textContent = 'Loading local 3ENL structure…';
  $('#canvasLoading').classList.remove('hidden');
  let first;
  try { first = await loadLocalEnolase(); } catch { first = fallbackStructure(state.protein); }
  state.structures.set(state.protein.id, first);
  await rendererReady;
  initViewer();
  $('#canvasLoading').classList.add('hidden');
  $('#viewerTitle').textContent = state.protein.name;
  $('#viewerPdb').textContent = state.protein.id;
  $('#meltingValue').textContent = state.protein.melt;
  $('#temperatureSlider').value = 300;
  $('#temperatureValue').textContent = 300;
  $('#timelineSlider').value = state.position;
  renderLibrary();
  renderSequence();
  applyMode();
  requestAnimationFrame(resizeCanvas);
}());
