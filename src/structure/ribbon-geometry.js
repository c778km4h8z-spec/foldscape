import * as THREE from 'three';
import { colourContext, residueColour } from './colours.js';

const UP = new THREE.Vector3(0, 1, 0);
const RIGHT = new THREE.Vector3(1, 0, 0);
const FORWARD = new THREE.Vector3(0, 0, 1);

function leastParallelAxis(tangent) {
  const axes = [RIGHT, UP, FORWARD];
  return axes.reduce((best, axis) => (
    Math.abs(axis.dot(tangent)) < Math.abs(best.dot(tangent)) ? axis : best
  ), axes[0]).clone();
}

function projectPerpendicular(vector, tangent) {
  return vector.clone().addScaledVector(tangent, -vector.dot(tangent));
}

function residuePlaneNormal(residue, tangent) {
  const anchor = residue.o || residue.c || residue.n;
  if (!anchor || !residue.ca) return null;
  const direction = new THREE.Vector3(
    anchor.x - residue.ca.x,
    anchor.y - residue.ca.y,
    anchor.z - residue.ca.z,
  );
  const projected = projectPerpendicular(direction, tangent);
  return projected.lengthSq() > 1e-7 ? projected.normalize() : null;
}

// Samples the centripetal Catmull-Rom spline evenly per residue (sample k
// lies at residue k / samplesPerResidue), so colours and widths line up
// with the residue they belong to.
function sampleCentres(residues, samples) {
  const points = residues.map(({ ca }) => new THREE.Vector3(ca.x, ca.y, ca.z));
  const curve = new THREE.CatmullRomCurve3(points, false, 'centripetal', 0.45);
  const centres = new Float64Array((samples + 1) * 3);
  const point = new THREE.Vector3();
  for (let sample = 0; sample <= samples; sample += 1) {
    curve.getPoint(sample / samples, point);
    centres[3 * sample] = point.x;
    centres[3 * sample + 1] = point.y;
    centres[3 * sample + 2] = point.z;
  }
  return centres;
}

function sampledTangents(centres, samples) {
  const tangents = [];
  for (let sample = 0; sample <= samples; sample += 1) {
    const before = Math.max(0, sample - 1);
    const after = Math.min(samples, sample + 1);
    const tangent = new THREE.Vector3(
      centres[3 * after] - centres[3 * before],
      centres[3 * after + 1] - centres[3 * before + 1],
      centres[3 * after + 2] - centres[3 * before + 2],
    );
    if (tangent.lengthSq() < 1e-12) tangent.copy(tangents.at(-1) || FORWARD);
    tangents.push(tangent.normalize());
  }
  return tangents;
}

function transportedFrames(tangents, residues) {
  const samples = tangents.length - 1;
  const normals = [];
  const binormals = [];
  let previousNormal = null;

  for (let sample = 0; sample <= samples; sample += 1) {
    const t = sample / samples;
    const tangent = tangents[sample];
    const residueIndex = Math.min(residues.length - 1, Math.round(t * (residues.length - 1)));
    const peptideNormal = residuePlaneNormal(residues[residueIndex], tangent);
    let normal;

    if (!previousNormal) {
      normal = peptideNormal || projectPerpendicular(leastParallelAxis(tangent), tangent).normalize();
    } else {
      normal = projectPerpendicular(previousNormal, tangent);
      if (normal.lengthSq() < 1e-7) normal = projectPerpendicular(leastParallelAxis(tangent), tangent);
      normal.normalize();
      if (peptideNormal) {
        if (normal.dot(peptideNormal) < 0) peptideNormal.negate();
        normal.lerp(peptideNormal, 0.24).normalize();
      }
      if (normal.dot(previousNormal) < 0) normal.negate();
    }

    const binormal = new THREE.Vector3().crossVectors(tangent, normal).normalize();
    normal.crossVectors(binormal, tangent).normalize();
    normals.push(normal);
    binormals.push(binormal);
    previousNormal = normal;
  }

  return { tangents, normals, binormals };
}

function sheetRunProgress(residues, index) {
  if (residues[index]?.secondary !== 'E') return null;
  let start = index;
  let end = index;
  while (start > 0 && residues[start - 1].secondary === 'E') start -= 1;
  while (end < residues.length - 1 && residues[end + 1].secondary === 'E') end += 1;
  return { start, end, progress: (index - start) / Math.max(1, end - start) };
}

const COIL_DIMENSIONS = Object.freeze({ width: 0.38, depth: 0.38, exponent: 1 });

