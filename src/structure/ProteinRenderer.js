import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { MarchingCubes } from 'three/addons/objects/MarchingCubes.js';
import { atomColour, colourContext, VDW_RADII } from './colours.js';
import { backboneChains, inferCovalentBonds } from './pdb.js';
import { buildBackboneGeometry } from './ribbon-geometry.js';
import { mixFoldTint, mixSelectionTint, residueSelectionWeight } from './selection-highlight.js';
import {
  cloneStructureForMotion, foldPathwayFor, poseStructure, restoreNativePose,
} from '../folding/fold-pathway.js';

const Y_AXIS = new THREE.Vector3(0, 1, 0);
const POINTER_INTERVAL_MS = 1000 / 30;
const THERMAL_INTERVAL_MS = 1000 / 30;
// The surface is re-meshed at most this often while folding; the gap grows
// with how long the last re-mesh took so slow machines keep a steady frame.
const SURFACE_INTERVAL_MS = 66;
const SURFACE_INTERVAL_MAX_MS = 220;

function prefersReducedMotion() {
  return Boolean(globalThis.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches);
}

function boundsOfAtoms(atoms) {
  const min = { x: Infinity, y: Infinity, z: Infinity };
  const max = { x: -Infinity, y: -Infinity, z: -Infinity };
  atoms.forEach(({ x, y, z }) => {
    min.x = Math.min(min.x, x); min.y = Math.min(min.y, y); min.z = Math.min(min.z, z);
    max.x = Math.max(max.x, x); max.y = Math.max(max.y, y); max.z = Math.max(max.z, z);
  });
  return {
    min,
    max,
    center: { x: (min.x + max.x) / 2, y: (min.y + max.y) / 2, z: (min.z + max.z) / 2 },
    size: { x: max.x - min.x, y: max.y - min.y, z: max.z - min.z },
  };
}

function mostFrequent(values) {
  const counts = new Map();
  values.forEach((value) => counts.set(value, (counts.get(value) ?? 0) + 1));
  return [...counts.entries()].sort((first, second) => second[1] - first[1])[0]?.[0] ?? null;
}

export function nearestResidueToPoint(structure, point) {
  let closestAtom = null;
  let closestDistanceSquared = Infinity;
  structure?.atoms?.forEach((atom) => {
    if (atom.element === 'H') return;
    const dx = atom.x - point.x;
    const dy = atom.y - point.y;
    const dz = atom.z - point.z;
    const distanceSquared = dx * dx + dy * dy + dz * dz;
    if (distanceSquared < closestDistanceSquared) {
      closestDistanceSquared = distanceSquared;
      closestAtom = atom;
    }
  });
  return closestAtom ? structure.residues[closestAtom.residueIndex] ?? null : null;
}

function disposeObject(object) {
  object.traverse((child) => {
    child.geometry?.dispose?.();
    if (Array.isArray(child.material)) child.material.forEach((material) => material.dispose?.());
    else child.material?.dispose?.();
  });
}

function materialForRibbon(kind = 'cartoon') {
  return new THREE.MeshPhysicalMaterial({
    vertexColors: true,
    roughness: kind === 'trace' ? 0.38 : 0.28,
    metalness: 0.01,
    clearcoat: kind === 'trace' ? 0.22 : 0.5,
    clearcoatRoughness: 0.24,
    side: THREE.DoubleSide,
  });
}

function addSpatialSelectionShader(material) {
  const selectionUniforms = {
    selectionActive: { value: 0 },
    selectionCentre: { value: new THREE.Vector3() },
    selectionRadius: { value: 0.1 },
  };
  material.userData.selectionUniforms = selectionUniforms;
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, selectionUniforms);
    shader.vertexShader = `varying vec3 vSelectionLocalPosition;\n${shader.vertexShader}`
      .replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\nvSelectionLocalPosition = position;',
      );
    shader.fragmentShader = `
      uniform float selectionActive;
      uniform vec3 selectionCentre;
      uniform float selectionRadius;
      varying vec3 vSelectionLocalPosition;
    ${shader.fragmentShader}`.replace(
      'vec4 diffuseColor = vec4( diffuse, opacity );',
      `vec4 diffuseColor = vec4( diffuse, opacity );
      float selectionDistance = distance(vSelectionLocalPosition, selectionCentre);
      float selectionWeight = (1.0 - smoothstep(selectionRadius * 0.28, selectionRadius, selectionDistance)) * selectionActive;
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(1.0, 0.91, 0.78), selectionWeight * 0.78);`,
    );
  };
  material.customProgramCacheKey = () => 'foldscape-spatial-selection-v1';
}

