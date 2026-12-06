import * as THREE from 'three';
import { colorize, frustumGeometry, mergeGeometries } from '../utils/geo';
import { WHEELBASE, TRACK, WHEEL_R } from './VehiclePhysics';

function makeBlobTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(32, 32, 4, 32, 32, 31);
  grad.addColorStop(0, 'rgba(0,0,0,0.65)');
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

/** Low-poly car built from merged primitives: 1 body mesh, glass, trim, lights and 4 wheels. */
export class VehicleModel {
  readonly root = new THREE.Group();
  readonly body = new THREE.Group();
  readonly hoodCam = new THREE.Object3D();
  readonly hoodTarget = new THREE.Object3D();
  readonly blob: THREE.Mesh;
  private pivots: THREE.Object3D[] = [];
  private spins: THREE.Object3D[] = [];
  private headMat: THREE.MeshBasicMaterial;
  private tailMat: THREE.MeshBasicMaterial;
  private beamMat!: THREE.MeshBasicMaterial;
  private glowMat!: THREE.SpriteMaterial;
  private mats: THREE.Material[] = [];
  private geos: THREE.BufferGeometry[] = [];

  constructor() {
    const bodyMat = new THREE.MeshStandardMaterial({ color: 0xd9622b, metalness: 0.25, roughness: 0.5 });
    const glassMat = new THREE.MeshPhongMaterial({ color: 0x1c2a35, shininess: 90, specular: 0x778899 });
    const trimMat = new THREE.MeshLambertMaterial({ color: 0x1d1f22 });
    this.headMat = new THREE.MeshBasicMaterial({ color: 0xfff6dd, toneMapped: false });
    this.tailMat = new THREE.MeshBasicMaterial({ color: 0x7a0d0d, toneMapped: false });
    const wheelMat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
    this.mats.push(bodyMat, glassMat, trimMat, this.headMat, this.tailMat, wheelMat);

    const bodyGeo = mergeGeometries([
      frustumGeometry(1.78, 4.3, 1.7, 4.0, 0.5).translate(0, 0.28, 0),
      frustumGeometry(1.68, 1.45, 1.58, 0.95, 0.13).translate(0, 0.78, 1.28),
      frustumGeometry(1.68, 1.25, 1.58, 0.85, 0.12).translate(0, 0.78, -1.45),
      frustumGeometry(1.34, 1.35, 1.28, 1.25, 0.05).translate(0, 1.3, -0.2),
      new THREE.BoxGeometry(0.16, 0.1, 0.1).translate(0.98, 0.98, 0.45),
      new THREE.BoxGeometry(0.16, 0.1, 0.1).translate(-0.98, 0.98, 0.45),
    ]);
    const glassGeo = frustumGeometry(1.6, 2.1, 1.34, 1.35, 0.52).translate(0, 0.78, -0.2);
    const trimGeo = mergeGeometries([
      new THREE.BoxGeometry(1.74, 0.2, 0.2).translate(0, 0.38, 2.13),
      new THREE.BoxGeometry(1.74, 0.2, 0.2).translate(0, 0.38, -2.13),
      new THREE.BoxGeometry(0.9, 0.14, 0.05).translate(0, 0.55, 2.16),
      new THREE.BoxGeometry(0.1, 0.12, 2.2).translate(0.88, 0.3, 0),
      new THREE.BoxGeometry(0.1, 0.12, 2.2).translate(-0.88, 0.3, 0),
      new THREE.BoxGeometry(0.28, 0.46, 0.95).translate(0.8, 0.43, 1.35),
      new THREE.BoxGeometry(0.28, 0.46, 0.95).translate(-0.8, 0.43, 1.35),
      new THREE.BoxGeometry(0.28, 0.46, 0.95).translate(0.8, 0.43, -1.35),
      new THREE.BoxGeometry(0.28, 0.46, 0.95).translate(-0.8, 0.43, -1.35),
    ]);
    const headGeo = mergeGeometries([
      new THREE.BoxGeometry(0.34, 0.14, 0.06).translate(0.58, 0.64, 2.14),
      new THREE.BoxGeometry(0.34, 0.14, 0.06).translate(-0.58, 0.64, 2.14),
    ]);
    const tailGeo = mergeGeometries([
      new THREE.BoxGeometry(0.36, 0.12, 0.06).translate(0.58, 0.66, -2.12),
      new THREE.BoxGeometry(0.36, 0.12, 0.06).translate(-0.58, 0.66, -2.12),
    ]);
    const wheelGeo = mergeGeometries([
      colorize(new THREE.CylinderGeometry(WHEEL_R, WHEEL_R, 0.24, 14).rotateZ(Math.PI / 2), 0x1b1c1e),
      colorize(new THREE.CylinderGeometry(0.2, 0.2, 0.26, 10).rotateZ(Math.PI / 2), 0xb9bec4),
      colorize(new THREE.BoxGeometry(0.27, 0.07, 0.36), 0x6d7279),
      colorize(new THREE.BoxGeometry(0.27, 0.36, 0.07), 0x6d7279),
    ]);
    this.geos.push(bodyGeo, glassGeo, trimGeo, headGeo, tailGeo, wheelGeo);

    const addMesh = (g: THREE.BufferGeometry, m: THREE.Material) => {
      const mesh = new THREE.Mesh(g, m);
      mesh.castShadow = true;
      this.body.add(mesh);
      return mesh;
    };
    addMesh(bodyGeo, bodyMat);
    addMesh(glassGeo, glassMat);
    addMesh(trimGeo, trimMat);
    addMesh(headGeo, this.headMat).castShadow = false;
    addMesh(tailGeo, this.tailMat).castShadow = false;

    for (let i = 0; i < 4; i++) {
      const pivot = new THREE.Object3D();
      const spin = new THREE.Object3D();
      const mesh = new THREE.Mesh(wheelGeo, wheelMat);
      mesh.castShadow = true;
      spin.add(mesh);
      pivot.add(spin);
      const ox = i & 1 ? -TRACK / 2 : TRACK / 2;
      const oz = i < 2 ? WHEELBASE / 2 : -WHEELBASE / 2;
      pivot.position.set(ox, WHEEL_R, oz);
      this.body.add(pivot);
      this.pivots.push(pivot);
      this.spins.push(spin);
    }

    this.hoodCam.position.set(0, 1.2, 0.35);
    this.hoodTarget.position.set(0, 1.05, 14);
    this.body.add(this.hoodCam, this.hoodTarget);
    this.root.add(this.body);

    // Visible headlight beams (additive cones, apex at the lamp) and tail-light glow sprites
    const beamGeo = new THREE.ConeGeometry(2.6, 16, 14, 1, true).rotateX(-Math.PI / 2).translate(0, 0, 8);
    this.geos.push(beamGeo);
    this.beamMat = new THREE.MeshBasicMaterial({
      color: 0xfff1cc, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide, fog: false, toneMapped: false,
    });
    this.mats.push(this.beamMat);
    for (const sx of [0.58, -0.58]) {
      const beam = new THREE.Mesh(beamGeo, this.beamMat);
      beam.position.set(sx, 0.66, 2.18);
      beam.rotation.x = 0.05;
      beam.frustumCulled = false;
      this.body.add(beam);
    }
    const gc = document.createElement('canvas');
    gc.width = gc.height = 64;
    const gg = gc.getContext('2d')!;
    const gr = gg.createRadialGradient(32, 32, 2, 32, 32, 31);
    gr.addColorStop(0, 'rgba(255,60,40,1)');
    gr.addColorStop(0.4, 'rgba(255,30,20,0.45)');
    gr.addColorStop(1, 'rgba(255,0,0,0)');
    gg.fillStyle = gr;
    gg.fillRect(0, 0, 64, 64);
    const glowTex = new THREE.CanvasTexture(gc);
    this.glowMat = new THREE.SpriteMaterial({
      map: glowTex, color: 0xffffff, transparent: true, opacity: 0, depthWrite: false,
      blending: THREE.AdditiveBlending, fog: false, toneMapped: false,
    });
    this.mats.push(this.glowMat);
    for (const sx of [0.58, -0.58]) {
      const sp = new THREE.Sprite(this.glowMat);
      sp.position.set(sx, 0.66, -2.22);
      sp.scale.setScalar(1.3);
      this.body.add(sp);
    }

    const blobTex = makeBlobTexture();
    const blobMat = new THREE.MeshBasicMaterial({
      map: blobTex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
    });
    this.mats.push(blobMat);
    const blobGeo = new THREE.PlaneGeometry(2.7, 5.2).rotateX(-Math.PI / 2);
    this.geos.push(blobGeo);
    this.blob = new THREE.Mesh(blobGeo, blobMat);
    this.blob.position.y = 0.07;
    this.root.add(this.blob);
  }

