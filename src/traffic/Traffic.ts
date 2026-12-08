import * as THREE from 'three';
import { RoadGenerator, RoadPoint, makeRoadPoint } from '../world/RoadGenerator';
import { LANE_U } from '../vehicle/VehicleController';
import { colorize, frustumGeometry, mergeGeometries } from '../utils/geo';
import { clamp } from '../utils/math';

export type TrafficMode = 'none' | 'oneway' | 'twoway';

interface Car {
  s: number;
  u: number;
  dir: number;
  v: number;
  vTarget: number;
  len: number;
  active: boolean;
  scale: THREE.Vector3;
  color: THREE.Color;
}

export interface PlayerRef {
  s: number;
  u: number;
  speed: number;
  halfLen: number;
  halfWidth: number;
}

export interface HitInfo {
  /** closing speed along the road (m/s) */
  closing: number;
  /** +1 = traffic car is to the player's left */
  side: number;
  /** correction to apply along the player's travelling direction (m) */
  pushS: number;
}

const _m = new THREE.Matrix4();
const _p = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const PALETTE = [0xe8e8ea, 0x9aa1a9, 0x2b3a4f, 0xb02a2a, 0x2f6b4a, 0xd9c34a, 0x15161a, 0xc9ccd1, 0x3d5fa8, 0xd37a2a];

/** Lightweight AI traffic: instanced cars on both lanes, simple car-following, lights at night. */
export class Traffic {
  private cars: Car[] = [];
  private mesh: THREE.InstancedMesh;
  private geo: THREE.BufferGeometry;
  private mat: THREE.MeshLambertMaterial;
  private lights: THREE.Points;
  private lightPos: Float32Array;
  private lightCol: Float32Array;
  private lightMat: THREE.PointsMaterial;
  private mode: TrafficMode = 'none';
  private pt: RoadPoint = makeRoadPoint();
  private max = 22;

  constructor(scene: THREE.Scene, private road: RoadGenerator) {
    this.geo = mergeGeometries([
      colorize(frustumGeometry(1.8, 4.3, 1.72, 4.0, 0.55).translate(0, 0.3, 0), 0xffffff),
      colorize(frustumGeometry(1.62, 2.1, 1.3, 1.4, 0.5).translate(0, 0.85, -0.2), 0x1b242e),
      colorize(frustumGeometry(1.4, 1.5, 1.3, 1.3, 0.05).translate(0, 1.35, -0.2), 0xe6e6e6),
      colorize(new THREE.BoxGeometry(0.26, 0.64, 0.64).translate(0.86, 0.32, 1.3), 0x16161a),
      colorize(new THREE.BoxGeometry(0.26, 0.64, 0.64).translate(-0.86, 0.32, 1.3), 0x16161a),
      colorize(new THREE.BoxGeometry(0.26, 0.64, 0.64).translate(0.86, 0.32, -1.3), 0x16161a),
      colorize(new THREE.BoxGeometry(0.26, 0.64, 0.64).translate(-0.86, 0.32, -1.3), 0x16161a),
    ]);
    this.mat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
    this.mesh = new THREE.InstancedMesh(this.geo, this.mat, this.max);
    this.mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(this.max * 3), 3);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
    scene.add(this.mesh);

    this.lightPos = new Float32Array(this.max * 4 * 3);
    this.lightCol = new Float32Array(this.max * 4 * 3);
    const lg = new THREE.BufferGeometry();
    const pa = new THREE.BufferAttribute(this.lightPos, 3);
    pa.setUsage(THREE.DynamicDrawUsage);
    lg.setAttribute('position', pa);
    lg.setAttribute('color', new THREE.BufferAttribute(this.lightCol, 3));
    this.lightMat = new THREE.PointsMaterial({
      size: 1.4, sizeAttenuation: true, vertexColors: true, transparent: true, opacity: 0,
      depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
    });
    this.lights = new THREE.Points(lg, this.lightMat);
    this.lights.frustumCulled = false;
    scene.add(this.lights);

