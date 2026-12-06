import * as THREE from 'three';
import { RoadGenerator, makeRoadPoint, ROAD_EDGE } from './RoadGenerator';
import { TerrainGenerator, NEAR_U } from './TerrainGenerator';
import { VegetationGenerator } from './VegetationGenerator';
import { Chunk } from './Chunk';
import { WorldConfig } from './types';

export const COLS_PER_SIDE = 14;
const ROAD_TEX_LEN = 12;

/** Streams road-aligned chunks around the player using a fixed pool of reusable buffers. */
export class ChunkManager {
  cfg: WorldConfig;
  private chunks = new Map<number, Chunk>();
  private pool: Chunk[] = [];
  private all: Chunk[] = [];
  private active: Chunk[] = [];
  private us = new Float32Array(COLS_PER_SIDE * 2);
  private terrainIndex!: THREE.BufferAttribute;
  private roadIndex!: THREE.BufferAttribute;
  private rp = makeRoadPoint();
  private col = { r: 0, g: 0, b: 0 };
  private playerIndex = Number.NaN;
  private dirty = true;

  constructor(
    private parent: THREE.Object3D,
    private road: RoadGenerator,
    private terrain: TerrainGenerator,
    private veg: VegetationGenerator,
    private terrainMat: THREE.Material,
    private roadMat: THREE.Material,
    private barrierMat: THREE.Material,
    cfg: WorldConfig,
  ) {
    this.cfg = cfg;
    this.setup();
  }

  get activeCount(): number {
    return this.chunks.size;
  }

