import * as THREE from 'three';

export const VT = { PINE: 0, TREE: 1, BUSH: 2, ROCK: 3, GRASS: 4, POST: 5, RAIL: 6, SIGN: 7, BOX: 8, ROOF: 9, CYL: 10 } as const;
export const VEG_TYPE_COUNT = 11;
export const VEG_CAPS: number[] = [420, 220, 140, 60, 520, 56, 110, 4, 380, 140, 40];
export const MAX_LIGHTS = 48;
export const MAX_LIGHT_POOLS = 32;

const _e = new THREE.Euler();
const _q = new THREE.Quaternion();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();
const _m = new THREE.Matrix4();

/** Per-chunk instance data (matrices + colours) for every vegetation / building type. */
export class VegData {
  mat: Float32Array[] = [];
  col: Float32Array[] = [];
  count: number[] = [];
  /** window seed per building box (0 = no windows) */
  win = new Float32Array(VEG_CAPS[VT.BOX]);
  /** street / signal lights: x,y,z,r,g,b */
  lights = new Float32Array(MAX_LIGHTS * 6);
  lightCount = 0;
  /** ground light-pool decal matrices under streetlamps */
  poolMat = new Float32Array(MAX_LIGHT_POOLS * 16);
  poolCount = 0;
  /** water depth grid (waterLevel - terrainY, clamped); -9 where no water */
  wd: Float32Array = new Float32Array(0);

  constructor() {
    for (let i = 0; i < VEG_TYPE_COUNT; i++) {
      this.mat.push(new Float32Array(VEG_CAPS[i] * 16));
      this.col.push(new Float32Array(VEG_CAPS[i] * 3));
      this.count.push(0);
    }
  }

  clear(): void {
    for (let i = 0; i < VEG_TYPE_COUNT; i++) this.count[i] = 0;
    this.lightCount = 0;
    this.poolCount = 0;
  }

  push(type: number, x: number, y: number, z: number, yaw: number, sx: number, sy: number, sz: number,
       r: number, g: number, b: number, pitch = 0, roll = 0): boolean {
    const n = this.count[type];
    if (n >= VEG_CAPS[type]) return false;
    _e.set(pitch, yaw, roll, 'YXZ');
    _q.setFromEuler(_e);
    _p.set(x, y, z);
    _s.set(sx, sy, sz);
    _m.compose(_p, _q, _s);
    _m.toArray(this.mat[type], n * 16);
    const o = n * 3;
    const c = this.col[type];
    c[o] = r;
    c[o + 1] = g;
    c[o + 2] = b;
    this.count[type] = n + 1;
    return true;
  }

  /** Unit box scaled to (lateral w, h, along d), base at y. win > 0 enables the window shader. */
  pushBox(x: number, y: number, z: number, yaw: number, w: number, h: number, d: number, r: number, g: number, b: number, win = 0): void {
    const n = this.count[VT.BOX];
    if (this.push(VT.BOX, x, y, z, yaw, w, h, d, r, g, b)) this.win[n] = win;
  }

  addLight(x: number, y: number, z: number, r: number, g: number, b: number): void {
    if (this.lightCount >= MAX_LIGHTS) return;
    const o = this.lightCount * 6;
    const l = this.lights;
    l[o] = x; l[o + 1] = y; l[o + 2] = z; l[o + 3] = r; l[o + 4] = g; l[o + 5] = b;
    this.lightCount++;
  }

  addLightPool(x: number, y: number, z: number, yaw: number, pitch: number, width: number, length: number): void {
    if (this.poolCount >= MAX_LIGHT_POOLS) return;
    _e.set(pitch, yaw, 0, 'YXZ');
    _q.setFromEuler(_e);
    _p.set(x, y, z);
    _s.set(width, 1, length);
    _m.compose(_p, _q, _s);
    _m.toArray(this.poolMat, this.poolCount * 16);
    this.poolCount++;
  }
}
