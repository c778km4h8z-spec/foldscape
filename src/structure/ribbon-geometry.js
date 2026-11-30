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

function transportedFrames(curve, samples, residues) {
  const tangents = [];
  const normals = [];
  const binormals = [];
  let previousNormal = null;

  for (let sample = 0; sample <= samples; sample += 1) {
    const t = sample / samples;
    const tangent = curve.getTangentAt(t).normalize();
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
    tangents.push(tangent);
    normals.push(normal);
    binormals.push(binormal);
    previousNormal = normal.clone();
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

function ringPoint(angle, dimensions, normal, binormal) {
  // A superellipse: exponent 1 is a round tube, lower exponents give broad
  // flat ribbon faces with softly rounded edges.
  const cosine = Math.cos(angle);
  const sine = Math.sin(angle);
  const exponent = dimensions.exponent;
  const x = Math.sign(cosine) * Math.abs(cosine) ** exponent * dimensions.width;
  const y = Math.sign(sine) * Math.abs(sine) ** exponent * dimensions.depth;
  return normal.clone().multiplyScalar(x).addScaledVector(binormal, y);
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
  const points = residues.map(({ ca }) => new THREE.Vector3(ca.x, ca.y, ca.z));
  const curve = new THREE.CatmullRomCurve3(points, false, 'centripetal', 0.45);
  const samples = Math.max(2, (residues.length - 1) * samplesPerResidue);
  const frames = transportedFrames(curve, samples, residues);
  const positions = [];
  const colours = [];
  const residueIndices = [];
  const indices = [];
  const colour = new THREE.Color();

  for (let sample = 0; sample <= samples; sample += 1) {
    const t = sample / samples;
    const centre = curve.getPointAt(t);
    const floatingIndex = t * (residues.length - 1);
    const residue = residues[Math.min(residues.length - 1, Math.round(floatingIndex))];
    const dimensions = dimensionsFor(residues, floatingIndex, kind, options.formation);
    colour.set(residueColour(residue, colourMode, context));

    for (let side = 0; side < radialSegments; side += 1) {
      const angle = side / radialSegments * Math.PI * 2;
      const offset = ringPoint(angle, dimensions, frames.normals[sample], frames.binormals[sample]);
      positions.push(centre.x + offset.x, centre.y + offset.y, centre.z + offset.z);
      colours.push(colour.r, colour.g, colour.b);
      residueIndices.push(residue.index);
    }
  }

  for (let sample = 0; sample < samples; sample += 1) {
    const current = sample * radialSegments;
    const next = (sample + 1) * radialSegments;
    for (let side = 0; side < radialSegments; side += 1) {
      const following = (side + 1) % radialSegments;
      indices.push(current + side, next + side, next + following);
      indices.push(current + side, next + following, current + following);
    }
  }

  const firstCentre = positions.length / 3;
  positions.push(points[0].x, points[0].y, points[0].z);
  colour.set(residueColour(residues[0], colourMode, context));
  colours.push(colour.r, colour.g, colour.b);
  residueIndices.push(residues[0].index);
  appendCap(indices, 0, firstCentre, radialSegments, true);

  const lastCentre = positions.length / 3;
  const lastPoint = points.at(-1);
  positions.push(lastPoint.x, lastPoint.y, lastPoint.z);
  colour.set(residueColour(residues.at(-1), colourMode, context));
  colours.push(colour.r, colour.g, colour.b);
  residueIndices.push(residues.at(-1).index);
  appendCap(indices, samples * radialSegments, lastCentre, radialSegments);

  // Re-use an existing geometry (same residue list) so a folding animation
  // only uploads new vertex data instead of allocating buffers every frame.
  const existing = options.geometry;
  if (existing && existing.getAttribute('position')?.array.length === positions.length) {
    existing.getAttribute('position').array.set(positions);
    existing.getAttribute('position').needsUpdate = true;
    existing.getAttribute('color').array.set(colours);
    existing.getAttribute('color').needsUpdate = true;
    existing.computeVertexNormals();
    existing.computeBoundingSphere();
    existing.computeBoundingBox();
    return existing;
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colours, 3));
  geometry.setAttribute('residueIndex', new THREE.Float32BufferAttribute(residueIndices, 1));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
  geometry.computeBoundingBox();
  return geometry;
}

export function framesAreFinite(residues, samplesPerResidue = 4) {
  const points = residues.map(({ ca }) => new THREE.Vector3(ca.x, ca.y, ca.z));
  const curve = new THREE.CatmullRomCurve3(points, false, 'centripetal', 0.45);
  const samples = Math.max(2, (residues.length - 1) * samplesPerResidue);
  const frames = transportedFrames(curve, samples, residues);
  return [...frames.tangents, ...frames.normals, ...frames.binormals]
    .every((vector) => Number.isFinite(vector.x) && Number.isFinite(vector.y) && Number.isFinite(vector.z));
}
