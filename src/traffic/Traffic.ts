import * as THREE from 'three';
import { RoadGenerator, RoadPoint, makeRoadPoint } from '../world/RoadGenerator';
import { LANE_U, LANE_OUT } from '../vehicle/VehicleController';
import { colorize, frustumGeometry, mergeGeometries } from '../utils/geo';
import { clamp, damp, wrapAngle } from '../utils/math';

export type TrafficMode = 'none' | 'oneway' | 'twoway';
export type TrafficDensity = 'low' | 'medium' | 'high' | 'rush';

export const TRAFFIC_DENSITIES: { id: TrafficDensity; label: string; desc: string }[] = [
  { id: 'low', label: 'Low', desc: 'Light cruising traffic' },
  { id: 'medium', label: 'Medium', desc: 'Balanced highway flow' },
  { id: 'high', label: 'High', desc: 'Busy multi-lane traffic' },
  { id: 'rush', label: 'Rush Hour', desc: 'Dense pack weaving' },
];

const DENSITY_COUNTS: Record<TrafficDensity, { oneway: number; twoway: number }> = {
  low: { oneway: 9, twoway: 12 },
  medium: { oneway: 18, twoway: 22 },
  high: { oneway: 28, twoway: 32 },
  rush: { oneway: 38, twoway: 42 },
};

type VehicleArchetype = 0 | 1 | 2; // 0 = sedan, 1 = suv, 2 = truck

interface ArchetypeSpec {
  len: number;
  halfWidth: number;
  headZ: number;
  tailZ: number;
  lightY: number;
  lightX: number;
}

const ARCHETYPES: ArchetypeSpec[] = [
  // Sedan
  { len: 4.5, halfWidth: 0.92, headZ: 2.25, tailZ: -2.25, lightY: 0.66, lightX: 0.62 },
  // SUV
  { len: 4.9, halfWidth: 1.02, headZ: 2.45, tailZ: -2.45, lightY: 0.88, lightX: 0.72 },
  // Truck
  { len: 6.8, halfWidth: 1.15, headZ: 3.4, tailZ: -3.4, lightY: 0.92, lightX: 0.84 },
];

interface Car {
  type: VehicleArchetype;
  s: number;
  u: number;
  dir: number;
  v: number;
  vTarget: number;
  braking: number;
  active: boolean;
  color: THREE.Color;
}

export interface PlayerRef {
  s: number;
  u: number;
  yaw: number;
  speed: number;
  halfLen: number;
  halfWidth: number;
}

export interface HitInfo {
  /** closing speed along the road (m/s) */
  closing: number;
  /** +1 = traffic car is to the player's left */
  side: number;
  /** correction to apply along the road tangent (m) */
  pushS: number;
  /** correction to apply along the road lateral normal (m) */
  pushU: number;
  /** true when contact was a lateral side-swipe rather than front/rear impact */
  lateral: boolean;
}

export interface NpcLightSample {
  x: number;
  y: number;
  z: number;
  r: number;
  g: number;
  b: number;
  intensity: number;
  distSq: number;
}

const _m = new THREE.Matrix4();
const _p = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _one = new THREE.Vector3(1, 1, 1);

const PALETTE_CAR = [0xe8e8ea, 0x9aa1a9, 0x2b3a4f, 0xb02a2a, 0x2f6b4a, 0xd9c34a, 0x1c1e24, 0xc9ccd1, 0x3d5fa8, 0xd37a2a];
const PALETTE_TRUCK = [0xf0f2f5, 0xd9dde2, 0x334e68, 0xb83b2b, 0x2c6e49, 0xd49b27, 0x525866];

const BOX = (w: number, h: number, d: number, x: number, y: number, z: number) =>
  new THREE.BoxGeometry(w, h, d).translate(x, y, z);

function wheelPair(r: number, w: number, xOff: number, zOff: number): THREE.BufferGeometry[] {
  const mk = (sx: number) => mergeGeometries([
    colorize(new THREE.CylinderGeometry(r, r, w, 14).rotateZ(Math.PI / 2).translate(sx * xOff, r, zOff), 0x17181b),
    colorize(new THREE.CylinderGeometry(r * 0.58, r * 0.58, w + 0.02, 10).rotateZ(Math.PI / 2).translate(sx * xOff, r, zOff), 0xb8bec6),
  ]);
  return [mk(1), mk(-1)];
}

