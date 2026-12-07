import * as THREE from 'three';
import { colorize, frustumGeometry, mergeGeometries } from '../utils/geo';
import { VEHICLES, VehicleKind } from './VehicleConfig';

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

interface Spec {
  color: number;
  metal: number;
  rough: number;
  W: number; L: number; bodyY: number; bodyH: number; topScale: number;
  hood: [number, number, number, number, number, number, number]; // w,l,tw,tl,h,y,z
  trunk: [number, number, number, number, number, number, number];
  cabin: [number, number, number, number, number, number, number]; // w,l,tw,tl,h,y,z
  roof: [number, number, number, number, number, number, number];
  wheelW: number;
  eye: [number, number, number];
  dash: { z: number; y: number; wheelZ: number; wheelY: number; wheelR: number };
  wing: boolean;
  suvTrim: boolean;
  headY: number;
  headX: number;
  exhaust: number;
}

const SPECS: Record<VehicleKind, Spec> = {
  sedan: {
    color: 0xd9622b, metal: 0.25, rough: 0.5, W: 1.78, L: 4.3, bodyY: 0.28, bodyH: 0.5, topScale: 0.955,
    hood: [1.68, 1.45, 1.58, 0.95, 0.13, 0.78, 1.28],
    trunk: [1.68, 1.25, 1.58, 0.85, 0.12, 0.78, -1.45],
    cabin: [1.6, 2.1, 1.34, 1.35, 0.52, 0.78, -0.2],
    roof: [1.34, 1.35, 1.28, 1.25, 0.05, 1.3, -0.2],
    wheelW: 0.24, eye: [0.4, 1.13, -0.1],
    dash: { z: 0.62, y: 0.82, wheelZ: 0.36, wheelY: 0.98, wheelR: 0.17 },
    wing: false, suvTrim: false, headY: 0.64, headX: 0.58, exhaust: 0.5,
  },
  suv: {
    color: 0xe3b400, metal: 0.55, rough: 0.35, W: 2.02, L: 5.0, bodyY: 0.38, bodyH: 0.8, topScale: 0.9,
    hood: [1.9, 1.75, 1.72, 1.0, 0.12, 1.18, 1.55],
    trunk: [1.9, 1.5, 1.66, 0.55, 0.22, 1.18, -1.8],
    cabin: [1.78, 2.55, 1.46, 1.55, 0.58, 1.18, -0.35],
    roof: [1.46, 1.55, 1.4, 1.4, 0.06, 1.76, -0.35],
    wheelW: 0.32, eye: [0.46, 1.5, -0.05],
    dash: { z: 0.78, y: 1.12, wheelZ: 0.5, wheelY: 1.3, wheelR: 0.19 },
    wing: false, suvTrim: true, headY: 0.92, headX: 0.7, exhaust: 0.62,
  },
  super: {
    color: 0x1c4fd8, metal: 0.6, rough: 0.28, W: 2.0, L: 4.6, bodyY: 0.17, bodyH: 0.42, topScale: 0.88,
    hood: [1.9, 1.7, 1.62, 0.7, 0.09, 0.59, 1.45],
    trunk: [1.86, 1.6, 1.5, 0.9, 0.22, 0.59, -1.5],
    cabin: [1.58, 1.9, 1.1, 1.15, 0.4, 0.59, -0.05],
    roof: [1.1, 1.15, 1.0, 1.0, 0.04, 0.99, -0.05],
    wheelW: 0.34, eye: [0.4, 0.96, 0.0],
    dash: { z: 0.62, y: 0.66, wheelZ: 0.42, wheelY: 0.8, wheelR: 0.16 },
    wing: true, suvTrim: false, headY: 0.5, headX: 0.68, exhaust: 0.38,
  },
};

const BOXG = (w: number, h: number, d: number, x: number, y: number, z: number) =>
  new THREE.BoxGeometry(w, h, d).translate(x, y, z);

/** Low-poly vehicle built from merged primitives (shared parametric builder). Includes driver's interior. */
export class VehicleModel {
  readonly kind: VehicleKind;
  readonly root = new THREE.Group();
  readonly body = new THREE.Group();
  readonly eye = new THREE.Object3D();
  readonly eyeTarget = new THREE.Object3D();
  readonly blob: THREE.Mesh;
  readonly eyeBase = new THREE.Vector3();
  private steerWheel = new THREE.Object3D();
  private pivots: THREE.Object3D[] = [];
  private spins: THREE.Object3D[] = [];
  private headMat: THREE.MeshBasicMaterial;
  private tailMat: THREE.MeshBasicMaterial;
  private beamMat!: THREE.MeshBasicMaterial;
  private glowMat!: THREE.SpriteMaterial;
  private flameMat!: THREE.MeshBasicMaterial;
  private flames: THREE.Mesh[] = [];
  private mats: THREE.Material[] = [];
  private geos: THREE.BufferGeometry[] = [];
  private shell: THREE.Mesh[] = [];