function moveInstances(mesh, atoms, radiusScale) {
  const matrix = new THREE.Matrix4();
  const quaternion = new THREE.Quaternion();
  const position = new THREE.Vector3();
  const scale = new THREE.Vector3();
  atoms.forEach((atom, index) => {
    position.set(atom.x, atom.y, atom.z);
    scale.setScalar((VDW_RADII[atom.element] || 1.65) * radiusScale);
    matrix.compose(position, quaternion, scale);
    mesh.setMatrixAt(index, matrix);
  });
  mesh.instanceMatrix.needsUpdate = true;
  mesh.computeBoundingSphere?.();
}

function placeInstances(mesh, atoms, radiusScale, colourForAtom) {
  const matrix = new THREE.Matrix4();
  const position = new THREE.Vector3();
  const scale = new THREE.Vector3();
  atoms.forEach((atom, index) => {
    const radius = (VDW_RADII[atom.element] || 1.65) * radiusScale;
    position.set(atom.x, atom.y, atom.z);
    scale.setScalar(radius);
    matrix.compose(position, new THREE.Quaternion(), scale);
    mesh.setMatrixAt(index, matrix);
    mesh.setColorAt(index, colourForAtom(atom));
  });
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
}

function cylinderTransform(start, end, radius, matrix) {
  const midpoint = new THREE.Vector3().addVectors(start, end).multiplyScalar(0.5);
  const direction = new THREE.Vector3().subVectors(end, start);
  const length = direction.length();
  const quaternion = new THREE.Quaternion().setFromUnitVectors(Y_AXIS, direction.normalize());
  matrix.compose(midpoint, quaternion, new THREE.Vector3(radius, length, radius));
}

export class ProteinRenderer {
  constructor(container, options = {}) {
    this.container = container;
    this.onStatus = options.onStatus || (() => {});
    this.onResidueHover = options.onResidueHover || (() => {});
    this.onResidueSelect = options.onResidueSelect || (() => {});
    this.onAnnotationProjection = options.onAnnotationProjection || (() => {});
    this.currentStructure = null;
    this.nativeStructure = null;
    this.foldProgress = 1;
    this.poseProgress = 1;
    this.poseVersion = 0;
    this.poseDirty = false;
    this.lastPoseAt = 0;
    this.lastSurfaceAt = 0;
    this.residueFoldedness = null;
    this.residueFormation = null;
    this.thermalMotion = !prefersReducedMotion();
    this.surfacePending = false;
    this.lastSurfaceCost = 0;
    this.lastPoseCost = 0;
    this.viewScale = 1;
    this.currentRepresentation = 'cartoon';
    this.currentColourMode = 'secondary';
    this.currentCameraPreset = 'front';
    this.representationCache = new Map();
    this.annotationResidueKeys = {};
    this.selectedResidueKey = null;
    this.structureVisible = true;
    this.activeRepresentation = null;
    this.lastPointerAt = 0;
    this.lastProjectionAt = 0;
    this.pointerDownPosition = null;
    this.running = true;

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(34, 1, 0.1, 1000);
    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: true,
      preserveDrawingBuffer: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.16;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.domElement.className = 'protein-canvas';
    this.renderer.domElement.setAttribute('aria-label', 'Interactive three-dimensional protein structure');
    this.container.append(this.renderer.domElement);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.075;
    this.controls.rotateSpeed = 0.55;
    this.controls.zoomSpeed = 0.75;
    this.controls.panSpeed = 0.45;
    this.controls.minDistance = 4;

    this.proteinRoot = new THREE.Group();
    this.scene.add(this.proteinRoot);
    this.raycaster = new THREE.Raycaster();
    this.pointer = new THREE.Vector2();
    this.ground = null;
    this.addLights();

    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(container);
    this.boundPointerMove = (event) => this.handlePointerMove(event);
    this.boundPointerLeave = () => this.onResidueHover(null);
    this.boundPointerDown = (event) => {
      if (event.button !== 0) {
        this.pointerDownPosition = null;
        return;
      }
      this.pointerDownPosition = { x: event.clientX, y: event.clientY };
    };
    this.boundPointerUp = (event) => this.handlePointerUp(event);
    this.renderer.domElement.addEventListener('pointermove', this.boundPointerMove);
    this.renderer.domElement.addEventListener('pointerleave', this.boundPointerLeave);
    this.renderer.domElement.addEventListener('pointerdown', this.boundPointerDown);
    this.renderer.domElement.addEventListener('pointerup', this.boundPointerUp);
    this.resize();
    this.animate();
  }