function buildSedanGeo(): THREE.BufferGeometry {
  return mergeGeometries([
    // Lower body
    colorize(frustumGeometry(1.82, 4.46, 1.72, 4.2, 0.5).translate(0, 0.28, 0), 0xffffff),
    // Hood & trunk decks
    colorize(frustumGeometry(1.7, 1.45, 1.56, 1.0, 0.13).translate(0, 0.78, 1.32), 0xf6f6f6),
    colorize(frustumGeometry(1.7, 1.25, 1.56, 0.9, 0.12).translate(0, 0.78, -1.48), 0xf6f6f6),
    // Cabin glass & roof
    colorize(frustumGeometry(1.62, 2.15, 1.32, 1.38, 0.5).translate(0, 0.78, -0.18), 0x1a2634),
    colorize(frustumGeometry(1.32, 1.38, 1.26, 1.28, 0.05).translate(0, 1.28, -0.18), 0xf2f2f2),
    // Bumpers, grille, mirrors
    colorize(BOX(1.84, 0.18, 0.22, 0, 0.34, 2.18), 0x22252a),
    colorize(BOX(1.84, 0.18, 0.22, 0, 0.34, -2.18), 0x22252a),
    colorize(BOX(0.84, 0.16, 0.06, 0, 0.58, 2.22), 0x16181c),
    colorize(BOX(0.18, 0.1, 0.12, 0.92, 0.88, 0.55), 0xe8e8e8),
    colorize(BOX(0.18, 0.1, 0.12, -0.92, 0.88, 0.55), 0xe8e8e8),
    // Headlights & taillights
    colorize(BOX(0.36, 0.11, 0.06, 0.62, 0.66, 2.23), 0xfff6dd),
    colorize(BOX(0.36, 0.11, 0.06, -0.62, 0.66, 2.23), 0xfff6dd),
    colorize(BOX(0.38, 0.12, 0.06, 0.62, 0.7, -2.23), 0x991414),
    colorize(BOX(0.38, 0.12, 0.06, -0.62, 0.7, -2.23), 0x991414),
    ...wheelPair(0.34, 0.24, 0.84, 1.36),
    ...wheelPair(0.34, 0.24, 0.84, -1.36),
  ]);
}

function buildSuvGeo(): THREE.BufferGeometry {
  return mergeGeometries([
    // Muscular tall lower body
    colorize(frustumGeometry(2.02, 4.86, 1.9, 4.58, 0.72).translate(0, 0.36, 0), 0xffffff),
    // Hood
    colorize(frustumGeometry(1.88, 1.65, 1.72, 1.15, 0.14).translate(0, 1.08, 1.48), 0xf6f6f6),
    // Long SUV cabin & roof
    colorize(frustumGeometry(1.84, 2.85, 1.54, 2.2, 0.58).translate(0, 1.08, -0.65), 0x192430),
    colorize(frustumGeometry(1.54, 2.2, 1.48, 2.1, 0.06).translate(0, 1.66, -0.65), 0xf2f2f2),
    // Roof rails
    colorize(BOX(0.08, 0.07, 1.9, 0.64, 1.72, -0.65), 0x2b2e33),
    colorize(BOX(0.08, 0.07, 1.9, -0.64, 1.72, -0.65), 0x2b2e33),
    // Cladding, bumpers, grille, mirrors
    colorize(BOX(2.06, 0.24, 0.26, 0, 0.42, 2.38), 0x1e2024),
    colorize(BOX(2.06, 0.24, 0.26, 0, 0.42, -2.38), 0x1e2024),
    colorize(BOX(1.0, 0.3, 0.08, 0, 0.82, 2.41), 0x17191d),
    colorize(BOX(0.2, 0.12, 0.14, 1.02, 1.18, 0.65), 0xe8e8e8),
    colorize(BOX(0.2, 0.12, 0.14, -1.02, 1.18, 0.65), 0xe8e8e8),
    // Headlights & taillights
    colorize(BOX(0.4, 0.14, 0.06, 0.72, 0.88, 2.43), 0xfff6dd),
    colorize(BOX(0.4, 0.14, 0.06, -0.72, 0.88, 2.43), 0xfff6dd),
    colorize(BOX(0.42, 0.15, 0.06, 0.72, 0.96, -2.43), 0x991414),
    colorize(BOX(0.42, 0.15, 0.06, -0.72, 0.96, -2.43), 0x991414),
    ...wheelPair(0.41, 0.3, 0.94, 1.5),
    ...wheelPair(0.41, 0.3, 0.94, -1.5),
  ]);
}