    for (let i = 0; i < this.max; i++) {
      this.cars.push({
        s: 0, u: 0, dir: 1, v: 0, vTarget: 0, len: 4.4, active: false,
        scale: new THREE.Vector3(1, 1, 1), color: new THREE.Color(),
      });
    }
  }

  setMode(mode: TrafficMode, playerS: number): void {
    this.mode = mode;
    const n = mode === 'none' ? 0 : mode === 'oneway' ? 12 : 16;
    for (let i = 0; i < this.cars.length; i++) {
      const c = this.cars[i];
      c.active = i < n;
      if (c.active) this.respawn(c, i, playerS, true);
    }
  }

  private respawn(c: Car, i: number, pS: number, initial: boolean): void {
    const twoWay = this.mode === 'twoway';
    const oncoming = twoWay && i % 2 === 1;
    c.dir = oncoming ? -1 : 1;
    const leftLane = this.mode === 'oneway' && i % 3 === 0;
    c.u = oncoming ? LANE_U : leftLane ? LANE_U : -LANE_U;
    const r = Math.random();
    if (oncoming) {
      c.s = pS + (initial ? 150 + r * 700 : 500 + r * 350);
      c.vTarget = 18 + Math.random() * 12;
    } else if (initial) {
      c.s = pS + (Math.random() < 0.7 ? 80 + r * 650 : -120 - r * 120);
      c.vTarget = (leftLane ? 24 : 14) + Math.random() * 10;
    } else {
      c.s = pS + 450 + r * 300;
      c.vTarget = (leftLane ? 24 : 14) + Math.random() * 10;
    }
    c.v = c.vTarget;
    const k = Math.random();
    const big = k > 0.82;
    c.len = big ? 6.2 : 4.4;
    c.scale.set(big ? 1.15 : 0.95 + Math.random() * 0.12, big ? 1.55 : 0.9 + Math.random() * 0.2, big ? 1.45 : 1);
    c.color.setHex(PALETTE[Math.floor(Math.random() * PALETTE.length)]);
  }

  /** Returns hit info if the player collided with a traffic car this frame. */
  update(dt: number, player: PlayerRef, night: number): HitInfo | null {
    const dayLights = clamp(night, 0, 1);
    let n = 0;
    let hit: HitInfo | null = null;
    for (let i = 0; i < this.cars.length; i++) {
      const c = this.cars[i];
      if (!c.active) continue;
      // car following (same lane, same direction) incl. the player
      let lead = c.vTarget;
      const dirv = c.dir;
      for (let j = 0; j < this.cars.length; j++) {
        if (j === i) continue;
        const o = this.cars[j];
        if (!o.active || o.dir !== dirv || Math.abs(o.u - c.u) > 1.5) continue;
        const gap = (o.s - c.s) * dirv - (o.len + c.len) * 0.5;
        if (gap > 0 && gap < 32) lead = Math.min(lead, Math.max(0, o.v + (gap - 9) * 0.6));
      }
      if (dirv > 0 && Math.abs(player.u - c.u) < 1.7) {
        const gap = c.s - player.s;
        const gp = player.s - c.s - (c.len * 0.5 + player.halfLen);
        if (gp > 0 && gp < 32) lead = Math.min(lead, Math.max(0, Math.abs(player.speed) + (gp - 9) * 0.6));
      }
      c.v += (lead - c.v) * Math.min(1, dt * 1.5);
      c.s += dirv * c.v * dt;

      // recycle
      if (dirv > 0) {
        if (c.s < player.s - 260) this.respawn(c, i, player.s, false);
        else if (c.s > player.s + 950) c.s = player.s - 200;
      } else if (c.s < player.s - 250) this.respawn(c, i, player.s, false);

      // collision with the player
      const ds = c.s - player.s;
      const du = c.u - player.u;
      const lim = (c.len + player.halfLen * 2) * 0.5;
      if (Math.abs(ds) < lim && Math.abs(du) < 0.95 + player.halfWidth) {
        const pen = lim - Math.abs(ds);
        const closing = (player.speed - c.v * dirv);
        hit = { closing, side: du >= 0 ? 1 : -1, pushS: -Math.sign(ds) * pen };
        c.v = Math.max(c.v * 0.6, 3);
      }

      // transform
      this.road.eval(c.s, this.pt);
      const pt = this.pt;
      const x = pt.x + pt.tz * c.u;
      const z = pt.z - pt.tx * c.u;
      const yaw = Math.atan2(pt.tx, pt.tz) + (dirv < 0 ? Math.PI : 0);
      _e.set(-Math.atan(pt.ty * dirv), yaw, 0, 'YXZ');
      _q.setFromEuler(_e);
      _p.set(x, pt.y + 0.05, z);
      _m.compose(_p, _q, c.scale);
      this.mesh.setMatrixAt(n, _m);
      this.mesh.setColorAt(n, c.color);

      // lights (front warm, rear red)
      const fx = Math.sin(yaw), fz = Math.cos(yaw);
      const hl = 2.15 * c.scale.z;
      for (let k = 0; k < 4; k++) {
        const front = k < 2;
        const side = k % 2 === 0 ? 0.6 : -0.6;
        const lx = Math.cos(yaw) * side, lz = -Math.sin(yaw) * side;
        const o = (n * 4 + k) * 3;
        const off = front ? hl : -hl;
        this.lightPos[o] = x + fx * off + lx;
        this.lightPos[o + 1] = pt.y + 0.75;
        this.lightPos[o + 2] = z + fz * off + lz;
        if (front) { this.lightCol[o] = 1; this.lightCol[o + 1] = 0.95; this.lightCol[o + 2] = 0.8; }
        else { this.lightCol[o] = 1; this.lightCol[o + 1] = 0.1; this.lightCol[o + 2] = 0.08; }
      }
      n++;
    }
    this.mesh.count = n;
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
    this.lights.geometry.setDrawRange(0, n * 4);
    (this.lights.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    (this.lights.geometry.attributes.color as THREE.BufferAttribute).needsUpdate = true;
    this.lightMat.opacity = dayLights * 0.9;
    return hit;
  }

  dispose(): void {
    this.geo.dispose();
    this.mat.dispose();
    this.mesh.dispose();
    this.lights.geometry.dispose();
    this.lightMat.dispose();
  }
}
