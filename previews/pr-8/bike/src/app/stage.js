// Renderer, lighting and ground shared by the app and the dev viewer, so
// materials are judged under the same light everywhere.

import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

export function createStage(canvas, { shadows = true, pixelRatio = Math.min(window.devicePixelRatio || 1, 2), background = 0xdfe3e8 } = {}) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(pixelRatio);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.0;
  renderer.shadowMap.enabled = shadows;
  renderer.shadowMap.type = THREE.PCFShadowMap;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(background);

  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.03).texture;
  scene.environmentIntensity = 0.85;
  pmrem.dispose();

  const hemi = new THREE.HemisphereLight(0xffffff, 0x8a8478, 0.35);
  scene.add(hemi);

  const sun = new THREE.DirectionalLight(0xfff4e2, 2.6);
  sun.position.set(1.6, 3.2, 2.4);
  sun.castShadow = shadows;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.bias = -0.0002;
  sun.shadow.normalBias = 0.004;
  const sc = sun.shadow.camera;
  sc.left = -1.6;
  sc.right = 1.6;
  sc.top = 1.6;
  sc.bottom = -1.6;
  sc.near = 0.5;
  sc.far = 9;
  scene.add(sun);
  scene.add(sun.target);

  const fill = new THREE.DirectionalLight(0xcfe0ff, 0.6);
  fill.position.set(-2.5, 1.5, -2.0);
  scene.add(fill);

  const camera = new THREE.PerspectiveCamera(32, 1, 0.02, 200);
  camera.position.set(0.2, 0.75, 3.4);

  function resize(w, h) {
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }

  // Keep the shadow frustum centred on a moving subject.
  function follow(target) {
    sun.target.position.copy(target);
    sun.position.set(target.x + 1.6, target.y + 3.2, target.z + 2.4);
  }

  return { renderer, scene, camera, sun, fill, hemi, resize, follow };
}

// Flat ground that takes shadows, with a faint grid so motion reads.
export function createGround({ size = 60, color = 0xcfd3d6 } = {}) {
  const c = document.createElement('canvas');
  c.width = c.height = 512;
  const g = c.getContext('2d');
  g.fillStyle = '#d6d9dc';
  g.fillRect(0, 0, 512, 512);
  g.strokeStyle = 'rgba(40, 44, 52, 0.16)';
  g.lineWidth = 2;
  g.strokeRect(0, 0, 512, 512);
  g.strokeStyle = 'rgba(40, 44, 52, 0.07)';
  g.lineWidth = 1;
  for (let i = 1; i < 4; i++) {
    g.beginPath();
    g.moveTo((i * 512) / 4, 0);
    g.lineTo((i * 512) / 4, 512);
    g.moveTo(0, (i * 512) / 4);
    g.lineTo(512, (i * 512) / 4);
    g.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(size, size); // one tile per metre
  tex.anisotropy = 8;
  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(size, size),
    new THREE.MeshStandardMaterial({ map: tex, color, roughness: 0.95, metalness: 0 }),
  );
  mesh.rotation.x = -Math.PI / 2;
  mesh.receiveShadow = true;
  mesh.name = 'ground';
  return mesh;
}