function dimensionsFor(residues, floatingIndex, kind, formation) {
  if (kind === 'trace') return { width: 0.27, depth: 0.27, exponent: 1 };
  const index = Math.min(residues.length - 1, Math.max(0, Math.round(floatingIndex)));
  const secondary = residues[index].secondary;
  let dimensions;
  if (secondary === 'H') dimensions = { width: 1.12, depth: 0.46, exponent: 0.38 };
  else if (secondary === 'G') dimensions = { width: 0.92, depth: 0.41, exponent: 0.38 };
  else if (secondary === 'I') dimensions = { width: 1.18, depth: 0.48, exponent: 0.38 };
  else if (secondary === 'E') {
    const run = sheetRunProgress(residues, index);
    let width = 1.28;
    if (run && run.progress > 0.68) width = THREE.MathUtils.lerp(1.75, 0.18, (run.progress - 0.68) / 0.32);
    dimensions = { width, depth: 0.19, exponent: 0.38 };
  } else return COIL_DIMENSIONS;

  // While a helix or strand is still forming it starts as a thin coil tube
  // and widens into its ribbon.
  const formed = formation ? formation[residues[index].index] ?? 1 : 1;
  if (formed >= 1) return dimensions;
  const t = Math.max(0, formed);
  return {
    width: THREE.MathUtils.lerp(COIL_DIMENSIONS.width, dimensions.width, t),
    depth: THREE.MathUtils.lerp(COIL_DIMENSIONS.depth, dimensions.depth, t),
    exponent: THREE.MathUtils.lerp(1, dimensions.exponent, t),
  };
}

// A superellipse cross-section: exponent 1 is a round tube, lower exponents
// give broad flat ribbon faces with softly rounded edges. Returns, for each
// ring vertex, its offset in the (normal, binormal) frame and the outward
// surface normal (the superellipse gradient), so the mesh needs no
// per-frame normal recomputation.
function crossSection(dimensions, radialSegments) {
  const profile = new Float64Array(radialSegments * 4);
  const exponent = dimensions.exponent;
  for (let side = 0; side < radialSegments; side += 1) {
    const angle = side / radialSegments * Math.PI * 2;
    const cosine = Math.cos(angle);
    const sine = Math.sin(angle);
    const absCos = Math.abs(cosine);
    const absSin = Math.abs(sine);
    const gx = Math.sign(cosine) * absCos ** (2 - exponent) / dimensions.width;
    const gy = Math.sign(sine) * absSin ** (2 - exponent) / dimensions.depth;
    const length = Math.hypot(gx, gy) || 1;
    profile[4 * side] = Math.sign(cosine) * absCos ** exponent * dimensions.width;
    profile[4 * side + 1] = Math.sign(sine) * absSin ** exponent * dimensions.depth;
    profile[4 * side + 2] = gx / length;
    profile[4 * side + 3] = gy / length;
  }
  return profile;
}

function appendCap(indices, ringStart, centreIndex, radialSegments, reverse = false) {
  for (let side = 0; side < radialSegments; side += 1) {
    const next = ringStart + ((side + 1) % radialSegments);
    if (reverse) indices.push(centreIndex, next, ringStart + side);
    else indices.push(centreIndex, ringStart + side, next);
  }
}