function buildTruckGeo(): THREE.BufferGeometry {
  return mergeGeometries([
    // Chassis frame
    colorize(BOX(2.05, 0.28, 6.65, 0, 0.56, 0), 0x24272c),
    // Cab lower & upper
    colorize(frustumGeometry(2.18, 1.85, 2.1, 1.72, 1.15).translate(0, 0.68, 2.38), 0xffffff),
    colorize(frustumGeometry(2.08, 1.65, 1.94, 1.42, 0.72).translate(0, 1.83, 2.32), 0x1a2634),
    colorize(BOX(1.96, 0.1, 1.45, 0, 2.56, 2.32), 0xf2f2f2),
    // Cab grille, bumper, mirrors
    colorize(BOX(2.24, 0.32, 0.26, 0, 0.54, 3.28), 0x1f2226),
    colorize(BOX(1.3, 0.48, 0.08, 0, 1.05, 3.31), 0x1b1e23),
    colorize(BOX(0.14, 0.34, 0.12, 1.18, 1.95, 2.85), 0x22252a),
    colorize(BOX(0.14, 0.34, 0.12, -1.18, 1.95, 2.85), 0x22252a),
    // Cargo box
    colorize(BOX(2.28, 2.18, 4.65, 0, 1.82, -0.98), 0xf4f5f7),
    colorize(BOX(2.32, 0.12, 4.7, 0, 2.92, -0.98), 0xd8dce2),
    // Rear under-ride guard & doors seam
    colorize(BOX(2.15, 0.18, 0.16, 0, 0.52, -3.32), 0x2a2d33),
    colorize(BOX(0.05, 2.0, 0.06, 0, 1.82, -3.31), 0x9aa0a8),
    // Headlights & taillights
    colorize(BOX(0.38, 0.18, 0.06, 0.84, 0.88, 3.33), 0xfff6dd),
    colorize(BOX(0.38, 0.18, 0.06, -0.84, 0.88, 3.33), 0xfff6dd),
    colorize(BOX(0.42, 0.16, 0.06, 0.84, 0.72, -3.35), 0x991414),
    colorize(BOX(0.42, 0.16, 0.06, -0.84, 0.72, -3.35), 0x991414),
    ...wheelPair(0.46, 0.3, 0.98, 2.35),
    ...wheelPair(0.46, 0.34, 0.98, -1.45),
    ...wheelPair(0.46, 0.34, 0.98, -2.5),
  ]);
}