  addLights() {
    const hemisphere = new THREE.HemisphereLight(0xffffff, 0x65726b, 2.1);
    this.scene.add(hemisphere);

    const key = new THREE.DirectionalLight(0xffffff, 5.2);
    key.position.set(36, 50, 58);
    key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048);
    key.shadow.camera.near = 1;
    key.shadow.camera.far = 180;
    key.shadow.camera.left = -48;
    key.shadow.camera.right = 48;
    key.shadow.camera.top = 48;
    key.shadow.camera.bottom = -48;
    key.shadow.bias = -0.00015;
    this.scene.add(key);

    const fill = new THREE.DirectionalLight(0x92b7ff, 2.35);
    fill.position.set(-44, 18, 24);
    this.scene.add(fill);

    const rim = new THREE.DirectionalLight(0xffc5a5, 2.7);
    rim.position.set(12, -20, -48);
    this.scene.add(rim);
  }

  resize() {
    const width = Math.max(1, this.container.clientWidth);
    const height = Math.max(1, this.container.clientHeight);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height, false);
    if (this.currentStructure) this.fitCamera(this.currentCameraPreset, false);
  }

  clearStructure() {
    this.representationCache.forEach(disposeObject);
    this.representationCache.clear();
    this.proteinRoot.clear();
    this.activeRepresentation = null;
    if (this.ground) {
      this.scene.remove(this.ground);
      disposeObject(this.ground);
      this.ground = null;
    }
  }

  setStructure(structure) {
    if (structure === this.nativeStructure) return;
    this.clearStructure();
    this.nativeStructure = structure;
    // The renderer draws a private copy whose atoms move along the folding
    // pathway; the parsed structure itself is never changed.
    this.currentStructure = structure ? cloneStructureForMotion(structure) : null;
    this.annotationResidueKeys = {};
    this.poseProgress = 1;
    this.residueFoldedness = null;
    this.residueFormation = null;
    if (!structure) return;
    if (this.foldProgress < 1) this.updatePose(performance.now(), false);

    const { center, min, radius } = structure.bounds;
    this.proteinRoot.position.set(-center.x, -center.y, -center.z);
    this.ground = new THREE.Mesh(
      new THREE.CircleGeometry(Math.max(8, radius * 0.82), 64),
      new THREE.ShadowMaterial({ color: 0x514f48, opacity: 0.16, transparent: true }),
    );
    this.ground.rotation.x = -Math.PI / 2;
    this.ground.position.set(0, min.y - center.y - Math.max(1.2, radius * 0.08), 0);
    this.ground.receiveShadow = true;
    this.scene.add(this.ground);

    this.showRepresentation();
    this.fitCamera(this.currentCameraPreset, true);
  }

  cacheKey() {
    return `${this.currentRepresentation}:${this.currentColourMode}`;
  }

  buildCartoon(kind) {
    const group = new THREE.Group();
    const context = colourContext(this.currentStructure);
    const material = materialForRibbon(kind);
    // Split the chain where the experimental structure has gaps, not where a
    // stretched intermediate frame happens to have one.
    backboneChains(this.nativeStructure).forEach((nativeResidues) => {
      const residues = nativeResidues.map((residue) => this.currentStructure.residues[residue.index]);
      const geometry = buildBackboneGeometry(residues, {
        kind,
        colourMode: this.currentColourMode,
        context,
        formation: this.residueFormation,
      });
      const mesh = new THREE.Mesh(geometry, material);
      mesh.userData.ribbonResidues = residues;
      mesh.userData.ribbonOptions = { kind, colourMode: this.currentColourMode, context };
      mesh.userData.residueMappedGeometry = true;
      mesh.userData.baseColours = new Float32Array(geometry.getAttribute('color').array);
      mesh.userData.residueIndices = new Set(residues.map((residue) => residue.index));
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      group.add(mesh);
    });
    group.userData.kind = 'ribbon';
    return group;
  }

  buildAtoms(radiusScale = 1) {
    const group = new THREE.Group();
    const atoms = this.currentStructure.atoms.filter(({ element }) => element !== 'H');
    const sphere = new THREE.SphereGeometry(1, radiusScale > 0.5 ? 18 : 12, radiusScale > 0.5 ? 13 : 9);
    const material = new THREE.MeshPhysicalMaterial({
      vertexColors: true,
      roughness: 0.3,
      metalness: 0.02,
      clearcoat: 0.32,
    });
    const mesh = new THREE.InstancedMesh(sphere, material, atoms.length);
    placeInstances(mesh, atoms, radiusScale, (atom) => new THREE.Color(atomColour(atom, this.currentStructure, this.currentColourMode)));
    mesh.userData.instanceResidueKeys = atoms.map((atom) => this.currentStructure.residues[atom.residueIndex]?.key ?? null);
    mesh.userData.instanceResidueIndices = atoms.map((atom) => atom.residueIndex);
    mesh.userData.baseInstanceColours = new Float32Array(mesh.instanceColor.array);
    mesh.userData.instanceAtoms = atoms;
    mesh.userData.radiusScale = radiusScale;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
    group.userData.kind = 'atoms';
    return group;
  }

  buildSticks() {
    const group = this.buildAtoms(0.24);
    const bonds = inferCovalentBonds(this.currentStructure.atoms);
    const cylinder = new THREE.CylinderGeometry(1, 1, 1, 10, 1, false);
    const material = new THREE.MeshPhysicalMaterial({
      color: 0xffffff,
      vertexColors: true,
      roughness: 0.35,
      metalness: 0.02,
    });
    const mesh = new THREE.InstancedMesh(cylinder, material, bonds.length);
    const matrix = new THREE.Matrix4();
    bonds.forEach(([firstIndex, secondIndex], index) => {
      const first = this.currentStructure.atoms[firstIndex];
      const second = this.currentStructure.atoms[secondIndex];
      cylinderTransform(
        new THREE.Vector3(first.x, first.y, first.z),
        new THREE.Vector3(second.x, second.y, second.z),
        0.13,
        matrix,
      );
      mesh.setMatrixAt(index, matrix);
      mesh.setColorAt(index, new THREE.Color(0xc4c8ca));
    });
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.userData.instanceAtomPairs = bonds;
    mesh.userData.instanceResiduePairs = bonds.map(([firstIndex, secondIndex]) => [
      this.currentStructure.atoms[firstIndex]?.residueIndex,
      this.currentStructure.atoms[secondIndex]?.residueIndex,
    ]);
    mesh.userData.baseInstanceColours = new Float32Array(mesh.instanceColor.array);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
    group.userData.kind = 'sticks';
    return group;
  }

  buildSurface() {
    const material = new THREE.MeshPhysicalMaterial({
      vertexColors: true,
      roughness: 0.36,
      metalness: 0,
      clearcoat: 0.25,
      transparent: true,
      opacity: 0.96,
      side: THREE.DoubleSide,
    });
    addSpatialSelectionShader(material);
    const surface = new MarchingCubes(44, material, false, true, 180000);
    surface.isolation = 76;
    surface.userData.surfaceResidueLookup = true;
    surface.castShadow = true;
    surface.receiveShadow = true;
    surface.userData.kind = 'surface';
    this.fillSurface(surface);
    return surface;
  }

  // Re-runs marching cubes inside an existing surface, so a folding frame
  // reuses its buffers and only uploads the triangles actually produced.
  fillSurface(surface) {
    const { min, center, size } = this.poseProgress < 1
      ? boundsOfAtoms(this.currentStructure.atoms)
      : this.currentStructure.bounds;
    const span = Math.max(size.x, size.y, size.z) + 7;
    const padding = (span - Math.max(size.x, size.y, size.z)) / 2;
    const atoms = this.currentStructure.atoms.filter(({ element }) => element !== 'H');
    const stride = Math.max(1, Math.ceil(atoms.length / 1000));
    const colour = new THREE.Color();
    surface.reset();
    for (let index = 0; index < atoms.length; index += stride) {
      const atom = atoms[index];
      const x = (atom.x - min.x + padding) / span;
      const y = (atom.y - min.y + padding) / span;
      const z = (atom.z - min.z + padding) / span;
      surface.addBall(x, y, z, 0.2, 12, colour.set(atomColour(atom, this.currentStructure, this.currentColourMode)));
    }
    surface.update();
    ['position', 'normal', 'color'].forEach((name) => {
      const attribute = surface.geometry.getAttribute(name);
      attribute.clearUpdateRanges();
      attribute.addUpdateRange(0, surface.count * 3);
    });
    surface.scale.setScalar(span / 2);
    surface.position.set(center.x, center.y, center.z);
    return surface;
  }

  // ------------------------------------------------------------ folding

  /** 0 = unfolded chain, 1 = experimental structure. */
  setFoldProgress(progress) {
    const value = Math.max(0, Math.min(1, Number(progress) || 0));
    if (value === this.foldProgress) return;
    this.foldProgress = value;
    this.poseDirty = true;
  }

  updatePose(timestamp, refresh = true) {
    const started = performance.now();
    this.poseDirty = false;
    this.lastPoseAt = timestamp;
    if (!this.nativeStructure) return;
    const progress = this.foldProgress;
    this.applyViewScale(progress >= 1 ? 1 : foldPathwayFor(this.nativeStructure).viewScaleAt(progress));
    if (progress >= 1) {
      if (this.poseProgress === 1) return;
      restoreNativePose(this.currentStructure);
      this.residueFoldedness = null;
      this.residueFormation = null;
    } else {
      const pathway = foldPathwayFor(this.nativeStructure);
      const positions = pathway.positionsAt(progress, this.thermalMotion ? { time: timestamp / 1000 } : {});
      poseStructure(pathway, positions, this.currentStructure);
      const foldedness = pathway.foldednessAt(progress);
      const formation = pathway.formationAt(progress);
      const residueCount = this.currentStructure.residues.length;
      this.residueFoldedness = new Float32Array(residueCount).fill(1);
      this.residueFormation = new Float32Array(residueCount).fill(1);
      pathway.residues.forEach((residue, i) => {
        this.residueFoldedness[residue.index] = foldedness[i];
        this.residueFormation[residue.index] = formation[i];
      });
    }
    this.poseProgress = progress;
    this.poseVersion += 1;
    if (refresh && this.activeRepresentation) this.refreshRepresentation(this.activeRepresentation, timestamp);
    this.lastPoseCost = performance.now() - started;
  }

  // Dolly the camera out while the chain is spread out and back in as it
  // folds, relative to wherever the user has zoomed.
  applyViewScale(scale) {
    if (!Number.isFinite(scale) || Math.abs(scale - this.viewScale) < 1e-4) return;
    const offset = this.camera.position.clone().sub(this.controls.target);
    offset.multiplyScalar(scale / this.viewScale);
    this.camera.position.copy(this.controls.target).add(offset);
    this.viewScale = scale;
  }

  surfaceInterval() {
    return Math.min(SURFACE_INTERVAL_MAX_MS, Math.max(SURFACE_INTERVAL_MS, (this.lastSurfaceCost || 0) * 4));
  }

  refreshRepresentation(object, timestamp = performance.now()) {
    if (object.userData.poseVersion === this.poseVersion) return object;
    const kind = object.userData.kind;
    if (kind === 'surface') {
      // Marching cubes is the expensive one: rebuild it a few times a second.
      const settled = this.poseProgress >= 1;
      if (!settled && timestamp - this.lastSurfaceAt < this.surfaceInterval()) {
        this.surfacePending = true;
        return object;
      }
      this.surfacePending = false;
      this.lastSurfaceAt = Number.isFinite(timestamp) ? timestamp : performance.now();
      const started = performance.now();
      this.fillSurface(object);
      this.lastSurfaceCost = performance.now() - started;
      object.userData.poseVersion = this.poseVersion;
      if (this.activeRepresentation === object) this.applySelectionHighlight();
      return object;
    }
    object.traverse((child) => {
      if (child.userData.ribbonResidues) {
        buildBackboneGeometry(child.userData.ribbonResidues, {
          ...child.userData.ribbonOptions,
          formation: this.residueFormation,
          geometry: child.geometry,
        });
        child.userData.baseColours.set(child.geometry.getAttribute('color').array);
      }
      if (child.userData.instanceAtoms) moveInstances(child, child.userData.instanceAtoms, child.userData.radiusScale);
      if (child.userData.instanceAtomPairs) {
        const matrix = new THREE.Matrix4();
        const start = new THREE.Vector3();
        const end = new THREE.Vector3();
        child.userData.instanceAtomPairs.forEach(([first, second], index) => {
          const a = this.currentStructure.atoms[first];
          const b = this.currentStructure.atoms[second];
          cylinderTransform(start.set(a.x, a.y, a.z), end.set(b.x, b.y, b.z), 0.13, matrix);
          child.setMatrixAt(index, matrix);
        });
        child.instanceMatrix.needsUpdate = true;
        child.computeBoundingSphere?.();
      }
    });
    object.userData.poseVersion = this.poseVersion;
    if (object === this.activeRepresentation) this.applySelectionHighlight();
    return object;
  }

  residueForIntersection(intersection) {
    if (!this.currentStructure) return null;
    const { object } = intersection;

    if (object.userData.instanceResidueKeys && Number.isInteger(intersection.instanceId)) {
      const residueKey = object.userData.instanceResidueKeys[intersection.instanceId];
      return this.currentStructure.residues.find((residue) => residue.key === residueKey) ?? null;
    }

    if (object.userData.instanceAtomPairs && Number.isInteger(intersection.instanceId)) {
      const pair = object.userData.instanceAtomPairs[intersection.instanceId];
      const atoms = pair?.map((index) => this.currentStructure.atoms[index]).filter(Boolean) ?? [];
      const point = this.proteinRoot.worldToLocal(intersection.point.clone());
      const atom = atoms.sort((first, second) => (
        Math.hypot(first.x - point.x, first.y - point.y, first.z - point.z)
        - Math.hypot(second.x - point.x, second.y - point.y, second.z - point.z)
      ))[0];
      return atom ? this.currentStructure.residues[atom.residueIndex] : null;
    }

    const residueIndexAttribute = object.geometry?.getAttribute?.('residueIndex');
    if (residueIndexAttribute && intersection.face) {
      const residueIndex = mostFrequent([
        residueIndexAttribute.getX(intersection.face.a),
        residueIndexAttribute.getX(intersection.face.b),
        residueIndexAttribute.getX(intersection.face.c),
      ].map(Math.round));
      return this.currentStructure.residues[residueIndex] ?? null;
    }

    if (object.userData.surfaceResidueLookup) {
      const point = this.proteinRoot.worldToLocal(intersection.point.clone());
      return nearestResidueToPoint(this.currentStructure, point);
    }

    return null;
  }

  pickResidue(event) {
    if (!this.currentStructure || !this.structureVisible) return null;
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.pointer.set(
      ((event.clientX - rect.left) / rect.width) * 2 - 1,
      -((event.clientY - rect.top) / rect.height) * 2 + 1,
    );
    this.raycaster.setFromCamera(this.pointer, this.camera);
    if (!this.activeRepresentation) return null;
    const intersections = this.raycaster.intersectObject(this.activeRepresentation, true);
    for (const intersection of intersections) {
      const residue = this.residueForIntersection(intersection);
      if (residue) {
        return {
          residue,
          residueKey: residue.key,
          clientX: event.clientX,
          clientY: event.clientY,
        };
      }
    }
    return null;
  }

  handlePointerMove(event) {
    const now = performance.now();
    if (now - this.lastPointerAt < POINTER_INTERVAL_MS) return;
    this.lastPointerAt = now;
    this.onResidueHover(this.pickResidue(event));
  }

  handlePointerUp(event) {
    if (event.button !== 0) return;
    const start = this.pointerDownPosition;
    this.pointerDownPosition = null;
    if (!start || Math.hypot(event.clientX - start.x, event.clientY - start.y) > 5) return;
    this.onResidueSelect(this.pickResidue(event));
  }

  setSelection(residueKey) {
    this.selectedResidueKey = residueKey ?? null;
    this.applySelectionHighlight();
  }

  applySelectionHighlight() {
    if (!this.activeRepresentation) return;
    const residue = this.currentStructure?.residues.find((entry) => entry.key === this.selectedResidueKey);
    const selectedIndex = residue?.index ?? null;

    this.activeRepresentation.traverse((object) => {
      const colourAttribute = object.geometry?.getAttribute?.('color');
      const residueAttribute = object.geometry?.getAttribute?.('residueIndex');
      const baseColours = object.userData.baseColours;
      const tint = new Float32Array(3);

      const foldedness = this.residueFoldedness;
      if (colourAttribute && residueAttribute && baseColours) {
        const containsSelection = Number.isFinite(selectedIndex)
          && object.userData.residueIndices?.has(selectedIndex);
        for (let vertex = 0; vertex < colourAttribute.count; vertex += 1) {
          const offset = vertex * 3;
          const residueIndex = Math.round(residueAttribute.getX(vertex));
          const weight = containsSelection
            ? residueSelectionWeight(residueIndex, selectedIndex)
            : 0;
          tint[0] = baseColours[offset];
          tint[1] = baseColours[offset + 1];
          tint[2] = baseColours[offset + 2];
          if (foldedness) mixFoldTint(tint[0], tint[1], tint[2], foldedness[residueIndex] ?? 1, tint);
          mixSelectionTint(tint[0], tint[1], tint[2], weight, tint);
          colourAttribute.setXYZ(vertex, tint[0], tint[1], tint[2]);
        }
        colourAttribute.needsUpdate = true;
      }

      const spatialUniforms = object.material?.userData?.selectionUniforms;
      if (spatialUniforms) {
        const active = Boolean(residue?.ca && this.structureVisible);
        spatialUniforms.selectionActive.value = active ? 1 : 0;
        if (active) {
          spatialUniforms.selectionCentre.value.set(
            (residue.ca.x - object.position.x) / object.scale.x,
            (residue.ca.y - object.position.y) / object.scale.y,
            (residue.ca.z - object.position.z) / object.scale.z,
          );
          spatialUniforms.selectionRadius.value = 4.6 / object.scale.x;
        }
      }

      const instanceColours = object.instanceColor;
      const baseInstanceColours = object.userData.baseInstanceColours;
      const instanceResidueIndices = object.userData.instanceResidueIndices;
      const instanceResiduePairs = object.userData.instanceResiduePairs;
      if (instanceColours && baseInstanceColours && (instanceResidueIndices || instanceResiduePairs)) {
        for (let instance = 0; instance < instanceColours.count; instance += 1) {
          const offset = instance * 3;
          const weight = instanceResidueIndices
            ? (instanceResidueIndices[instance] === selectedIndex ? 1 : 0)
            : (instanceResiduePairs[instance]?.includes(selectedIndex) ? 0.82 : 0);
          tint[0] = baseInstanceColours[offset];
          tint[1] = baseInstanceColours[offset + 1];
          tint[2] = baseInstanceColours[offset + 2];
          const residueIndex = instanceResidueIndices
            ? instanceResidueIndices[instance]
            : instanceResiduePairs[instance]?.[0];
          if (foldedness && Number.isInteger(residueIndex)) {
            mixFoldTint(tint[0], tint[1], tint[2], foldedness[residueIndex] ?? 1, tint);
          }
          mixSelectionTint(tint[0], tint[1], tint[2], weight, tint);
          instanceColours.setXYZ(instance, tint[0], tint[1], tint[2]);
        }
        instanceColours.needsUpdate = true;
      }
    });
  }

  setAnnotationResidueKeys(residueKeys = {}) {
    this.annotationResidueKeys = { ...residueKeys };
  }

  projectAnnotations(timestamp) {
    if (timestamp - this.lastProjectionAt < POINTER_INTERVAL_MS) return;
    this.lastProjectionAt = timestamp;
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.scene.updateMatrixWorld(true);
    const projections = {};

    Object.entries(this.annotationResidueKeys).forEach(([slot, residueKey]) => {
      const residue = this.currentStructure?.residues.find((entry) => entry.key === residueKey);
      if (!residue?.ca || !this.structureVisible) {
        projections[slot] = { visible: false };
        return;
      }
      const point = new THREE.Vector3(residue.ca.x, residue.ca.y, residue.ca.z)
        .applyMatrix4(this.proteinRoot.matrixWorld)
        .project(this.camera);
      projections[slot] = {
        x: (point.x + 1) * 0.5 * rect.width,
        y: (1 - point.y) * 0.5 * rect.height,
        visible: point.z >= -1 && point.z <= 1 && Math.abs(point.x) <= 1.1 && Math.abs(point.y) <= 1.1,
      };
    });
    this.onAnnotationProjection(projections, { width: rect.width, height: rect.height });
  }

  buildRepresentation() {
    if (this.currentRepresentation === 'surface') return this.buildSurface();
    if (this.currentRepresentation === 'trace') return this.buildCartoon('trace');
    if (this.currentRepresentation === 'atoms') return this.buildAtoms(0.72);
    if (this.currentRepresentation === 'sticks') return this.buildSticks();
    return this.buildCartoon('cartoon');
  }

  showRepresentation() {
    if (!this.currentStructure) return;
    this.proteinRoot.children.forEach((child) => { child.visible = false; });
    const key = this.cacheKey();
    let object = this.representationCache.get(key);
    if (!object) {
      this.onStatus({ type: 'loading', message: `Building ${this.currentRepresentation} view…` });
      object = this.buildRepresentation();
      object.userData.poseVersion = this.poseVersion;
      this.representationCache.set(key, object);
      this.proteinRoot.add(object);
    } else if (object.userData.poseVersion !== this.poseVersion) {
      object = this.refreshRepresentation(object, Infinity);
    }
    object.visible = true;
    this.activeRepresentation = object;
    this.applySelectionHighlight();
    this.onStatus({ type: 'ready', message: 'Local PDB · WebGL' });
  }

  setRepresentation(representation) {
    if (this.currentRepresentation === representation) return;
    this.currentRepresentation = representation;
    this.showRepresentation();
  }

  setColourMode(mode) {
    if (this.currentColourMode === mode) return;
    this.currentColourMode = mode;
    this.showRepresentation();
  }

  setVisible(visible) {
    this.structureVisible = visible;
    this.proteinRoot.visible = visible;
    if (this.ground) this.ground.visible = visible;
    this.setSelection(this.selectedResidueKey);
  }

  fitCamera(preset = 'front', resetZoom = true) {
    if (!this.currentStructure) return;
    const radius = Math.max(5, this.currentStructure.bounds.radius + 2.4);
    const verticalFov = THREE.MathUtils.degToRad(this.camera.fov);
    const horizontalFov = 2 * Math.atan(Math.tan(verticalFov / 2) * this.camera.aspect);
    const limitingFov = Math.min(verticalFov, horizontalFov);
    const distance = radius / Math.sin(limitingFov / 2) * 0.92;
    const direction = preset === 'top'
      ? new THREE.Vector3(0.02, 1, 0.02)
      : preset === 'side'
        ? new THREE.Vector3(1, 0.03, 0.02)
        : new THREE.Vector3(0.03, 0.02, 1);

    this.currentCameraPreset = preset;
    this.camera.up.set(0, preset === 'top' ? 0 : 1, preset === 'top' ? -1 : 0);
    if (resetZoom || !Number.isFinite(this.camera.position.length())) {
      this.camera.position.copy(direction.normalize().multiplyScalar(distance * this.viewScale));
    } else {
      this.camera.position.copy(direction.normalize().multiplyScalar(this.camera.position.length()));
    }
    this.camera.near = Math.max(0.1, distance - radius * 2.1);
    this.camera.far = distance * 1.5 + radius * 4;
    this.camera.updateProjectionMatrix();
    this.controls.target.set(0, 0, 0);
    this.controls.minDistance = radius * 1.05;
    this.controls.maxDistance = radius * 12;
    this.controls.update();
  }

  setCameraPreset(preset, resetZoom = true) {
    this.fitCamera(preset, resetZoom);
  }

  downloadScreenshot(filename = 'foldscape-protein.png') {
    this.renderer.render(this.scene, this.camera);
    const link = document.createElement('a');
    link.download = filename;
    link.href = this.renderer.domElement.toDataURL('image/png');
    link.click();
  }

  animate(timestamp = 0) {
    if (!this.running) return;
    this.animationFrame = requestAnimationFrame((nextTimestamp) => this.animate(nextTimestamp));
    this.controls.update();
    const unfolded = this.nativeStructure && this.foldProgress < 1;
    // Thermal jiggling of unfolded parts. Large proteins get a slower rate so
    // a paused, half-folded enzyme never keeps the CPU busy.
    const thermalInterval = Math.max(THERMAL_INTERVAL_MS, this.lastPoseCost * 4);
    if (this.poseDirty || (unfolded && this.thermalMotion && this.structureVisible
      && this.currentRepresentation !== 'surface'
      && timestamp - this.lastPoseAt >= thermalInterval)) {
      this.updatePose(timestamp);
    } else if (this.surfacePending && timestamp - this.lastSurfaceAt >= this.surfaceInterval() && this.activeRepresentation) {
      this.refreshRepresentation(this.activeRepresentation, timestamp);
    }
    this.renderer.render(this.scene, this.camera);
    this.projectAnnotations(timestamp);
  }

  dispose() {
    this.running = false;
    cancelAnimationFrame(this.animationFrame);
    this.resizeObserver.disconnect();
    this.controls.dispose();
    this.renderer.domElement.removeEventListener('pointermove', this.boundPointerMove);
    this.renderer.domElement.removeEventListener('pointerleave', this.boundPointerLeave);
    this.renderer.domElement.removeEventListener('pointerdown', this.boundPointerDown);
    this.renderer.domElement.removeEventListener('pointerup', this.boundPointerUp);
    this.clearStructure();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
