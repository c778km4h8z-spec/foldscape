import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { MarchingCubes } from 'three/addons/objects/MarchingCubes.js';
import { atomColour, colourContext, VDW_RADII } from './colours.js';
import { backboneChains, inferCovalentBonds } from './pdb.js';
import { buildBackboneGeometry } from './ribbon-geometry.js';

const Y_AXIS = new THREE.Vector3(0, 1, 0);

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
    this.currentStructure = null;
    this.currentRepresentation = 'cartoon';
    this.currentColourMode = 'secondary';
    this.currentCameraPreset = 'front';
    this.representationCache = new Map();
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
    this.ground = null;
    this.addLights();

    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(container);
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
    if (this.ground) {
      this.scene.remove(this.ground);
      disposeObject(this.ground);
      this.ground = null;
    }
  }

  setStructure(structure) {
    if (structure === this.currentStructure) return;
    this.clearStructure();
    this.currentStructure = structure;
    if (!structure) return;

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
    backboneChains(this.currentStructure).forEach((residues) => {
      const geometry = buildBackboneGeometry(residues, {
        kind,
        colourMode: this.currentColourMode,
        context,
      });
      const mesh = new THREE.Mesh(geometry, material);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      group.add(mesh);
    });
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
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
    return group;
  }

  buildSticks() {
    const group = this.buildAtoms(0.24);
    const bonds = inferCovalentBonds(this.currentStructure.atoms);
    const cylinder = new THREE.CylinderGeometry(1, 1, 1, 10, 1, false);
    const material = new THREE.MeshPhysicalMaterial({ color: 0xc4c8ca, roughness: 0.35, metalness: 0.02 });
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
    });
    mesh.instanceMatrix.needsUpdate = true;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
    return group;
  }

  buildSurface() {
    const { min, max, center, size } = this.currentStructure.bounds;
    const span = Math.max(size.x, size.y, size.z) + 7;
    const padding = (span - Math.max(size.x, size.y, size.z)) / 2;
    const material = new THREE.MeshPhysicalMaterial({
      vertexColors: true,
      roughness: 0.36,
      metalness: 0,
      clearcoat: 0.25,
      transparent: true,
      opacity: 0.96,
      side: THREE.DoubleSide,
    });
    const surface = new MarchingCubes(44, material, false, true, 180000);
    surface.isolation = 76;
    const atoms = this.currentStructure.atoms.filter(({ element }) => element !== 'H');
    const stride = Math.max(1, Math.ceil(atoms.length / 1000));
    for (let index = 0; index < atoms.length; index += stride) {
      const atom = atoms[index];
      const x = (atom.x - min.x + padding) / span;
      const y = (atom.y - min.y + padding) / span;
      const z = (atom.z - min.z + padding) / span;
      surface.addBall(x, y, z, 0.2, 12, new THREE.Color(atomColour(atom, this.currentStructure, this.currentColourMode)));
    }
    surface.update();
    surface.scale.setScalar(span / 2);
    surface.position.set(center.x, center.y, center.z);
    surface.castShadow = true;
    surface.receiveShadow = true;
    return surface;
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
      this.representationCache.set(key, object);
      this.proteinRoot.add(object);
    }
    object.visible = true;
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
    this.proteinRoot.visible = visible;
    if (this.ground) this.ground.visible = visible;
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
      this.camera.position.copy(direction.normalize().multiplyScalar(distance));
    } else {
      this.camera.position.copy(direction.normalize().multiplyScalar(this.camera.position.length()));
    }
    this.camera.near = Math.max(0.1, distance - radius * 2.1);
    this.camera.far = distance + radius * 3.2;
    this.camera.updateProjectionMatrix();
    this.controls.target.set(0, 0, 0);
    this.controls.minDistance = radius * 1.05;
    this.controls.maxDistance = radius * 8;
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

  animate() {
    if (!this.running) return;
    this.animationFrame = requestAnimationFrame(() => this.animate());
    this.controls.update();
    this.renderer.render(this.scene, this.camera);
  }

  dispose() {
    this.running = false;
    cancelAnimationFrame(this.animationFrame);
    this.resizeObserver.disconnect();
    this.controls.dispose();
    this.clearStructure();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