export function buildBackboneGeometry(residues, options = {}) {
  const kind = options.kind || 'cartoon';
  const colourMode = options.colourMode || 'secondary';
  const samplesPerResidue = options.samplesPerResidue || (kind === 'trace' ? 3 : 5);
  const radialSegments = options.radialSegments || (kind === 'trace' ? 8 : 12);
  const context = options.context || colourContext({
    residues,
    atoms: residues.flatMap((residue) => residue.atoms),
    chains: [...new Set(residues.map(({ chainId }) => chainId))],
  });
  const samples = Math.max(2, (residues.length - 1) * samplesPerResidue);
  const centres = sampleCentres(residues, samples);
  const frames = transportedFrames(sampledTangents(centres, samples), residues);
  const vertexCount = (samples + 1) * radialSegments + 2;

  const existing = options.geometry;
  const reuse = existing && existing.getAttribute('position')?.count === vertexCount;
  const positions = reuse ? existing.getAttribute('position').array : new Float32Array(vertexCount * 3);
  const normals = reuse ? existing.getAttribute('normal').array : new Float32Array(vertexCount * 3);
  const colours = reuse ? existing.getAttribute('color').array : new Float32Array(vertexCount * 3);
  const residueIndices = reuse ? null : new Float32Array(vertexCount);

  // Per-residue colour and cross-section, looked up once instead of per sample.
  const colour = new THREE.Color();
  const residueColours = new Float32Array(residues.length * 3);
  const profiles = new Map();
  const residueProfiles = residues.map((residue, index) => {
    colour.set(residueColour(residue, colourMode, context));
    residueColours[3 * index] = colour.r;
    residueColours[3 * index + 1] = colour.g;
    residueColours[3 * index + 2] = colour.b;
    const dimensions = dimensionsFor(residues, index, kind, options.formation);
    const key = `${dimensions.width},${dimensions.depth},${dimensions.exponent}`;
    if (!profiles.has(key)) profiles.set(key, crossSection(dimensions, radialSegments));
    return profiles.get(key);
  });

  let vertex = 0;
  const write = (x, y, z, nx, ny, nz, residueIndex) => {
    positions[3 * vertex] = x;
    positions[3 * vertex + 1] = y;
    positions[3 * vertex + 2] = z;
    normals[3 * vertex] = nx;
    normals[3 * vertex + 1] = ny;
    normals[3 * vertex + 2] = nz;
    colours[3 * vertex] = residueColours[3 * residueIndex];
    colours[3 * vertex + 1] = residueColours[3 * residueIndex + 1];
    colours[3 * vertex + 2] = residueColours[3 * residueIndex + 2];
    if (residueIndices) residueIndices[vertex] = residues[residueIndex].index;
    vertex += 1;
  };

  for (let sample = 0; sample <= samples; sample += 1) {
    const residueIndex = Math.min(residues.length - 1, Math.round(sample / samples * (residues.length - 1)));
    const profile = residueProfiles[residueIndex];
    const normal = frames.normals[sample];
    const binormal = frames.binormals[sample];
    const cx = centres[3 * sample];
    const cy = centres[3 * sample + 1];
    const cz = centres[3 * sample + 2];
    for (let side = 0; side < radialSegments; side += 1) {
      const x = profile[4 * side];
      const y = profile[4 * side + 1];
      const gx = profile[4 * side + 2];
      const gy = profile[4 * side + 3];
      write(
        cx + normal.x * x + binormal.x * y,
        cy + normal.y * x + binormal.y * y,
        cz + normal.z * x + binormal.z * y,
        normal.x * gx + binormal.x * gy,
        normal.y * gx + binormal.y * gy,
        normal.z * gx + binormal.z * gy,
        residueIndex,
      );
    }
  }

  const firstTangent = frames.tangents[0];
  const lastTangent = frames.tangents[samples];
  write(centres[0], centres[1], centres[2], -firstTangent.x, -firstTangent.y, -firstTangent.z, 0);
  write(centres[3 * samples], centres[3 * samples + 1], centres[3 * samples + 2],
    lastTangent.x, lastTangent.y, lastTangent.z, residues.length - 1);

  // Re-use an existing geometry (same residue list) so a folding animation
  // only uploads new vertex data instead of allocating buffers every frame.
  if (reuse) {
    existing.getAttribute('position').needsUpdate = true;
    existing.getAttribute('normal').needsUpdate = true;
    existing.getAttribute('color').needsUpdate = true;
    updateBounds(existing, positions);
    return existing;
  }

  const indices = [];
  for (let sample = 0; sample < samples; sample += 1) {
    const current = sample * radialSegments;
    const next = (sample + 1) * radialSegments;
    for (let side = 0; side < radialSegments; side += 1) {
      const following = (side + 1) % radialSegments;
      // Counter-clockwise seen from outside, matching the outward normals.
      indices.push(current + side, next + following, next + side);
      indices.push(current + side, current + following, next + following);
    }
  }
  const firstCentre = (samples + 1) * radialSegments;
  appendCap(indices, 0, firstCentre, radialSegments, true);
  appendCap(indices, samples * radialSegments, firstCentre + 1, radialSegments);

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geometry.setAttribute('color', new THREE.BufferAttribute(colours, 3));
  geometry.setAttribute('residueIndex', new THREE.BufferAttribute(residueIndices, 1));
  geometry.setIndex(indices);
  updateBounds(geometry, positions);
  return geometry;
}

// Box and sphere straight from the vertex array (picking relies on both).
function updateBounds(geometry, positions) {
  let minX = Infinity; let minY = Infinity; let minZ = Infinity;
  let maxX = -Infinity; let maxY = -Infinity; let maxZ = -Infinity;
  for (let k = 0; k < positions.length; k += 3) {
    const x = positions[k]; const y = positions[k + 1]; const z = positions[k + 2];
    if (x < minX) minX = x; if (x > maxX) maxX = x;
    if (y < minY) minY = y; if (y > maxY) maxY = y;
    if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
  }
  geometry.boundingBox ??= new THREE.Box3();
  geometry.boundingBox.min.set(minX, minY, minZ);
  geometry.boundingBox.max.set(maxX, maxY, maxZ);
  geometry.boundingSphere ??= new THREE.Sphere();
  const centre = geometry.boundingBox.getCenter(geometry.boundingSphere.center);
  let radiusSq = 0;
  for (let k = 0; k < positions.length; k += 3) {
    const dx = positions[k] - centre.x; const dy = positions[k + 1] - centre.y; const dz = positions[k + 2] - centre.z;
    radiusSq = Math.max(radiusSq, dx * dx + dy * dy + dz * dz);
  }
  geometry.boundingSphere.radius = Math.sqrt(radiusSq);
}

export function framesAreFinite(residues, samplesPerResidue = 4) {
  const samples = Math.max(2, (residues.length - 1) * samplesPerResidue);
  const frames = transportedFrames(sampledTangents(sampleCentres(residues, samples), samples), residues);
  return [...frames.tangents, ...frames.normals, ...frames.binormals]
    .every((vector) => Number.isFinite(vector.x) && Number.isFinite(vector.y) && Number.isFinite(vector.z));
}
