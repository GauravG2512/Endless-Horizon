import * as THREE from 'three';
import { VehicleModel } from '../vehicle/VehicleModel';
import { VEHICLE_ORDER, VehicleKind } from '../vehicle/VehicleConfig';

/** Renders each vehicle once to an image using a tiny temporary renderer (disposed afterwards). */
export function renderVehiclePreviews(): Record<VehicleKind, string> {
  const out = {} as Record<VehicleKind, string>;
  const canvas = document.createElement('canvas');
  canvas.width = 560;
  canvas.height = 320;
  let renderer: THREE.WebGLRenderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, preserveDrawingBuffer: true });
  } catch (e) {
    for (const k of VEHICLE_ORDER) out[k] = '';
    return out;
  }
  renderer.setSize(560, 320, false);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight(0xcfe3ff, 0x44402e, 1.25));
  const sun = new THREE.DirectionalLight(0xfff0d8, 3.2);
  sun.position.set(5, 7, 6);
  scene.add(sun);
  const floor = new THREE.Mesh(new THREE.CircleGeometry(6, 40).rotateX(-Math.PI / 2), new THREE.MeshLambertMaterial({ color: 0x2b2f36 }));
  scene.add(floor);
  const cam = new THREE.PerspectiveCamera(30, 560 / 320, 0.1, 100);
  for (const k of VEHICLE_ORDER) {
    const m = new VehicleModel(k);
    m.blob.visible = false;
    m.root.rotation.y = 0.55;
    scene.add(m.root);
    const big = k === 'suv' ? 1.1 : 1;
    cam.position.set(6.2 * big, 2.3 * big, 6.6 * big);
    cam.lookAt(0, 0.75, 0);
    renderer.render(scene, cam);
    out[k] = canvas.toDataURL('image/png');
    scene.remove(m.root);
    m.dispose();
  }
  floor.geometry.dispose();
  renderer.dispose();
  return out;
}
