import * as THREE from 'three';
import { VegData } from './VegData';
import { clamp } from '../utils/math';

/**
 * A road-aligned slab of the world: terrain grid + road ribbon + vegetation data.
 * All chunks share topology, so geometry buffers are reused (no per-chunk allocation).
 */
export class Chunk {
  index = 0;
  active = false;
  grassDone = false;
  readonly terrain: THREE.Mesh;
  readonly road: THREE.Mesh;
  readonly barrier: THREE.Mesh;
  readonly terrainPos: Float32Array;
  readonly terrainCol: Float32Array;
  readonly roadPos: Float32Array;
  readonly roadNor: Float32Array;
  readonly roadUv: Float32Array;
  readonly barrierPos: Float32Array;
  readonly heights: Float32Array;
  /** Per row: x, y, z, tx, tz, ty */
  readonly rowPts: Float32Array;
  readonly veg = new VegData();

  constructor(
    public readonly rows: number,
    public readonly cols: number,
    public readonly dz: number,
    public readonly us: Float32Array,
    terrainIndex: THREE.BufferAttribute,
    roadIndex: THREE.BufferAttribute,
    terrainMat: THREE.Material,
    roadMat: THREE.Material,
    barrierMat: THREE.Material,
  ) {
    const vc = (rows + 1) * cols;
    this.terrainPos = new Float32Array(vc * 3);
    this.terrainCol = new Float32Array(vc * 3);
    this.heights = new Float32Array(vc);
    this.rowPts = new Float32Array((rows + 1) * 6);
    const tg = new THREE.BufferGeometry();
    const pa = new THREE.BufferAttribute(this.terrainPos, 3);
    pa.setUsage(THREE.DynamicDrawUsage);
    const ca = new THREE.BufferAttribute(this.terrainCol, 3);
    ca.setUsage(THREE.DynamicDrawUsage);
    tg.setAttribute('position', pa);
    tg.setAttribute('color', ca);
    tg.setIndex(terrainIndex);
    this.terrain = new THREE.Mesh(tg, terrainMat);

    const rc = (rows + 1) * 2;
    this.roadPos = new Float32Array(rc * 3);
    this.roadNor = new Float32Array(rc * 3);
    this.roadUv = new Float32Array(rc * 2);
    const rg = new THREE.BufferGeometry();
    const rpa = new THREE.BufferAttribute(this.roadPos, 3);
    rpa.setUsage(THREE.DynamicDrawUsage);
    const rna = new THREE.BufferAttribute(this.roadNor, 3);
    rna.setUsage(THREE.DynamicDrawUsage);
    rg.setAttribute('position', rpa);
    rg.setAttribute('normal', rna);
    rg.setAttribute('uv', new THREE.BufferAttribute(this.roadUv, 2));
    rg.setIndex(roadIndex);
    this.road = new THREE.Mesh(rg, roadMat);

    this.barrierPos = new Float32Array((rows + 1) * 8 * 3);
    const bg = new THREE.BufferGeometry();
    const bpa = new THREE.BufferAttribute(this.barrierPos, 3);
    bpa.setUsage(THREE.DynamicDrawUsage);
    bg.setAttribute('position', bpa);
    const barrierIndices: number[] = [];
    const quad = (a: number, b: number, c: number, d: number) => {
      barrierIndices.push(a, b, c, a, c, d);
    };
    for (let r = 0; r < rows; r++) {
      for (let side = 0; side < 2; side++) {
        const a = r * 8 + side * 4;
        const b = a + 8;
        quad(a + 1, b + 1, b + 3, a + 3);
        quad(a, b, b + 2, a + 2);
        quad(a + 2, b + 2, b + 3, a + 3);
        quad(a, a + 1, b + 1, b);
      }
    }
    bg.setIndex(barrierIndices);
    this.barrier = new THREE.Mesh(bg, barrierMat);

    for (const m of [this.terrain, this.road, this.barrier]) {
      m.matrixAutoUpdate = false;
      m.receiveShadow = true;
      m.visible = false;
    }
    this.barrier.castShadow = true;
  }

  /** Interpolated terrain height at local road coordinate (sl in [0,L], lateral u). */
  heightAt(sl: number, u: number): number {
    const rf = clamp(sl / this.dz, 0, this.rows - 1e-4);
    const r = rf | 0;
    const fr = rf - r;
    const us = this.us;
    const cols = this.cols;
    let lo = 0;
    let hi = cols - 1;
    while (hi - lo > 1) {
      const m = (lo + hi) >> 1;
      if (us[m] <= u) lo = m;
      else hi = m;
    }
    const fu = clamp((u - us[lo]) / (us[lo + 1] - us[lo]), 0, 1);
    const h = this.heights;
    const i0 = r * cols + lo;
    const i1 = i0 + cols;
    const a = h[i0] + (h[i0 + 1] - h[i0]) * fu;
    const b = h[i1] + (h[i1 + 1] - h[i1]) * fu;
    return a + (b - a) * fr;
  }

  /** World x/z and tangent for local road coordinate + lateral offset. */
  pointAt(sl: number, u: number, out: { x: number; z: number; tx: number; tz: number }): void {
    const rf = clamp(sl / this.dz, 0, this.rows - 1e-4);
    const r = rf | 0;
    const fr = rf - r;
    const p = this.rowPts;
    const i = r * 6;
    const j = i + 6;
    const x = p[i] + (p[j] - p[i]) * fr;
    const z = p[i + 2] + (p[j + 2] - p[i + 2]) * fr;
    const tx = p[i + 3] + (p[j + 3] - p[i + 3]) * fr;
    const tz = p[i + 4] + (p[j + 4] - p[i + 4]) * fr;
    out.x = x + tz * u;
    out.z = z - tx * u;
    out.tx = tx;
    out.tz = tz;
  }

  dispose(): void {
    this.terrain.geometry.dispose();
    this.road.geometry.dispose();
    this.barrier.geometry.dispose();
  }
}
