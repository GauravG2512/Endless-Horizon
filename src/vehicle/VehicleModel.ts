import * as THREE from 'three';
import { colorize, frustumGeometry, mergeGeometries } from '../utils/geo';
import { VEHICLES, VehicleKind } from './VehicleConfig';

function makeBlobTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(32, 32, 4, 32, 32, 31);
  grad.addColorStop(0, 'rgba(0,0,0,0.68)');
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

interface Spec {
  color: number;
  accent: number;
  caliper: number;
  metal: number;
  rough: number;
  W: number;
  L: number;
  bodyY: number;
  bodyH: number;
  topScale: number;
  hood: [number, number, number, number, number, number, number]; // w,l,tw,tl,h,y,z
  trunk: [number, number, number, number, number, number, number];
  cabin: [number, number, number, number, number, number, number]; // w,l,tw,tl,h,y,z
  roof: [number, number, number, number, number, number, number];
  wheelW: number;
  eye: [number, number, number];
  dash: { z: number; y: number; wheelZ: number; wheelY: number; wheelR: number };
  wing: 'lip' | 'roof' | 'supra' | 'gt';
  suvTrim: boolean;
  headY: number;
  headX: number;
  exhaustTips: [number, number, number][];
}

const SPECS: Record<VehicleKind, Spec> = {
  sedan: {
    color: 0xd9622b, accent: 0xf59e0b, caliper: 0xdc2626, metal: 0.32, rough: 0.42,
    W: 1.78, L: 4.3, bodyY: 0.27, bodyH: 0.51, topScale: 0.94,
    hood: [1.66, 1.48, 1.54, 0.96, 0.14, 0.78, 1.28],
    trunk: [1.66, 1.22, 1.54, 0.84, 0.13, 0.78, -1.46],
    cabin: [1.58, 2.08, 1.32, 1.32, 0.52, 0.78, -0.18],
    roof: [1.32, 1.32, 1.24, 1.22, 0.05, 1.3, -0.18],
    wheelW: 0.25, eye: [0.39, 1.16, -0.12],
    dash: { z: 0.64, y: 0.8, wheelZ: 0.34, wheelY: 0.95, wheelR: 0.175 },
    wing: 'lip', suvTrim: false, headY: 0.63, headX: 0.58,
    exhaustTips: [[0.52, 0.34, -2.16], [-0.52, 0.34, -2.16]],
  },
  suv: {
    color: 0xe3b400, accent: 0xfacc15, caliper: 0xea580c, metal: 0.55, rough: 0.34,
    W: 2.02, L: 5.0, bodyY: 0.37, bodyH: 0.79, topScale: 0.91,
    hood: [1.88, 1.76, 1.7, 1.02, 0.13, 1.16, 1.54],
    trunk: [1.88, 1.48, 1.64, 0.58, 0.22, 1.16, -1.78],
    cabin: [1.76, 2.52, 1.44, 1.52, 0.56, 1.16, -0.34],
    roof: [1.44, 1.52, 1.38, 1.38, 0.06, 1.72, -0.34],
    wheelW: 0.32, eye: [0.45, 1.54, -0.06],
    dash: { z: 0.8, y: 1.12, wheelZ: 0.48, wheelY: 1.28, wheelR: 0.185 },
    wing: 'roof', suvTrim: true, headY: 0.92, headX: 0.7,
    exhaustTips: [
      [0.64, 0.44, -2.51], [0.48, 0.44, -2.51],
      [-0.48, 0.44, -2.51], [-0.64, 0.44, -2.51],
    ],
  },
  supra: {
    color: 0xf2f4f8, accent: 0xff8c00, caliper: 0xdc2626, metal: 0.16, rough: 0.36,
    W: 1.86, L: 4.52, bodyY: 0.21, bodyH: 0.46, topScale: 0.93,
    hood: [1.74, 1.68, 1.54, 1.04, 0.13, 0.67, 1.38],
    trunk: [1.76, 1.06, 1.6, 0.72, 0.13, 0.67, -1.68],
    cabin: [1.56, 2.16, 1.24, 1.22, 0.45, 0.67, -0.22],
    roof: [1.24, 1.16, 1.14, 1.06, 0.04, 1.12, -0.18],
    wheelW: 0.28, eye: [0.39, 1.02, -0.1],
    dash: { z: 0.64, y: 0.72, wheelZ: 0.36, wheelY: 0.86, wheelR: 0.168 },
    wing: 'supra', suvTrim: false, headY: 0.59, headX: 0.61,
    exhaustTips: [[0.54, 0.28, -2.27]],
  },
  super: {
    color: 0x1c4fd8, accent: 0x38bdf8, caliper: 0xfacc15, metal: 0.65, rough: 0.24,
    W: 2.0, L: 4.6, bodyY: 0.17, bodyH: 0.41, topScale: 0.89,
    hood: [1.88, 1.72, 1.6, 0.72, 0.1, 0.58, 1.44],
    trunk: [1.86, 1.62, 1.52, 0.94, 0.23, 0.58, -1.48],
    cabin: [1.56, 1.88, 1.12, 1.12, 0.41, 0.58, -0.02],
    roof: [1.12, 1.12, 1.02, 0.98, 0.04, 0.99, -0.02],
    wheelW: 0.35, eye: [0.39, 0.95, -0.04],
    dash: { z: 0.66, y: 0.63, wheelZ: 0.38, wheelY: 0.77, wheelR: 0.16 },
    wing: 'gt', suvTrim: false, headY: 0.48, headX: 0.68,
    exhaustTips: [
      [0.24, 0.33, -2.31], [0.09, 0.33, -2.31],
      [-0.09, 0.33, -2.31], [-0.24, 0.33, -2.31],
    ],
  },
};

const BOXG = (w: number, h: number, d: number, x: number, y: number, z: number) =>
  new THREE.BoxGeometry(w, h, d).translate(x, y, z);

const UP = new THREE.Vector3(0, 1, 0);