  /** Brake light level 0..1 and headlight level 0..1. */
  setLights(brake: number, head: number): void {
    const headGlow = Math.max(0, Math.min(1, head));
    const brakeGlow = Math.max(0, Math.min(1, brake));
    const headColor = 0.18 + headGlow * 1.8;
    this.headMat.color.setRGB(headColor, headColor * 0.98, headColor * 0.9);
    const tailGlow = 0.12 + headGlow * 0.5 + brakeGlow * 2.2;
    this.tailMat.color.setRGB(tailGlow, tailGlow * 0.025, tailGlow * 0.02);
    this.beamMat.opacity = headGlow * 0.09;
    this.glowMat.opacity = Math.min(1, headGlow * 0.55 + brakeGlow * 0.9);
  }

  sync(x: number, y: number, z: number, yaw: number, pitch: number, roll: number, steer: number,
       travel: Float32Array, spinFront: number, spinRear: number): void {
    this.root.position.set(x, y, z);
    this.root.rotation.y = yaw;
    this.body.rotation.x = pitch;
    this.body.rotation.z = roll;
    for (let i = 0; i < 4; i++) {
      this.pivots[i].position.y = WHEEL_R + travel[i];
      this.spins[i].rotation.x = i < 2 ? spinFront : spinRear;
    }
    this.pivots[0].rotation.y = steer;
    this.pivots[1].rotation.y = steer;
  }

  dispose(): void {
    for (const g of this.geos) g.dispose();
    for (const m of this.mats) m.dispose();
  }
}
