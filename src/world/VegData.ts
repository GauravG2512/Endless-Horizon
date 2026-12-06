import * as THREE from 'three';

export const VT = { PINE: 0, TREE: 1, BUSH: 2, ROCK: 3, GRASS: 4, POST: 5, RAIL: 6, SIGN: 7 } as const;
export const VEG_TYPE_COUNT = 8;
export const VEG_CAPS: number[] = [420, 220, 140, 60, 520, 56, 110, 4];

const _e = new THREE.Euler();
const _q = new THREE.Quaternion();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();
const _m = new THREE.Matrix4();

/** Per-chunk instance data (matrices + colours) for every vegetation type. */
export class VegData {
  mat: Float32Array[] = [];
  col: Float32Array[] = [];
  count: number[] = [];

  constructor() {
    for (let i = 0; i < VEG_TYPE_COUNT; i++) {
      this.mat.push(new Float32Array(VEG_CAPS[i] * 16));
      this.col.push(new Float32Array(VEG_CAPS[i] * 3));
      this.count.push(0);
    }
  }

  clear(): void {
    for (let i = 0; i < VEG_TYPE_COUNT; i++) this.count[i] = 0;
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
}