function makeGlowSprite(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(32, 32, 2, 32, 32, 31);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.35, 'rgba(255,255,255,0.55)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

/** 4-lane AI traffic: distinct sedan, SUV, and truck models with dynamic headlights, brake lights, and nearby light emitters. */
export class Traffic {
  private cars: Car[] = [];
  private meshes: THREE.InstancedMesh[] = [];
  private geos: THREE.BufferGeometry[] = [];
  private mat: THREE.MeshLambertMaterial;
  private lights: THREE.Points;
  private lightPos: Float32Array;
  private lightCol: Float32Array;
  private lightMat: THREE.PointsMaterial;
  private glowTex: THREE.CanvasTexture;
  private mode: TrafficMode = 'none';
  private density: TrafficDensity = 'medium';
  private pt: RoadPoint = makeRoadPoint();
  private max = 44;
  private counts = [0, 0, 0];

  /** Nearest dynamic NPC light sources around the player (used by LightingManager). */
  readonly nearestLights: NpcLightSample[] = [
    { x: 0, y: 0, z: 0, r: 1, g: 1, b: 1, intensity: 0, distSq: 1e9 },
    { x: 0, y: 0, z: 0, r: 1, g: 1, b: 1, intensity: 0, distSq: 1e9 },
    { x: 0, y: 0, z: 0, r: 1, g: 1, b: 1, intensity: 0, distSq: 1e9 },
  ];

  constructor(scene: THREE.Scene, private road: RoadGenerator) {
    this.geos = [buildSedanGeo(), buildSuvGeo(), buildTruckGeo()];
    this.mat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
    for (let t = 0; t < 3; t++) {
      const m = new THREE.InstancedMesh(this.geos[t], this.mat, this.max);
      m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(this.max * 3), 3);
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      m.frustumCulled = false;
      m.castShadow = true;
      m.receiveShadow = true;
      m.count = 0;
      scene.add(m);
      this.meshes.push(m);
    }

    this.lightPos = new Float32Array(this.max * 4 * 3);
    this.lightCol = new Float32Array(this.max * 4 * 3);
    const lg = new THREE.BufferGeometry();
    const pa = new THREE.BufferAttribute(this.lightPos, 3);
    pa.setUsage(THREE.DynamicDrawUsage);
    const ca = new THREE.BufferAttribute(this.lightCol, 3);
    ca.setUsage(THREE.DynamicDrawUsage);
    lg.setAttribute('position', pa);
    lg.setAttribute('color', ca);

    this.glowTex = makeGlowSprite();
    this.lightMat = new THREE.PointsMaterial({
      size: 2.35, map: this.glowTex, sizeAttenuation: true, vertexColors: true, transparent: true, opacity: 1,
      depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
    });
    this.lights = new THREE.Points(lg, this.lightMat);
    this.lights.frustumCulled = false;
    scene.add(this.lights);

    for (let i = 0; i < this.max; i++) {
      this.cars.push({
        type: 0, s: 0, u: 0, dir: 1, v: 0, vTarget: 0, braking: 0, active: false,
        color: new THREE.Color(),
      });
    }
  }

  setMode(mode: TrafficMode, playerS: number, density?: TrafficDensity): void {
    this.mode = mode;
    if (density) this.density = density;
    this.applyActiveCount(playerS, true);
  }

  setDensity(density: TrafficDensity, playerS: number): void {
    if (this.density === density) return;
    this.density = density;
    if (this.mode !== 'none') this.applyActiveCount(playerS, false);
  }

  private applyActiveCount(playerS: number, resetAll: boolean): void {
    const counts = DENSITY_COUNTS[this.density];
    const n = this.mode === 'none' ? 0 : this.mode === 'oneway' ? counts.oneway : counts.twoway;
    for (let i = 0; i < this.cars.length; i++) {
      const c = this.cars[i];
      const wasActive = c.active;
      c.active = i < n;
      if (c.active && (resetAll || !wasActive)) {
        this.respawn(c, i, playerS, true);
        // Ensure newly spawned mid-session cars don't pop right on top of the player
        if (!resetAll && Math.abs(c.s - playerS) < 55) {
          c.s = playerS + (c.dir > 0 ? 110 + (i % 7) * 35 : 220 + (i % 7) * 45);
        }
      }
    }
  }

  private respawn(c: Car, i: number, pS: number, initial: boolean): void {
    const twoWay = this.mode === 'twoway';
    const oncoming = twoWay && i % 2 === 1;
    c.dir = oncoming ? -1 : 1;

    // 4-lane distribution:
    // Right outer (-LANE_OUT): slower cruisers & trucks
    // Right inner (-LANE_U): medium cruising
    // Left inner (+LANE_U): fast passing (one-way) or oncoming fast (two-way)
    // Left outer (+LANE_OUT): fastest passing (one-way) or oncoming slow/trucks (two-way)
    const laneSlot = i % 4;
    if (twoWay) {
      if (oncoming) {
        c.u = laneSlot === 1 ? LANE_U : LANE_OUT;
      } else {
        c.u = laneSlot === 0 ? -LANE_OUT : -LANE_U;
      }
    } else {
      c.u = laneSlot === 0 ? -LANE_OUT : laneSlot === 1 ? -LANE_U : laneSlot === 2 ? LANE_U : LANE_OUT;
    }

    const r = Math.random();
    const isOuterRight = c.u < -3.5;
    const isOuterLeft = c.u > 3.5;

    // Choose archetype: trucks prefer outer slower lanes
    const k = Math.random();
    if ((isOuterRight || (twoWay && isOuterLeft)) && k > 0.65) c.type = 2;
    else if (k > 0.55) c.type = 1;
    else c.type = 0;

    if (oncoming) {
      c.s = pS + (initial ? 160 + r * 750 : 520 + r * 380);
      c.vTarget = (isOuterLeft ? 15 : 21) + Math.random() * 10;
    } else {
      c.s = initial
        ? pS + (Math.random() < 0.75 ? 70 + r * 700 : -130 - r * 140)
        : pS + 460 + r * 340;
      if (isOuterRight) c.vTarget = 14 + Math.random() * 7;
      else if (c.u < 0) c.vTarget = 19 + Math.random() * 8;
      else if (c.u < 3.5) c.vTarget = 24 + Math.random() * 9;
      else c.vTarget = 29 + Math.random() * 11;
    }
    if (c.type === 2) c.vTarget *= 0.82;
    c.v = c.vTarget;
    c.braking = 0;
    const pal = c.type === 2 ? PALETTE_TRUCK : PALETTE_CAR;
    c.color.setHex(pal[Math.floor(Math.random() * pal.length)]);
  }

  /** Returns hit info if the player collided with a traffic car this frame. */
  update(dt: number, player: PlayerRef, night: number): HitInfo | null {
    const nightGlow = clamp(night, 0, 1);
    this.counts[0] = 0;
    this.counts[1] = 0;
    this.counts[2] = 0;
    let lightIdx = 0;
    let hit: HitInfo | null = null;

    for (let k = 0; k < this.nearestLights.length; k++) {
      this.nearestLights[k].distSq = 1e9;
      this.nearestLights[k].intensity = 0;
    }

    this.road.eval(player.s, this.pt);
    const px = this.pt.x + this.pt.tz * player.u;
    const pz = this.pt.z - this.pt.tx * player.u;
    const roadYaw = Math.atan2(this.pt.tx, this.pt.tz);
    const relYaw = wrapAngle(player.yaw - roadYaw);
    const cosR = Math.abs(Math.cos(relYaw));
    const sinR = Math.abs(Math.sin(relYaw));
    // Yaw-aware player half-extents along road tangent (S) and normal (U)
    const pHalfS = player.halfLen * cosR + player.halfWidth * sinR;
    const pHalfU = player.halfWidth * cosR + player.halfLen * sinR;

    for (let i = 0; i < this.cars.length; i++) {
      const c = this.cars[i];
      if (!c.active) continue;
      const spec = ARCHETYPES[c.type];

      // Car following (same lane, same direction) including player
      let lead = c.vTarget;
      const dirv = c.dir;
      for (let j = 0; j < this.cars.length; j++) {
        if (j === i) continue;
        const o = this.cars[j];
        if (!o.active || o.dir !== dirv || Math.abs(o.u - c.u) > 1.6) continue;
        const oSpec = ARCHETYPES[o.type];
        const gap = (o.s - c.s) * dirv - (oSpec.len + spec.len) * 0.5;
        if (gap > 0 && gap < 36) lead = Math.min(lead, Math.max(0, o.v + (gap - 10) * 0.65));
      }
      if (dirv > 0 && Math.abs(player.u - c.u) < spec.halfWidth + pHalfU + 0.3) {
        const gp = player.s - c.s - (spec.len * 0.5 + pHalfS);
        if (gp > 0 && gp < 36) lead = Math.min(lead, Math.max(0, Math.abs(player.speed) + (gp - 10) * 0.65));
      }

      const prevV = c.v;
      c.v += (lead - c.v) * Math.min(1, dt * 1.8);
      const decel = (prevV - c.v) / Math.max(dt, 1e-4);
      const brakeTarget = decel > 1.2 || lead < c.v - 1.5 ? 1 : 0;
      c.braking = damp(c.braking, brakeTarget, 10, dt);
      c.s += dirv * c.v * dt;

      // Recycle far cars
      if (dirv > 0) {
        if (c.s < player.s - 260) this.respawn(c, i, player.s, false);
        else if (c.s > player.s + 980) c.s = player.s - 200;
      } else if (c.s < player.s - 250) {
        this.respawn(c, i, player.s, false);
      }

      // Player collision (Minimum Translation Vector between yaw-aware player box and NPC box)
      const ds = c.s - player.s;
      const du = c.u - player.u;
      const limS = spec.len * 0.5 + pHalfS;
      const limU = spec.halfWidth + pHalfU;
      const penS = limS - Math.abs(ds);
      const penU = limU - Math.abs(du);
      if (penS > 0 && penU > 0) {
        const lateral = penU < penS;
        const closing = player.speed - c.v * dirv;
        const side = du >= 0 ? 1 : -1;
        if (lateral) {
          const pushU = -side * (penU + 0.03);
          hit = { closing, side, pushS: 0, pushU, lateral: true };
          c.u += side * Math.min(0.18, penU * 0.35);
          c.braking = Math.max(c.braking, 0.6);
        } else {
          const pushS = -(ds >= 0 ? 1 : -1) * (penS + 0.04);
          hit = { closing, side, pushS, pushU: 0, lateral: false };
          if (dirv > 0 && ds > 0 && closing > 0) {
            c.v = Math.min(c.v + closing * 0.45, 42);
          } else {
            c.v = Math.max(c.v * 0.65, 3);
          }
          c.braking = 1;
        }
      }

      // World transform
      this.road.eval(c.s, this.pt);
      const pt = this.pt;
      const x = pt.x + pt.tz * c.u;
      const z = pt.z - pt.tx * c.u;
      const yaw = Math.atan2(pt.tx, pt.tz) + (dirv < 0 ? Math.PI : 0);
      _e.set(-Math.atan(pt.ty * dirv), yaw, 0, 'YXZ');
      _q.setFromEuler(_e);
      _p.set(x, pt.y + 0.03, z);
      _m.compose(_p, _q, _one);

      const idx = this.counts[c.type]++;
      this.meshes[c.type].setMatrixAt(idx, _m);
      this.meshes[c.type].setColorAt(idx, c.color);

      // Dynamic headlights & tail/brake lights
      const fx = Math.sin(yaw), fz = Math.cos(yaw);
      const rx = Math.cos(yaw), rz = -Math.sin(yaw);
      const headLevel = nightGlow;
      const tailLevel = Math.max(nightGlow * 0.45, c.braking * 1.45);

      for (let k = 0; k < 4; k++) {
        const front = k < 2;
        const side = (k % 2 === 0 ? 1 : -1) * spec.lightX;
        const off = front ? spec.headZ : spec.tailZ;
        const o = (lightIdx * 4 + k) * 3;
        this.lightPos[o] = x + fx * off + rx * side;
        this.lightPos[o + 1] = pt.y + spec.lightY;
        this.lightPos[o + 2] = z + fz * off + rz * side;
        if (front) {
          this.lightCol[o] = 1.0 * headLevel;
          this.lightCol[o + 1] = 0.94 * headLevel;
          this.lightCol[o + 2] = 0.78 * headLevel;
        } else {
          this.lightCol[o] = clamp(1.0 * tailLevel, 0, 1.8);
          this.lightCol[o + 1] = clamp(0.1 * tailLevel, 0, 0.35);
          this.lightCol[o + 2] = clamp(0.06 * tailLevel, 0, 0.25);
        }
      }
      lightIdx++;

      // Track nearest NPC light sources for real-time dynamic illumination on the player's car
      const dx = x - px, dz = z - pz;
      const distSq = dx * dx + dz * dz;
      if (distSq < 4200) {
        // Choose headlights if oncoming in front or trailing right behind player, else taillights
        const useHead = (dirv < 0 && ds > -4) || (dirv > 0 && ds < -2);
        const activeLvl = useHead ? headLevel : tailLevel;
        if (activeLvl > 0.12) {
          const off = useHead ? spec.headZ + 0.5 : spec.tailZ - 0.5;
          const lx = x + fx * off;
          const lz = z + fz * off;
          const ly = pt.y + spec.lightY + 0.25;
          // Insert into top 3 nearest
          for (let slot = 0; slot < this.nearestLights.length; slot++) {
            if (distSq < this.nearestLights[slot].distSq) {
              for (let shift = this.nearestLights.length - 1; shift > slot; shift--) {
                Object.assign(this.nearestLights[shift], this.nearestLights[shift - 1]);
              }
              const target = this.nearestLights[slot];
              target.x = lx;
              target.y = ly;
              target.z = lz;
              target.distSq = distSq;
              if (useHead) {
                target.r = 1.0; target.g = 0.94; target.b = 0.8;
                target.intensity = activeLvl * 42;
              } else {
                target.r = 1.0; target.g = 0.14; target.b = 0.08;
                target.intensity = activeLvl * 26;
              }
              break;
            }
          }
        }
      }
    }

    for (let t = 0; t < 3; t++) {
      this.meshes[t].count = this.counts[t];
      this.meshes[t].instanceMatrix.needsUpdate = true;
      const ic = this.meshes[t].instanceColor;
      if (ic) ic.needsUpdate = true;
    }
    this.lights.geometry.setDrawRange(0, lightIdx * 4);
    (this.lights.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    (this.lights.geometry.attributes.color as THREE.BufferAttribute).needsUpdate = true;
    return hit;
  }

  dispose(): void {
    for (const m of this.meshes) m.dispose();
    for (const g of this.geos) g.dispose();
    this.mat.dispose();
    this.lights.geometry.dispose();
    this.lightMat.dispose();
    this.glowTex.dispose();
  }
}