  constructor(kind: VehicleKind) {
    this.kind = kind;
    const sp = SPECS[kind];
    const cfg = VEHICLES[kind];
    const WB = cfg.wheelbase, TRK = cfg.track, R = cfg.wheelR;
    const bodyMat = new THREE.MeshStandardMaterial({ color: sp.color, metalness: sp.metal, roughness: sp.rough });
    const glassMat = new THREE.MeshPhongMaterial({ color: 0x1c2a35, shininess: 90, specular: 0x778899 });
    const trimMat = new THREE.MeshLambertMaterial({ color: 0x1d1f22 });
    const interiorMat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
    this.headMat = new THREE.MeshBasicMaterial({ color: 0xfff6dd, toneMapped: false });
    this.tailMat = new THREE.MeshBasicMaterial({ color: 0x7a0d0d, toneMapped: false });
    const wheelMat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
    this.mats.push(bodyMat, glassMat, trimMat, interiorMat, this.headMat, this.tailMat, wheelMat);

    const fr = (a: number[]) => frustumGeometry(a[0], a[1], a[2], a[3], a[4]).translate(0, a[5], a[6]);
    const parts: THREE.BufferGeometry[] = [
      frustumGeometry(sp.W, sp.L, sp.W * sp.topScale, sp.L * (kind === 'super' ? 0.9 : 0.93), sp.bodyH).translate(0, sp.bodyY, 0),
      fr(sp.hood), fr(sp.trunk), fr(sp.roof),
      BOXG(0.16, 0.1, 0.1, sp.W / 2 + 0.08, sp.cabin[5] + 0.22, sp.cabin[6] + sp.cabin[1] * 0.2),
      BOXG(0.16, 0.1, 0.1, -sp.W / 2 - 0.08, sp.cabin[5] + 0.22, sp.cabin[6] + sp.cabin[1] * 0.2),
    ];
    if (sp.wing) {
      parts.push(BOXG(1.9, 0.05, 0.42, 0, 1.12, -2.05), BOXG(0.06, 0.4, 0.3, 0.6, 0.92, -2.0), BOXG(0.06, 0.4, 0.3, -0.6, 0.92, -2.0));
    }
    const bodyGeo = mergeGeometries(parts);
    const glassGeo = fr(sp.cabin);
    const hl = sp.L / 2;
    const trimParts: THREE.BufferGeometry[] = [
      BOXG(sp.W - 0.04, 0.2, 0.2, 0, sp.bodyY + 0.1, hl - 0.02),
      BOXG(sp.W - 0.04, 0.2, 0.2, 0, sp.bodyY + 0.1, -hl + 0.02),
      BOXG(sp.W * 0.5, 0.14, 0.05, 0, sp.bodyY + 0.27, hl + 0.01),
      BOXG(0.1, 0.12, WB * 0.8, sp.W / 2 - 0.02, sp.bodyY + 0.02, 0),
      BOXG(0.1, 0.12, WB * 0.8, -sp.W / 2 + 0.02, sp.bodyY + 0.02, 0),
    ];
    for (const sx of [1, -1]) {
      for (const sz of [1, -1]) {
        trimParts.push(BOXG(0.28, R * 1.4, R * 3, sx * (TRK / 2 - 0.08), R * 1.3, sz * WB / 2));
      }
    }
    if (kind === 'super') {
      trimParts.push(BOXG(0.5, 0.18, 0.7, sp.W / 2 - 0.1, 0.42, -0.5), BOXG(0.5, 0.18, 0.7, -sp.W / 2 + 0.1, 0.42, -0.5));
      trimParts.push(BOXG(1.2, 0.1, 0.5, 0, 0.74, -1.5));
    }
    if (sp.suvTrim) {
      trimParts.push(BOXG(sp.W - 0.1, 0.1, 0.12, 0, 1.0, hl - 0.02));
      trimParts.push(BOXG(0.9, 0.34, 0.06, 0, sp.bodyY + 0.42, hl + 0.01));
    }
    const trimGeo = mergeGeometries(trimParts);
    const lampW = kind === 'super' ? 0.5 : 0.34;
    const headGeo = mergeGeometries([
      BOXG(lampW, 0.12, 0.06, sp.headX, sp.headY, hl + 0.02),
      BOXG(lampW, 0.12, 0.06, -sp.headX, sp.headY, hl + 0.02),
    ]);
    const tailY = sp.bodyY + sp.bodyH * 0.8;
    const tailGeo = mergeGeometries([
      BOXG(lampW + 0.04, 0.12, 0.06, sp.headX, tailY, -hl - 0.02),
      BOXG(lampW + 0.04, 0.12, 0.06, -sp.headX, tailY, -hl - 0.02),
    ]);
    const ww = sp.wheelW;
    const wheelGeo = mergeGeometries([
      colorize(new THREE.CylinderGeometry(R, R, ww, 16).rotateZ(Math.PI / 2), 0x1b1c1e),
      colorize(new THREE.CylinderGeometry(R * 0.62, R * 0.62, ww + 0.02, 10).rotateZ(Math.PI / 2), 0xb9bec4),
      colorize(new THREE.BoxGeometry(ww + 0.03, R * 0.2, R * 1.1), 0x6d7279),
      colorize(new THREE.BoxGeometry(ww + 0.03, R * 1.1, R * 0.2), 0x6d7279),
    ]);

    // --- driver's interior (visible from the first-person camera)
    const d = sp.dash;
    const ex = sp.eye[0];
    const dashTop = d.y + 0.14;
    const inter = mergeGeometries([
      colorize(BOXG(sp.W - 0.25, 0.3, 0.5, 0, d.y, d.z), 0x1a1b1e),
      colorize(BOXG(sp.W - 0.3, 0.05, 0.42, 0, dashTop + 0.01, d.z - 0.02), 0x232428),
      colorize(BOXG(0.62, 0.12, 0.3, ex, dashTop + 0.08, d.z - 0.1), 0x111214),
      colorize(BOXG(0.24, 0.28, 1.0, 0, d.y - 0.08, d.z - 0.6), 0x202125),
      colorize(BOXG(0.52, 0.6, 0.14, ex, sp.cabin[5] + 0.1, sp.eye[2] - 0.55), 0x2a2b30),
      colorize(BOXG(0.52, 0.6, 0.14, -ex, sp.cabin[5] + 0.1, sp.eye[2] - 0.55), 0x2a2b30),
      colorize(BOXG(0.5, 0.1, 0.55, ex, sp.cabin[5] - 0.02, sp.eye[2] - 0.2), 0x2a2b30),
      colorize(BOXG(0.5, 0.1, 0.55, -ex, sp.cabin[5] - 0.02, sp.eye[2] - 0.2), 0x2a2b30),
      colorize(BOXG(0.14, 0.12, 0.7, sp.W / 2 - 0.12, d.y + 0.05, d.z - 0.55), 0x1a1b1e),
      colorize(BOXG(0.14, 0.12, 0.7, -sp.W / 2 + 0.12, d.y + 0.05, d.z - 0.55), 0x1a1b1e),
    ]);
    const wheelParts = mergeGeometries([
      colorize(new THREE.TorusGeometry(d.wheelR, 0.024, 8, 18), 0x121212),
      colorize(new THREE.CylinderGeometry(0.05, 0.05, 0.05, 10).rotateX(Math.PI / 2), 0x2a2a2d),
      colorize(BOXG(d.wheelR * 1.9, 0.03, 0.025, 0, 0, 0), 0x1c1c1e),
      colorize(BOXG(0.03, d.wheelR * 0.95, 0.025, 0, -d.wheelR * 0.48, 0), 0x1c1c1e),
    ]);
    this.geos.push(bodyGeo, glassGeo, trimGeo, headGeo, tailGeo, wheelGeo, inter, wheelParts);

    const addMesh = (g: THREE.BufferGeometry, m: THREE.Material, shadow = true) => {
      const mesh = new THREE.Mesh(g, m);
      mesh.castShadow = shadow;
      this.body.add(mesh);
      return mesh;
    };
    this.shell.push(addMesh(bodyGeo, bodyMat), addMesh(glassGeo, glassMat), addMesh(trimGeo, trimMat));
    addMesh(headGeo, this.headMat, false);
    addMesh(tailGeo, this.tailMat, false);
    addMesh(inter, interiorMat, false);

    const tilt = new THREE.Group();
    tilt.position.set(ex, d.wheelY, d.wheelZ);
    tilt.rotation.x = 0.45;
    this.steerWheel.add(new THREE.Mesh(wheelParts, interiorMat));
    tilt.add(this.steerWheel);
    this.body.add(tilt);

    for (let i = 0; i < 4; i++) {
      const pivot = new THREE.Object3D();
      const spin = new THREE.Object3D();
      const mesh = new THREE.Mesh(wheelGeo, wheelMat);
      mesh.castShadow = true;
      spin.add(mesh);
      pivot.add(spin);
      pivot.position.set(i & 1 ? -TRK / 2 : TRK / 2, R, i < 2 ? WB / 2 : -WB / 2);
      this.body.add(pivot);
      this.pivots.push(pivot);
      this.spins.push(spin);
    }

    this.eyeBase.set(sp.eye[0], sp.eye[1], sp.eye[2]);
    this.eye.position.copy(this.eyeBase);
    this.eyeTarget.position.set(sp.eye[0], sp.eye[1] - 0.12, 22);
    this.body.add(this.eye, this.eyeTarget);
    this.root.add(this.body);

    // Headlight beams + tail glow sprites
    const beamGeo = new THREE.ConeGeometry(2.6, 16, 14, 1, true).rotateX(-Math.PI / 2).translate(0, 0, 8);
    this.geos.push(beamGeo);
    this.beamMat = new THREE.MeshBasicMaterial({
      color: 0xfff1cc, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide, fog: false, toneMapped: false,
    });
    this.mats.push(this.beamMat);
    for (const sx of [sp.headX, -sp.headX]) {
      const beam = new THREE.Mesh(beamGeo, this.beamMat);
      beam.position.set(sx, sp.headY + 0.02, hl + 0.04);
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
    this.glowMat = new THREE.SpriteMaterial({
      map: new THREE.CanvasTexture(gc), color: 0xffffff, transparent: true, opacity: 0, depthWrite: false,
      blending: THREE.AdditiveBlending, fog: false, toneMapped: false,
    });
    this.mats.push(this.glowMat);
    for (const sx of [sp.headX, -sp.headX]) {
      const spr = new THREE.Sprite(this.glowMat);
      spr.position.set(sx, tailY, -hl - 0.1);
      spr.scale.setScalar(1.3);
      this.body.add(spr);
    }

    // NOS flames
    const flameGeo = new THREE.ConeGeometry(0.2, 1.9, 8, 1, true).rotateX(-Math.PI / 2).translate(0, 0, -0.95);
    this.geos.push(flameGeo);
    this.flameMat = new THREE.MeshBasicMaterial({
      color: 0x7fb8ff, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide, fog: false, toneMapped: false,
    });
    this.mats.push(this.flameMat);
    for (const sx of [sp.exhaust, -sp.exhaust]) {
      const f = new THREE.Mesh(flameGeo, this.flameMat);
      f.position.set(sx, sp.bodyY + 0.12, -hl - 0.05);
      f.frustumCulled = false;
      f.visible = false;
      this.body.add(f);
      this.flames.push(f);
    }

    const blobMat = new THREE.MeshBasicMaterial({
      map: makeBlobTexture(), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
    });
    this.mats.push(blobMat);
    const blobGeo = new THREE.PlaneGeometry(sp.W + 0.9, sp.L + 0.9).rotateX(-Math.PI / 2);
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

  /** NOS flame intensity 0..1. */
  setNos(level: number, time: number): void {
    const on = level > 0.03;
    this.flameMat.opacity = Math.min(0.9, level * (0.75 + 0.25 * Math.sin(time * 60)));
    for (let i = 0; i < this.flames.length; i++) {
      const f = this.flames[i];
      f.visible = on;
      if (on) f.scale.set(1, 1, level * (0.8 + 0.4 * Math.sin(time * 47 + i)));
    }
  }

  sync(x: number, y: number, z: number, yaw: number, pitch: number, roll: number, steer: number,
       travel: Float32Array, spinFront: number, spinRear: number, wheelAngle: number): void {
    const R = VEHICLES[this.kind].wheelR;
    this.root.position.set(x, y, z);
    this.root.rotation.y = yaw;
    this.body.rotation.x = pitch;
    this.body.rotation.z = roll;
    for (let i = 0; i < 4; i++) {
      this.pivots[i].position.y = R + travel[i];
      this.spins[i].rotation.x = i < 2 ? spinFront : spinRear;
    }
    this.pivots[0].rotation.y = steer;
    this.pivots[1].rotation.y = steer;
    this.steerWheel.rotation.z = wheelAngle;
  }

  dispose(): void {
    for (const g of this.geos) g.dispose();
    for (const m of this.mats) m.dispose();
  }
}