/** Create a strut connecting two exact 3D points p0 and p1. */
function strutBetween(p0: THREE.Vector3, p1: THREE.Vector3, w: number, d: number, hex: number): THREE.BufferGeometry {
  const dir = new THREE.Vector3().subVectors(p1, p0);
  const len = dir.length();
  const mid = new THREE.Vector3().addVectors(p0, p1).multiplyScalar(0.5);
  const q = new THREE.Quaternion().setFromUnitVectors(UP, dir.normalize());
  const g = new THREE.BoxGeometry(w, len, d);
  g.applyQuaternion(q);
  g.translate(mid.x, mid.y, mid.z);
  return colorize(g, hex);
}

/** Low-poly vehicle built from sculpted primitives, multi-spoke wheels, exhaust pipes, and driver cockpit. */
export class VehicleModel {
  readonly kind: VehicleKind;
  readonly root = new THREE.Group();
  readonly body = new THREE.Group();
  readonly blob: THREE.Mesh;
  private steerWheel = new THREE.Object3D();
  private pivots: THREE.Object3D[] = [];
  private spins: THREE.Object3D[] = [];
  private headMat: THREE.MeshBasicMaterial;
  private drlMat: THREE.MeshBasicMaterial;
  private tailMat: THREE.MeshBasicMaterial;
  private blinkLeftMat: THREE.MeshBasicMaterial;
  private blinkRightMat: THREE.MeshBasicMaterial;
  private beamMat!: THREE.MeshBasicMaterial;
  private glowMat!: THREE.SpriteMaterial;
  private blinkLeftGlow!: THREE.SpriteMaterial;
  private blinkRightGlow!: THREE.SpriteMaterial;
  private flameOuterMat!: THREE.MeshBasicMaterial;
  private flameCoreMat!: THREE.MeshBasicMaterial;
  private exhaustFlashMat!: THREE.SpriteMaterial;
  private outerFlames: THREE.Mesh[] = [];
  private coreFlames: THREE.Mesh[] = [];
  private exhaustFlashes: THREE.Sprite[] = [];
  private mats: THREE.Material[] = [];
  private geos: THREE.BufferGeometry[] = [];
  private gaugeCanvas!: HTMLCanvasElement;
  private gaugeCtx!: CanvasRenderingContext2D;
  private gaugeTex!: THREE.CanvasTexture;
  private lastGaugeKey = '';