  private setup(): void {
    const cfg = this.cfg;
    const N = COLS_PER_SIDE;
    const E = cfg.lateralExtent;
    for (let k = 0; k < N; k++) {
      const u = NEAR_U + (E - NEAR_U) * Math.pow(k / (N - 1), 1.6);
      this.us[N + k] = u;
      this.us[N - 1 - k] = -u;
    }
    const rows = cfg.rows;
    const cols = N * 2;
    const ti = new Uint16Array(rows * (cols - 1) * 6);
    let k = 0;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols - 1; c++) {
        const a = r * cols + c;
        const b = (r + 1) * cols + c;
        ti[k++] = a; ti[k++] = b; ti[k++] = a + 1;
        ti[k++] = b; ti[k++] = b + 1; ti[k++] = a + 1;
      }
    }
    this.terrainIndex = new THREE.BufferAttribute(ti, 1);
    const ri = new Uint16Array(rows * 6);
    k = 0;
    for (let r = 0; r < rows; r++) {
      const a = r * 2, b = (r + 1) * 2;
      ri[k++] = a; ri[k++] = b; ri[k++] = a + 1;
      ri[k++] = b; ri[k++] = b + 1; ri[k++] = a + 1;
    }
    this.roadIndex = new THREE.BufferAttribute(ri, 1);

    const poolSize = cfg.ahead + cfg.behind + 5;
    const dz = cfg.chunkLength / rows;
    for (let i = 0; i < poolSize; i++) {
      const ch = new Chunk(rows, cols, dz, this.us, this.terrainIndex, this.roadIndex, this.terrainMat, this.roadMat, this.barrierMat);
      this.parent.add(ch.terrain);
      this.parent.add(ch.road);
      this.parent.add(ch.barrier);
      this.all.push(ch);
      this.pool.push(ch);
    }
    this.veg.configure(cfg, poolSize);
    this.dirty = true;
  }

  reconfigure(cfg: WorldConfig): void {
    for (const ch of this.all) {
      this.parent.remove(ch.terrain);
      this.parent.remove(ch.road);
      this.parent.remove(ch.barrier);
      ch.dispose();
    }
    this.all = [];
    this.pool = [];
    this.active = [];
    this.chunks.clear();
    this.terrainIndex.array = new Uint16Array(0);
    this.cfg = cfg;
    this.setup();
  }

  private release(ch: Chunk): void {
    ch.active = false;
    ch.terrain.visible = false;
    ch.road.visible = false;
    ch.barrier.visible = false;
    this.pool.push(ch);
  }

  private build(index: number): void {
    const ch = this.pool.pop();
    if (!ch) return;
    const cfg = this.cfg;
    const L = cfg.chunkLength;
    const rows = cfg.rows;
    const dz = ch.dz;
    const cols = ch.cols;
    const us = this.us;
    const E = cfg.lateralExtent;
    const rp = this.rp;
    const col = this.col;
    const tp = ch.terrainPos;
    const tc = ch.terrainCol;
    const hs = ch.heights;
    for (let r = 0; r <= rows; r++) {
      const s = index * L + r * dz;
      this.road.eval(s, rp);
      const pi = r * 6;
      ch.rowPts[pi] = rp.x; ch.rowPts[pi + 1] = rp.y; ch.rowPts[pi + 2] = rp.z;
      ch.rowPts[pi + 3] = rp.tx; ch.rowPts[pi + 4] = rp.tz; ch.rowPts[pi + 5] = rp.ty;
      const nx = rp.tz, nz = -rp.tx;
      for (let c = 0; c < cols; c++) {
        const u = us[c];
        const d = Math.abs(u);
        const x = rp.x + nx * u;
        const z = rp.z + nz * u;
        const off = d <= NEAR_U ? 0 : this.terrain.offset(x, z, d, E);
        const y = rp.y + off;
        const vi = r * cols + c;
        tp[vi * 3] = x; tp[vi * 3 + 1] = y; tp[vi * 3 + 2] = z;
        hs[vi] = y;
        this.terrain.color(x, z, d, off, col);
        tc[vi * 3] = col.r; tc[vi * 3 + 1] = col.g; tc[vi * 3 + 2] = col.b;
      }
      // road ribbon (col 0 = right edge, col 1 = left edge)
      const inv = 1 / Math.sqrt(1 + rp.ty * rp.ty);
      const ny = inv;
      const nnx = -rp.ty * rp.tx * inv;
      const nnz = -rp.ty * rp.tz * inv;
      for (let c = 0; c < 2; c++) {
        const u = c === 0 ? -ROAD_EDGE : ROAD_EDGE;
        const vi = r * 2 + c;
        ch.roadPos[vi * 3] = rp.x + nx * u;
        ch.roadPos[vi * 3 + 1] = rp.y + 0.03;
        ch.roadPos[vi * 3 + 2] = rp.z + nz * u;
        ch.roadNor[vi * 3] = nnx; ch.roadNor[vi * 3 + 1] = ny; ch.roadNor[vi * 3 + 2] = nnz;
        ch.roadUv[vi * 2] = c;
        ch.roadUv[vi * 2 + 1] = (r * dz) / ROAD_TEX_LEN;
      }
      for (let side = 0; side < 2; side++) {
        const sign = side === 0 ? -1 : 1;
        const centerU = sign * (ROAD_EDGE + 0.38);
        const innerU = centerU - sign * 0.1;
        const outerU = centerU + sign * 0.1;
        const lowY = rp.y + 0.1;
        const highY = rp.y + 0.82;
        const offsets = [innerU, outerU, innerU, outerU];
        const heights = [lowY, lowY, highY, highY];
        for (let v = 0; v < 4; v++) {
          const vi = (r * 8 + side * 4 + v) * 3;
          ch.barrierPos[vi] = rp.x + nx * offsets[v];
          ch.barrierPos[vi + 1] = heights[v];
          ch.barrierPos[vi + 2] = rp.z + nz * offsets[v];
        }
      }
    }
    const tg = ch.terrain.geometry;
    tg.attributes.position.needsUpdate = true;
    tg.attributes.color.needsUpdate = true;
    tg.computeBoundingSphere();
    const rg = ch.road.geometry;
    rg.attributes.position.needsUpdate = true;
    rg.attributes.normal.needsUpdate = true;
    rg.computeBoundingSphere();
    const bg = ch.barrier.geometry;
    bg.attributes.position.needsUpdate = true;
    bg.computeVertexNormals();
    bg.computeBoundingSphere();
    ch.terrain.visible = true;
    ch.road.visible = true;
    ch.barrier.visible = true;
    ch.index = index;
    ch.active = true;
    this.chunks.set(index, ch);
    this.veg.populate(ch, index);
  }

  /** Stream chunks around playerS. maxBuild limits chunk builds per call to avoid frame spikes. */
  update(playerS: number, maxBuild = 1): void {
    const cfg = this.cfg;
    const L = cfg.chunkLength;
    const idx = Math.floor(playerS / L);
    this.road.ensure((idx + cfg.ahead + 3) * L);
    this.road.trim((idx - cfg.behind - 4) * L);
    let changed = false;
    for (const [k, c] of this.chunks) {
      if (k < idx - cfg.behind - 1 || k > idx + cfg.ahead + 1) {
        this.release(c);
        this.chunks.delete(k);
        changed = true;
      }
    }
    let built = 0;
    for (let k = 0; k <= cfg.ahead && built < maxBuild; k++) {
      if (!this.chunks.has(idx + k)) { this.build(idx + k); built++; }
    }
    for (let k = 1; k <= cfg.behind && built < maxBuild; k++) {
      if (!this.chunks.has(idx - k)) { this.build(idx - k); built++; }
    }
    if (built > 0 || changed || idx !== this.playerIndex || this.dirty) {
      this.playerIndex = idx;
      this.dirty = false;
      this.active.length = 0;
      for (const c of this.chunks.values()) this.active.push(c);
      this.veg.rebuild(this.active, idx);
    }
  }

  warmup(playerS: number): void {
    this.update(playerS, 1000);
  }

  dispose(): void {
    for (const ch of this.all) {
      this.parent.remove(ch.terrain);
      this.parent.remove(ch.road);
      this.parent.remove(ch.barrier);
      ch.dispose();
    }
    this.all = [];
    this.pool = [];
    this.chunks.clear();
  }
}