  constructor(kind: VehicleKind) {
    this.kind = kind;
    const sp = SPECS[kind];
    const cfg = VEHICLES[kind];
    const WB = cfg.wheelbase, TRK = cfg.track, R = cfg.wheelR;
    const hl = sp.L / 2;
    const isSupra = kind === 'supra';

    const bodyMat = new THREE.MeshStandardMaterial({
      color: sp.color,
      metalness: sp.metal,
      roughness: sp.rough,
      flatShading: isSupra,
    });
    const glassMat = new THREE.MeshPhongMaterial({
      color: isSupra ? 0x161c24 : 0x1a2a3a,
      shininess: 110,
      specular: 0x99bbdd,
      transparent: true,
      opacity: isSupra ? 0.84 : 0.76,
      flatShading: isSupra,
    });
    const trimMat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
    const interiorMat = new THREE.MeshLambertMaterial({
      vertexColors: true, flatShading: true, emissive: new THREE.Color(0x1a1e26),
    });
    this.headMat = new THREE.MeshBasicMaterial({ color: 0xfff6dd, toneMapped: false });
    this.drlMat = new THREE.MeshBasicMaterial({ color: isSupra ? 0xff8c00 : 0xe8f6ff, toneMapped: false });
    this.tailMat = new THREE.MeshBasicMaterial({ color: 0x8a0f0f, toneMapped: false });
    this.blinkLeftMat = new THREE.MeshBasicMaterial({ color: 0x3b2204, toneMapped: false });
    this.blinkRightMat = new THREE.MeshBasicMaterial({ color: 0x3b2204, toneMapped: false });
    const wheelMat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
    this.mats.push(bodyMat, glassMat, trimMat, interiorMat, this.headMat, this.drlMat, this.tailMat, this.blinkLeftMat, this.blinkRightMat, wheelMat);

    const fr = (a: number[]) => frustumGeometry(a[0], a[1], a[2], a[3], a[4]).translate(0, a[5], a[6]);

    // --- Painted bodywork (main hull, hood sculpture, rear deck, fender arches, mirrors, spoiler)
    const parts: THREE.BufferGeometry[] = [
      frustumGeometry(sp.W, sp.L, sp.W * sp.topScale, sp.L * (kind === 'super' ? 0.91 : 0.94), sp.bodyH).translate(0, sp.bodyY, 0),
      fr(sp.hood),
      fr(sp.trunk),
      // Side mirror housings
      BOXG(0.17, 0.085, 0.11, sp.W / 2 + 0.07, sp.cabin[5] + 0.15, sp.cabin[6] + sp.cabin[1] * 0.24),
      BOXG(0.17, 0.085, 0.11, -sp.W / 2 - 0.07, sp.cabin[5] + 0.15, sp.cabin[6] + sp.cabin[1] * 0.24),
    ];

    // Sculpted hood power-dome / aero lines
    if (kind === 'sedan') {
      parts.push(frustumGeometry(0.86, 1.25, 0.72, 0.85, 0.045).translate(0, sp.hood[5] + sp.hood[4] - 0.01, sp.hood[6] - 0.04));
    } else if (kind === 'suv') {
      parts.push(frustumGeometry(1.12, 1.48, 0.96, 0.95, 0.055).translate(0, sp.hood[5] + sp.hood[4] - 0.01, sp.hood[6] - 0.05));
    } else if (isSupra) {
      // Toyota Supra MK4 sculpted hood bulge, faceted front nose wedge, lower white chin lip & door handles
      parts.push(
        frustumGeometry(0.92, 1.42, 0.68, 0.94, 0.055).translate(0, sp.hood[5] + sp.hood[4] - 0.01, sp.hood[6] - 0.02),
        // Sloped front nose bumper cap between headlights
        frustumGeometry(1.74, 0.34, 1.62, 0.16, 0.26).translate(0, sp.bodyY + sp.bodyH - 0.06, hl + 0.02),
        // Signature white lower front chin lip spoiler extending forward
        frustumGeometry(sp.W + 0.04, 0.28, sp.W - 0.02, 0.2, 0.075).translate(0, sp.bodyY - 0.03, hl + 0.06),
        // Sculpted white vertical bumper pillars framing the central intercooler
        BOXG(0.11, 0.26, 0.12, 0.44, sp.bodyY + 0.14, hl + 0.03),
        BOXG(0.11, 0.26, 0.12, -0.44, sp.bodyY + 0.14, hl + 0.03),
        // White side skirts & door handles
        BOXG(0.09, 0.09, WB * 0.86, sp.W / 2 + 0.01, sp.bodyY + 0.01, 0),
        BOXG(0.09, 0.09, WB * 0.86, -sp.W / 2 - 0.01, sp.bodyY + 0.01, 0),
        BOXG(0.04, 0.035, 0.15, sp.W / 2 + 0.015, 0.64, -0.28),
        BOXG(0.04, 0.035, 0.15, -sp.W / 2 - 0.015, 0.64, -0.28),
      );
      // Iconic Toyota Supra A80 tall hoop rear wing (swept side pylons + wide upper airfoil)
      for (const sx of [1, -1]) {
        parts.push(
          strutBetween(
            new THREE.Vector3(sx * 0.76, sp.trunk[5] + 0.06, -1.96),
            new THREE.Vector3(sx * 0.72, 1.15, -2.14),
            0.075, 0.28, sp.color,
          ),
        );
      }
      parts.push(
        frustumGeometry(1.54, 0.30, 1.48, 0.24, 0.055).translate(0, 1.13, -2.14),
      );
    } else {
      // Hyper Coupe sculpted front fenders & rear haunches
      for (const sx of [1, -1]) {
        parts.push(frustumGeometry(0.46, 1.55, 0.36, 1.15, 0.075).translate(sx * 0.66, sp.hood[5] + 0.04, 1.38));
        parts.push(frustumGeometry(0.5, 1.5, 0.38, 1.1, 0.08).translate(sx * 0.68, sp.trunk[5] + 0.08, -1.25));
      }
    }

    // Body-colored fender flares over all 4 wheel arches
    for (const sx of [1, -1]) {
      for (const sz of [1, -1]) {
        const ax = sx * (sp.W / 2 - 0.02);
        const az = sz * (WB / 2);
        parts.push(BOXG(0.08, 0.06, R * 2.25, ax, R * 1.98, az));
        parts.push(BOXG(0.08, R * 0.78, 0.12, ax, R * 1.62, az + R * 1.08));
        parts.push(BOXG(0.08, R * 0.78, 0.12, ax, R * 1.62, az - R * 1.08));
      }
    }

    // Spoilers / wings
    if (sp.wing === 'lip') {
      parts.push(frustumGeometry(1.56, 0.22, 1.48, 0.14, 0.07).translate(0, sp.trunk[5] + sp.trunk[4] - 0.01, -hl + 0.16));
    } else if (sp.wing === 'roof') {
      parts.push(BOXG(1.42, 0.06, 0.28, 0, sp.roof[5] + 0.04, sp.roof[6] - sp.roof[1] * 0.52));
    }

    const bodyGeo = mergeGeometries(parts);
    const glassParts: THREE.BufferGeometry[] = [fr(sp.cabin)];
    if (isSupra) {
      // Smooth fastback rear hatch glass slope
      glassParts.push(frustumGeometry(1.5, 0.88, 1.2, 0.26, 0.28).translate(0, sp.trunk[5] + 0.08, -1.16));
    }
    const glassGeo = mergeGeometries(glassParts);
    const roofGeo = fr(sp.roof);

    // --- Dark/metallic exterior trim: splitters, grilles, diffusers, window frames, exhaust tips, GT wing
    const trimParts: THREE.BufferGeometry[] = [];
    if (isSupra) {
      trimParts.push(
        // Central wide intercooler opening + horizontal metallic intercooler fins
        colorize(BOXG(0.78, 0.23, 0.08, 0, sp.bodyY + 0.13, hl + 0.025), 0x14171d),
        colorize(BOXG(0.72, 0.19, 0.06, 0, sp.bodyY + 0.13, hl + 0.032), 0x6f7782),
      );
      for (let f = 0; f < 5; f++) {
        trimParts.push(colorize(BOXG(0.70, 0.014, 0.07, 0, sp.bodyY + 0.06 + f * 0.035, hl + 0.036), 0x262b33));
      }
      // Left & right dark bumper side air intakes below the amber turn signals
      for (const sx of [1, -1]) {
        trimParts.push(
          colorize(BOXG(0.28, 0.16, 0.08, sx * 0.67, sp.bodyY + 0.11, hl + 0.02), 0x14171d),
          // Smoked headlight housing bezel
          colorize(BOXG(0.36, 0.13, 0.12, sx * sp.headX, sp.headY, hl - 0.01), 0x1e222a),
          // Signature Supra side air scoop ahead of rear wheel arch
          colorize(BOXG(0.09, 0.18, 0.26, sx * (sp.W / 2 - 0.005), 0.37, -WB / 2 + 0.50), 0x15181e),
          // Mirror stalks & glass
          colorize(BOXG(0.08, 0.04, 0.06, sx * (sp.W / 2), sp.cabin[5] + 0.13, sp.cabin[6] + sp.cabin[1] * 0.24), 0x1e222a),
          colorize(BOXG(0.13, 0.06, 0.02, sx * (sp.W / 2 + 0.07), sp.cabin[5] + 0.15, sp.cabin[6] + sp.cabin[1] * 0.24 - 0.055), 0x9cb4c9),
        );
      }
      // Black Toyota oval emblem on the front nose
      const badgeRing = new THREE.TorusGeometry(0.065, 0.011, 8, 20);
      badgeRing.scale(1.35, 0.92, 1);
      badgeRing.translate(0, 0.57, hl + 0.055);
      const badgeInner = new THREE.TorusGeometry(0.042, 0.009, 8, 16);
      badgeInner.scale(0.65, 0.92, 1);
      badgeInner.translate(0, 0.57, hl + 0.057);
      trimParts.push(colorize(badgeRing, 0x181b20), colorize(badgeInner, 0x181b20));
      // Subtle dark rear lower diffuser insert
      trimParts.push(
        colorize(BOXG(sp.W * 0.68, 0.12, 0.12, 0, sp.bodyY + 0.04, -hl - 0.01), 0x1a1d24),
        colorize(BOXG(0.38, 0.13, 0.08, 0.61, sp.bodyY + sp.bodyH * 0.82, -hl - 0.01), 0x1d2129),
        colorize(BOXG(0.38, 0.13, 0.08, -0.61, sp.bodyY + sp.bodyH * 0.82, -hl - 0.01), 0x1d2129),
      );
    } else {
      trimParts.push(
        // Front & rear bumpers
        colorize(BOXG(sp.W - 0.02, 0.18, 0.22, 0, sp.bodyY + 0.09, hl - 0.02), 0x1f2228),
        colorize(BOXG(sp.W - 0.02, 0.2, 0.24, 0, sp.bodyY + 0.1, -hl + 0.02), 0x1b1e24),
        // Front chin splitter
        colorize(BOXG(sp.W + 0.04, 0.04, 0.28, 0, sp.bodyY - 0.01, hl + 0.04), 0x14161a),
        // Main front grille + side air intakes
        colorize(BOXG(sp.W * 0.48, sp.bodyH * 0.34, 0.06, 0, sp.bodyY + sp.bodyH * 0.52, hl + 0.015), 0x121418),
        colorize(BOXG(sp.W * 0.2, sp.bodyH * 0.24, 0.06, sp.W * 0.36, sp.bodyY + sp.bodyH * 0.32, hl + 0.01), 0x15181e),
        colorize(BOXG(sp.W * 0.2, sp.bodyH * 0.24, 0.06, -sp.W * 0.36, sp.bodyY + sp.bodyH * 0.32, hl + 0.01), 0x15181e),
        // Side skirts
        colorize(BOXG(0.11, 0.09, WB * 0.82, sp.W / 2 - 0.01, sp.bodyY + 0.01, 0), 0x1a1d23),
        colorize(BOXG(0.11, 0.09, WB * 0.82, -sp.W / 2 + 0.01, sp.bodyY + 0.01, 0), 0x1a1d23),
        // Rear diffuser + vertical strakes
        colorize(BOXG(sp.W * 0.72, 0.14, 0.16, 0, sp.bodyY + 0.06, -hl - 0.01), 0x14161a),
        colorize(BOXG(0.03, 0.13, 0.2, 0.28, sp.bodyY + 0.06, -hl - 0.02), 0x262a32),
        colorize(BOXG(0.03, 0.13, 0.2, 0, sp.bodyY + 0.06, -hl - 0.02), 0x262a32),
        colorize(BOXG(0.03, 0.13, 0.2, -0.28, sp.bodyY + 0.06, -hl - 0.02), 0x262a32),
        // Mirror stalks & glass
        colorize(BOXG(0.08, 0.04, 0.06, sp.W / 2 - 0.01, sp.cabin[5] + 0.14, sp.cabin[6] + sp.cabin[1] * 0.24), 0x1b1e24),
        colorize(BOXG(0.08, 0.04, 0.06, -sp.W / 2 + 0.01, sp.cabin[5] + 0.14, sp.cabin[6] + sp.cabin[1] * 0.24), 0x1b1e24),
        colorize(BOXG(0.12, 0.06, 0.02, sp.W / 2 + 0.06, sp.cabin[5] + 0.16, sp.cabin[6] + sp.cabin[1] * 0.24 - 0.055), 0x9cb4c9),
        colorize(BOXG(0.12, 0.06, 0.02, -sp.W / 2 - 0.06, sp.cabin[5] + 0.16, sp.cabin[6] + sp.cabin[1] * 0.24 - 0.055), 0x9cb4c9),
        // Roof shark-fin antenna
        colorize(frustumGeometry(0.05, 0.18, 0.02, 0.06, 0.08).translate(0, sp.roof[5] + sp.roof[4], sp.roof[6] - sp.roof[1] * 0.35), 0x1e2229),
      );
    }

    // Dark wheel well liners
    for (const sx of [1, -1]) {
      for (const sz of [1, -1]) {
        trimParts.push(colorize(BOXG(0.32, R * 1.45, R * 2.4, sx * (TRK / 2 - 0.08), R * 1.25, sz * WB / 2), 0x121316));
      }
    }

    // Chrome/titanium exhaust pipes at exact exhaustTips positions
    const pipeR = isSupra ? 0.078 : 0.055;
    for (const [exX, exY, exZ] of sp.exhaustTips) {
      const pipe = new THREE.CylinderGeometry(pipeR, pipeR * 1.12, 0.22, 14).rotateX(Math.PI / 2).translate(exX, exY, exZ + 0.03);
      const bore = new THREE.CylinderGeometry(pipeR * 0.78, pipeR * 0.78, 0.23, 12).rotateX(Math.PI / 2).translate(exX, exY, exZ + 0.028);
      trimParts.push(colorize(pipe, 0xc8cfd8), colorize(bore, 0x0d0e11));
    }

    if (kind === 'super') {
      // Carbon GT rear wing + uprights
      trimParts.push(
        colorize(BOXG(1.94, 0.045, 0.38, 0, 1.12, -2.06), 0x181b20),
        colorize(BOXG(0.04, 0.14, 0.42, 0.96, 1.12, -2.06), sp.color),
        colorize(BOXG(0.04, 0.14, 0.42, -0.96, 1.12, -2.06), sp.color),
        colorize(BOXG(0.055, 0.38, 0.26, 0.56, 0.92, -2.02), 0x1c1f26),
        colorize(BOXG(0.055, 0.38, 0.26, -0.56, 0.92, -2.02), 0x1c1f26),
        // Side intake scoops
        colorize(BOXG(0.14, 0.24, 0.72, sp.W / 2 - 0.02, 0.42, -0.45), 0x15181e),
        colorize(BOXG(0.14, 0.24, 0.72, -sp.W / 2 + 0.02, 0.42, -0.45), 0x15181e),
        // Mid-engine louvered bay deck
        colorize(BOXG(1.08, 0.06, 0.85, 0, 0.78, -1.25), 0x191c22),
      );
      for (let i = 0; i < 4; i++) {
        trimParts.push(colorize(BOXG(0.96, 0.025, 0.07, 0, 0.82, -0.95 - i * 0.18), 0x2f3540));
      }
    } else if (sp.suvTrim) {
      // SUV rugged wheel-arch cladding, roof rails, skid plate
      for (const sx of [1, -1]) {
        trimParts.push(colorize(BOXG(0.07, 0.065, 1.95, sx * 0.62, sp.roof[5] + 0.07, sp.roof[6]), 0x262930));
      }
      trimParts.push(
        colorize(BOXG(sp.W - 0.08, 0.12, 0.12, 0, 1.0, hl - 0.01), 0x1b1e24),
        colorize(BOXG(0.92, 0.14, 0.08, 0, sp.bodyY + 0.04, hl + 0.03), 0x9aa2ae),
      );
    }

    const trimGeo = mergeGeometries(trimParts);

    // --- Headlights, LED DRL / Amber Indicators & Taillights
    let headGeo: THREE.BufferGeometry;
    let drlGeo: THREE.BufferGeometry;
    let tailGeo: THREE.BufferGeometry;
    let blinkLeftGeo: THREE.BufferGeometry;
    let blinkRightGeo: THREE.BufferGeometry;
    const tailY = sp.bodyY + sp.bodyH * 0.82;
    let rearBlinkX = sp.headX;

    if (isSupra) {
      // Supra MK4 signature twin round projector headlights inside each dark housing
      const projParts: THREE.BufferGeometry[] = [];
      for (const sx of [1, -1]) {
        projParts.push(
          new THREE.CylinderGeometry(0.046, 0.046, 0.04, 14).rotateX(Math.PI / 2).translate(sx * (sp.headX + 0.075), sp.headY, hl + 0.045),
          new THREE.CylinderGeometry(0.046, 0.046, 0.04, 14).rotateX(Math.PI / 2).translate(sx * (sp.headX - 0.075), sp.headY, hl + 0.045),
        );
      }
      headGeo = mergeGeometries(projParts);

      // Amber-orange front & rear fender side markers
      const amberParts: THREE.BufferGeometry[] = [];
      for (const sx of [1, -1]) {
        amberParts.push(
          BOXG(0.035, 0.045, 0.14, sx * (sp.W / 2 + 0.008), 0.48, WB / 2 + 0.54),
          BOXG(0.035, 0.045, 0.13, sx * (sp.W / 2 + 0.008), 0.50, -WB / 2 - 0.52),
        );
      }
      drlGeo = mergeGeometries(amberParts);

      // Classic Supra quad round taillights: inner 3 red brake/tail pods + outer round amber turn signal pod
      const supraTails: THREE.BufferGeometry[] = [];
      for (const sx of [1, -1]) {
        for (const off of [-0.11, -0.035, 0.04]) {
          supraTails.push(
            new THREE.CylinderGeometry(0.034, 0.034, 0.04, 12).rotateX(Math.PI / 2).translate(sx * (0.61 + off), tailY, -hl - 0.045),
          );
        }
      }
      tailGeo = mergeGeometries(supraTails);

      rearBlinkX = 0.61 + 0.115; // 0.725m outboard pod on each rear cluster
      const makeSupraBlinker = (sx: number) =>
        mergeGeometries([
          // Outermost round pod in Supra rear taillight cluster
          new THREE.CylinderGeometry(0.035, 0.035, 0.042, 12).rotateX(Math.PI / 2).translate(sx * rearBlinkX, tailY, -hl - 0.046),
          // Matching front bumper amber turn signal
          BOXG(0.24, 0.062, 0.068, sx * 0.67, sp.bodyY + 0.255, hl + 0.033),
        ]);
      blinkLeftGeo = makeSupraBlinker(1);
      blinkRightGeo = makeSupraBlinker(-1);
    } else {
      const lampW = kind === 'super' ? 0.46 : 0.34;
      const tailOuterHalf = (lampW + 0.06) * 0.5;
      const blinkW = kind === 'super' ? 0.13 : 0.105;
      rearBlinkX = sp.headX + tailOuterHalf - blinkW * 0.5;

      headGeo = mergeGeometries([
        BOXG(lampW, 0.1, 0.06, sp.headX, sp.headY, hl + 0.02),
        BOXG(lampW, 0.1, 0.06, -sp.headX, sp.headY, hl + 0.02),
      ]);
      drlGeo = mergeGeometries([
        BOXG(lampW + 0.08, 0.028, 0.065, sp.headX, sp.headY - 0.055, hl + 0.022),
        BOXG(lampW + 0.08, 0.028, 0.065, -sp.headX, sp.headY - 0.055, hl + 0.022),
      ]);
      const tailParts: THREE.BufferGeometry[] = [
        BOXG(lampW + 0.06, 0.11, 0.06, sp.headX, tailY, -hl - 0.02),
        BOXG(lampW + 0.06, 0.11, 0.06, -sp.headX, tailY, -hl - 0.02),
      ];
      if (kind === 'super' || kind === 'suv') {
        tailParts.push(BOXG(sp.headX * 2, 0.032, 0.062, 0, tailY, -hl - 0.022));
      }
      tailGeo = mergeGeometries(tailParts);

      const makeStdBlinker = (sx: number) =>
        mergeGeometries([
          // Integrated on the outer edge of each vehicle's rear tail light assembly
          BOXG(blinkW, 0.11, 0.064, sx * rearBlinkX, tailY, -hl - 0.023),
          // Matching front outer corner turn signal
          BOXG(blinkW, 0.034, 0.068, sx * (sp.headX + lampW * 0.5 - blinkW * 0.35), sp.headY - 0.055, hl + 0.025),
        ]);
      blinkLeftGeo = makeStdBlinker(1);
      blinkRightGeo = makeStdBlinker(-1);
    }

    // --- Detailed 5-spoke alloy wheel + brake rotor + caliper
    const ww = sp.wheelW;
    const wheelParts: THREE.BufferGeometry[] = [
      colorize(new THREE.CylinderGeometry(R, R, ww, 20).rotateZ(Math.PI / 2), 0x18191c),
      colorize(new THREE.CylinderGeometry(R * 0.66, R * 0.66, ww + 0.015, 16).rotateZ(Math.PI / 2), isSupra ? 0xd4dae3 : 0xc7cdd6),
      colorize(new THREE.CylinderGeometry(R * 0.56, R * 0.56, ww - 0.04, 14).rotateZ(Math.PI / 2), 0x454a54),
      colorize(new THREE.CylinderGeometry(R * 0.18, R * 0.18, ww + 0.035, 10).rotateZ(Math.PI / 2), 0x22252c),
    ];
    for (let s = 0; s < 5; s++) {
      const ang = (s / 5) * Math.PI * 2;
      const spk = new THREE.BoxGeometry(ww + 0.025, R * 0.13, R * 1.18);
      spk.rotateX(ang);
      wheelParts.push(colorize(spk, isSupra ? 0xbec5d0 : 0x9aa2b0));
    }
    const wheelGeo = mergeGeometries(wheelParts);

    // --- Cabin interior (visible through tinted windows)
    const d = sp.dash;
    const ex = sp.eye[0];
    const dashTop = d.y + 0.11;
    const wHalf = sp.W * 0.5 - 0.1;
    const roofBotY = sp.roof[5] - 0.01;
    const interParts: THREE.BufferGeometry[] = [
      colorize(BOXG(sp.W - 0.22, 0.22, 0.46, 0, d.y, d.z), 0x282c36),
      colorize(BOXG(sp.W - 0.26, 0.045, 0.4, 0, dashTop, d.z - 0.02), 0x373c4a),
      colorize(BOXG(sp.W - 0.3, 0.022, 0.04, 0, d.y + 0.05, d.z - 0.22), sp.accent),
      colorize(BOXG(0.42, 0.1, 0.2, ex, dashTop + 0.05, d.z - 0.12), 0x20232b),
      colorize(BOXG(0.11, 0.095, 0.26, ex, d.wheelY - 0.03, d.wheelZ + 0.14), 0x252932),
      colorize(BOXG(0.26, 0.22, 1.05, 0, d.y - 0.06, d.z - 0.58), 0x2e323e),
      colorize(BOXG(0.18, 0.03, 0.45, 0, d.y + 0.06, d.z - 0.55), 0x454b5c),
      colorize(BOXG(0.045, 0.09, 0.045, 0, d.y + 0.11, d.z - 0.44), 0xb8c0ce),
      colorize(BOXG(0.12, 0.16, 0.9, wHalf, d.y + 0.04, d.z - 0.52), 0x313642),
      colorize(BOXG(0.12, 0.16, 0.9, -wHalf, d.y + 0.04, d.z - 0.52), 0x313642),
      colorize(BOXG(0.5, 0.56, 0.14, ex, sp.cabin[5] + 0.08, sp.eye[2] - 0.52), 0x333844),
      colorize(BOXG(0.5, 0.56, 0.14, -ex, sp.cabin[5] + 0.08, sp.eye[2] - 0.52), 0x333844),
    ];

    const frontZ = sp.cabin[6] + sp.cabin[1] * 0.5;
    const roofFrontZ = sp.roof[6] + sp.roof[1] * 0.5;
    const botX = sp.cabin[0] * 0.5 - 0.04;
    const topX = sp.roof[0] * 0.5 - 0.03;
    for (const sx of [1, -1]) {
      interParts.push(
        strutBetween(
          new THREE.Vector3(sx * botX, dashTop + 0.01, frontZ - 0.04),
          new THREE.Vector3(sx * topX, roofBotY, roofFrontZ),
          0.046, 0.052, 0x262a34,
        ),
      );
    }
    interParts.push(
      colorize(BOXG(topX * 2.02, 0.045, 0.14, 0, roofBotY + 0.01, roofFrontZ - 0.04), 0x22252e),
      colorize(BOXG(0.025, 0.06, 0.025, 0, roofBotY - 0.03, roofFrontZ - 0.04), 0x1b1e24),
      colorize(BOXG(0.22, 0.055, 0.025, 0, roofBotY - 0.065, roofFrontZ - 0.05), 0x282d38),
    );

    const inter = mergeGeometries(interParts);

    const wheelGeoList: THREE.BufferGeometry[] = [
      colorize(new THREE.TorusGeometry(d.wheelR, 0.021, 12, 28), 0x22252d),
      colorize(new THREE.CylinderGeometry(0.046, 0.046, 0.042, 14).rotateX(Math.PI / 2), 0x303440),
      colorize(BOXG(d.wheelR * 1.82, 0.026, 0.018, 0, 0, 0), 0x9aa2b2),
      colorize(BOXG(0.026, d.wheelR * 0.88, 0.018, 0, -d.wheelR * 0.44, 0), 0x9aa2b2),
      colorize(BOXG(0.024, 0.04, 0.046, 0, d.wheelR, 0), sp.accent),
    ];
    if (kind !== 'sedan' && kind !== 'supra') {
      wheelGeoList.push(
        colorize(BOXG(0.03, 0.11, 0.012, d.wheelR * 0.68, 0.02, 0.032), 0xc4cbd6),
        colorize(BOXG(0.03, 0.11, 0.012, -d.wheelR * 0.68, 0.02, 0.032), 0xc4cbd6),
      );
    }
    const steerWheelGeo = mergeGeometries(wheelGeoList);

    this.geos.push(bodyGeo, glassGeo, roofGeo, trimGeo, headGeo, drlGeo, tailGeo, blinkLeftGeo, blinkRightGeo, wheelGeo, inter, steerWheelGeo);

    const addMesh = (g: THREE.BufferGeometry, m: THREE.Material, shadow = true) => {
      const mesh = new THREE.Mesh(g, m);
      mesh.castShadow = shadow;
      this.body.add(mesh);
      return mesh;
    };
    addMesh(bodyGeo, bodyMat);
    addMesh(roofGeo, bodyMat);
    addMesh(glassGeo, glassMat);
    addMesh(trimGeo, trimMat);
    addMesh(headGeo, this.headMat, false);
    addMesh(drlGeo, this.drlMat, false);
    addMesh(tailGeo, this.tailMat, false);
    addMesh(blinkLeftGeo, this.blinkLeftMat, false);
    addMesh(blinkRightGeo, this.blinkRightMat, false);
    addMesh(inter, interiorMat, false);

    // Digital instrument cluster canvas (initialized cleanly)
    this.gaugeCanvas = document.createElement('canvas');
    this.gaugeCanvas.width = 512;
    this.gaugeCanvas.height = 256;
    this.gaugeCtx = this.gaugeCanvas.getContext('2d')!;
    this.gaugeTex = new THREE.CanvasTexture(this.gaugeCanvas);
    this.gaugeTex.colorSpace = THREE.SRGBColorSpace;
    this.drawGauges(cfg.idle, cfg.redline, 0, '1', 1);

    const tilt = new THREE.Group();
    tilt.position.set(ex, d.wheelY, d.wheelZ);
    tilt.rotation.x = 0.42;
    this.steerWheel.add(new THREE.Mesh(steerWheelGeo, interiorMat));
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

    this.root.add(this.body);

    // Headlight volumetric cones + tail glow sprites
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
    const tailTex = new THREE.CanvasTexture(gc);
    this.glowMat = new THREE.SpriteMaterial({
      map: tailTex, color: 0xffffff, transparent: true, opacity: 0, depthWrite: false,
      blending: THREE.AdditiveBlending, fog: false, toneMapped: false,
    });
    this.mats.push(this.glowMat);
    for (const sx of [sp.headX, -sp.headX]) {
      const spr = new THREE.Sprite(this.glowMat);
      spr.position.set(sx, tailY, -hl - 0.1);
      spr.scale.setScalar(1.3);
      this.body.add(spr);
    }

    // Amber turn-signal / hazard glow sprites positioned at each car's rear tail light outer corners
    const bc = document.createElement('canvas');
    bc.width = bc.height = 64;
    const bg = bc.getContext('2d')!;
    const bgr = bg.createRadialGradient(32, 32, 2, 32, 32, 31);
    bgr.addColorStop(0, 'rgba(255,175,25,1)');
    bgr.addColorStop(0.42, 'rgba(255,130,10,0.48)');
    bgr.addColorStop(1, 'rgba(255,100,0,0)');
    bg.fillStyle = bgr;
    bg.fillRect(0, 0, 64, 64);
    const blinkTex = new THREE.CanvasTexture(bc);

    this.blinkLeftGlow = new THREE.SpriteMaterial({
      map: blinkTex, color: 0xffffff, transparent: true, opacity: 0, depthWrite: false,
      blending: THREE.AdditiveBlending, fog: false, toneMapped: false,
    });
    this.blinkRightGlow = new THREE.SpriteMaterial({
      map: blinkTex, color: 0xffffff, transparent: true, opacity: 0, depthWrite: false,
      blending: THREE.AdditiveBlending, fog: false, toneMapped: false,
    });
    this.mats.push(this.blinkLeftGlow, this.blinkRightGlow);

    const leftSpr = new THREE.Sprite(this.blinkLeftGlow);
    leftSpr.position.set(rearBlinkX, tailY, -hl - 0.11);
    leftSpr.scale.setScalar(1.05);
    this.body.add(leftSpr);

    const rightSpr = new THREE.Sprite(this.blinkRightGlow);
    rightSpr.position.set(-rearBlinkX, tailY, -hl - 0.11);
    rightSpr.scale.setScalar(1.05);
    this.body.add(rightSpr);

    // Layered exhaust flames (supports both blue NOS jet & fiery orange-gold gear-shift backfire pops)
    const outerFlameGeo = new THREE.ConeGeometry(0.14, 1.55, 10, 1, true).rotateX(-Math.PI / 2).translate(0, 0, -0.775);
    const coreFlameGeo = new THREE.ConeGeometry(0.075, 0.95, 8, 1, true).rotateX(-Math.PI / 2).translate(0, 0, -0.475);
    this.geos.push(outerFlameGeo, coreFlameGeo);
    this.flameOuterMat = new THREE.MeshBasicMaterial({
      color: 0x66b3ff, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide, fog: false, toneMapped: false,
    });
    this.flameCoreMat = new THREE.MeshBasicMaterial({
      color: 0xeaf6ff, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide, fog: false, toneMapped: false,
    });
    this.mats.push(this.flameOuterMat, this.flameCoreMat);

    const fc = document.createElement('canvas');
    fc.width = fc.height = 64;
    const fg = fc.getContext('2d')!;
    const fgr = fg.createRadialGradient(32, 32, 2, 32, 32, 30);
    fgr.addColorStop(0, 'rgba(255,245,220,1)');
    fgr.addColorStop(0.45, 'rgba(255,155,65,0.6)');
    fgr.addColorStop(1, 'rgba(255,100,20,0)');
    fg.fillStyle = fgr;
    fg.fillRect(0, 0, 64, 64);
    this.exhaustFlashMat = new THREE.SpriteMaterial({
      map: new THREE.CanvasTexture(fc), color: 0xffffff, transparent: true, opacity: 0, depthWrite: false,
      blending: THREE.AdditiveBlending, fog: false, toneMapped: false,
    });
    this.mats.push(this.exhaustFlashMat);

    for (const [exX, exY, exZ] of sp.exhaustTips) {
      const fOut = new THREE.Mesh(outerFlameGeo, this.flameOuterMat);
      fOut.position.set(exX, exY, exZ - 0.03);
      fOut.frustumCulled = false;
      fOut.visible = false;
      this.body.add(fOut);
      this.outerFlames.push(fOut);

      const fCore = new THREE.Mesh(coreFlameGeo, this.flameCoreMat);
      fCore.position.set(exX, exY, exZ - 0.03);
      fCore.frustumCulled = false;
      fCore.visible = false;
      this.body.add(fCore);
      this.coreFlames.push(fCore);

      const flash = new THREE.Sprite(this.exhaustFlashMat);
      flash.position.set(exX, exY, exZ - 0.14);
      flash.scale.setScalar(0.85);
      flash.visible = false;
      this.body.add(flash);
      this.exhaustFlashes.push(flash);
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

  /** Update the digital instrument cluster data. */
  drawGauges(rpm: number, redline: number, speedKmh: number, gear: string, nos: number): void {
    const spd = Math.round(speedKmh);
    const r01 = Math.max(0, Math.min(1, rpm / Math.max(4000, redline)));
    const bars = Math.round(r01 * 20);
    const nosBars = Math.round(Math.max(0, Math.min(1, nos)) * 12);
    const shiftFlash = r01 > 0.9 ? 1 : 0;
    const key = `${spd}|${bars}|${gear}|${nosBars}|${shiftFlash}`;
    if (key === this.lastGaugeKey) return;
    this.lastGaugeKey = key;

    const g = this.gaugeCtx;
    g.fillStyle = shiftFlash ? '#1c0f14' : '#090e16';
    g.fillRect(0, 0, 512, 256);

    for (let i = 0; i < 20; i++) {
      const x = 24 + i * 23.4;
      g.fillStyle = i < bars ? (i >= 16 ? '#ef4444' : i >= 12 ? '#f59e0b' : '#22d3ee') : '#1e293b';
      g.fillRect(x, 24, 18, 36);
    }

    g.fillStyle = '#f8fafc';
    g.font = 'bold 98px sans-serif';
    g.textAlign = 'left';
    g.fillText(String(spd), 32, 174);

    g.fillStyle = '#94a3b8';
    g.font = 'bold 26px sans-serif';
    g.fillText('KM/H', 36, 214);

    g.fillStyle = shiftFlash ? '#dc2626' : '#1e293b';
    g.fillRect(364, 88, 112, 120);
    g.fillStyle = shiftFlash ? '#ffffff' : '#38bdf8';
    g.font = 'bold 80px sans-serif';
    g.textAlign = 'center';
    g.fillText(gear, 420, 174);

    g.fillStyle = '#64748b';
    g.font = 'bold 20px sans-serif';
    g.textAlign = 'left';
    g.fillText('NOS', 210, 182);
    g.fillStyle = '#1e293b';
    g.fillRect(210, 192, 130, 16);
    g.fillStyle = '#60a5fa';
    g.fillRect(210, 192, 130 * (nosBars / 12), 16);

    this.gaugeTex.needsUpdate = true;
  }

  /** Brake light level 0..1 and headlight level 0..1. */
  setLights(brake: number, head: number): void {
    const headGlow = Math.max(0, Math.min(1, head));
    const brakeGlow = Math.max(0, Math.min(1, brake));
    const headColor = this.kind === 'supra' ? 0.85 + headGlow * 1.45 : 0.22 + headGlow * 1.85;
    this.headMat.color.setRGB(headColor, headColor * 0.98, headColor * 0.94);
    if (this.kind === 'supra') {
      // Crisp glowing amber-orange turn signals & fender side markers
      const amb = 0.95 + headGlow * 0.45;
      this.drlMat.color.setRGB(amb * 1.15, amb * 0.56, 0.02);
    } else {
      const drlColor = 0.45 + headGlow * 1.1;
      this.drlMat.color.setRGB(drlColor * 0.88, drlColor * 0.96, drlColor);
    }
    const tailGlow = 0.14 + headGlow * 0.55 + brakeGlow * 2.3;
    this.tailMat.color.setRGB(tailGlow, tailGlow * 0.025, tailGlow * 0.02);
    this.beamMat.opacity = headGlow * 0.09;
    this.glowMat.opacity = Math.min(1, headGlow * 0.55 + brakeGlow * 0.9);
  }

  /** Left and right turn-signal / hazard flasher brightness 0..1. */
  setBlinkers(left: number, right: number): void {
    const l = Math.max(0, Math.min(1, left));
    const r = Math.max(0, Math.min(1, right));
    this.blinkLeftMat.color.setRGB(0.24 + l * 2.35, 0.11 + l * 1.15, 0.015 + l * 0.04);
    this.blinkRightMat.color.setRGB(0.24 + r * 2.35, 0.11 + r * 1.15, 0.015 + r * 0.04);
    this.blinkLeftGlow.opacity = l * 0.88;
    this.blinkRightGlow.opacity = r * 0.88;
  }

  /** Render combined NOS afterburner flames and gear-shift exhaust backfire bursts. */
  setExhaust(nosLevel: number, backfireLevel: number, time: number): void {
    const pulse = backfireLevel > 0.02
      ? backfireLevel * (0.65 + 0.35 * Math.sin(time * 95))
      : 0;
    const level = Math.max(nosLevel, pulse);
    const on = level > 0.03;

    if (on) {
      const nosRatio = nosLevel / Math.max(1e-4, nosLevel + pulse * 1.15);
      this.flameOuterMat.color.setRGB(
        1.0 * (1 - nosRatio) + 0.34 * nosRatio,
        0.46 * (1 - nosRatio) + 0.72 * nosRatio,
        0.10 * (1 - nosRatio) + 1.0 * nosRatio,
      );
      this.flameCoreMat.color.setRGB(
        1.0,
        0.93 * (1 - nosRatio) + 0.97 * nosRatio,
        0.65 * (1 - nosRatio) + 1.0 * nosRatio,
      );
      this.exhaustFlashMat.color.setRGB(
        1.0 * (1 - nosRatio) + 0.45 * nosRatio,
        0.58 * (1 - nosRatio) + 0.82 * nosRatio,
        0.22 * (1 - nosRatio) + 1.0 * nosRatio,
      );
    }

    this.flameOuterMat.opacity = Math.min(0.94, level * (0.76 + 0.24 * Math.sin(time * 68)));
    this.flameCoreMat.opacity = Math.min(0.98, level * (0.85 + 0.15 * Math.cos(time * 82)));
    this.exhaustFlashMat.opacity = Math.min(0.88, level * 0.75);

    const tipScale = this.kind === 'supra' ? 1.25 : 1.0;
    for (let i = 0; i < this.outerFlames.length; i++) {
      const fOut = this.outerFlames[i];
      const fCore = this.coreFlames[i];
      const flash = this.exhaustFlashes[i];
      fOut.visible = on;
      fCore.visible = on;
      flash.visible = on;
      if (on) {
        const flicker = 0.78 + 0.42 * Math.sin(time * 53 + i * 1.7);
        const lenScale = (nosLevel * 1.15 + pulse * 0.76) * flicker * tipScale;
        const radScale = (0.85 + 0.3 * level) * tipScale;
        fOut.scale.set(radScale, radScale, Math.max(0.15, lenScale));
        fCore.scale.set(radScale, radScale, Math.max(0.12, lenScale * 0.9));
        flash.scale.setScalar((0.65 + 0.55 * level * flicker) * tipScale);
      }
    }
  }

  /** Backward-compatible helper for NOS flame intensity 0..1. */
  setNos(level: number, time: number): void {
    this.setExhaust(level, 0, time);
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
    this.gaugeTex.dispose();
  }
}
