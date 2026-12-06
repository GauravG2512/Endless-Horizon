import * as THREE from 'three';
import { TerrainGenerator } from './TerrainGenerator';
import { Chunk } from './Chunk';
import { WorldConfig } from './types';
import { VT, VEG_CAPS } from './VegData';
import * as G from './VegetationGeometry';
import { mulberry32, hash32 } from '../utils/rng';
import { vnoise1, perlin2 } from '../utils/noise';
import { clamp, smoothstep, TAU } from '../utils/math';
import { hasFence, FENCE_U } from './Fence';

const P = { x: 0, z: 0, tx: 0, tz: 1 };
const Q = { x: 0, z: 0, tx: 0, tz: 1 };

const M = { PINE_HI: 0, PINE_LO: 1, TREE_HI: 2, TREE_LO: 3, BUSH: 4, ROCK: 5, GRASS: 6, POST: 7, RAIL: 8, SIGN: 9 };

/** Generates vegetation per chunk and renders it through a handful of shared InstancedMeshes. */
export class VegetationGenerator {
  readonly group = new THREE.Group();
  readonly material = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
  private geos: THREE.BufferGeometry[];
  private meshes: THREE.InstancedMesh[] = [];
  private counts = new Int32Array(10);
  private cfg!: WorldConfig;
  private poolSize = 0;

  constructor(private terrain: TerrainGenerator, private seed: number) {
    this.geos = [
      G.buildPineHi(), G.buildPineLo(), G.buildTreeHi(), G.buildTreeLo(), G.buildBush(),
      G.buildRock(), G.buildGrass(), G.buildPost(), G.buildRail(), G.buildSign(),
    ];
  }

  configure(cfg: WorldConfig, poolSize: number): void {
    this.cfg = cfg;
    this.poolSize = poolSize;
    for (const m of this.meshes) {
      this.group.remove(m);
      m.dispose();
    }
    this.meshes = [];
    const hiN = 2 * cfg.hiLodChunks + 1;
    const typeOf = [VT.PINE, VT.PINE, VT.TREE, VT.TREE, VT.BUSH, VT.ROCK, VT.GRASS, VT.POST, VT.RAIL, VT.SIGN];
    for (let i = 0; i < 10; i++) {
      const mult = i === M.PINE_HI || i === M.TREE_HI ? hiN : poolSize;
      const cap = VEG_CAPS[typeOf[i]] * mult;
      const mesh = new THREE.InstancedMesh(this.geos[i], this.material, cap);
      mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3), 3);
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
      mesh.frustumCulled = false;
      mesh.matrixAutoUpdate = false;
      mesh.count = 0;
      mesh.castShadow = cfg.shadows && (i === M.PINE_HI || i === M.TREE_HI || i === M.POST);
      this.group.add(mesh);
      this.meshes.push(mesh);
    }
  }

  setWetness(w: number): void {
    this.material.color.setScalar(1 - 0.14 * w);
  }

  private tint(rng: () => number, out: number[]): void {
    const base = 0.85 + rng() * 0.3;
    out[0] = base * (0.94 + 0.12 * rng());
    out[1] = base;
    out[2] = base * (0.9 + 0.2 * rng());
  }

  populate(ch: Chunk, index: number): void {
    const cfg = this.cfg;
    const v = ch.veg;
    v.clear();
    ch.grassDone = false;
    const L = cfg.chunkLength;
    const s0 = index * L;
    const rng = mulberry32(hash32(this.seed, index * 31 + 7));
    const dens = cfg.vegDensity;
    const maxU = Math.min(cfg.lateralExtent - 12, 160);
    const c = [1, 1, 1];

    const nTree = Math.round(1100 * dens);
    for (let a = 0; a < nTree; a++) {
      const sl = rng() * L;
      const side = rng() < 0.5 ? -1 : 1;
      const u = side * (7.4 + Math.pow(rng(), 1.6) * (maxU - 7.4));
      ch.pointAt(sl, u, P);
      const forest = this.terrain.forestMask(P.x, P.z);
      const fp = smoothstep(0.4, 0.64, forest);
      const prob = (0.07 + 0.93 * fp) * (1 - (0.4 * Math.abs(u)) / maxU);
      if (rng() > prob) continue;
      const sp = perlin2(P.x * 0.006 + 5, P.z * 0.006 - 3, 91);
      const pineP = clamp(0.5 + sp * 0.9 + 0.25 * (Math.abs(u) / maxU), 0.05, 0.95);
      const isPine = rng() < pineP;
      const y = ch.heightAt(sl, u) - 0.12;
      const sc = (0.65 + Math.pow(rng(), 1.8) * 1.1) * (0.9 + 0.3 * fp);
      this.tint(rng, c);
      v.push(isPine ? VT.PINE : VT.TREE, P.x, y, P.z, rng() * TAU,
        sc * (0.9 + 0.2 * rng()), sc * (0.9 + 0.3 * rng()), sc * (0.9 + 0.2 * rng()), c[0], c[1], c[2]);
    }

    const nBush = Math.round(320 * dens);
    for (let a = 0; a < nBush; a++) {
      const sl = rng() * L;
      const side = rng() < 0.5 ? -1 : 1;
      const u = side * (6.6 + Math.pow(rng(), 1.4) * 50);
      ch.pointAt(sl, u, P);
      const forest = this.terrain.forestMask(P.x, P.z);
      if (rng() > 0.25 + 0.75 * smoothstep(0.35, 0.55, forest)) continue;
      const y = ch.heightAt(sl, u) - 0.05;
      const sc = 0.7 + rng() * 0.8;
      this.tint(rng, c);
      v.push(VT.BUSH, P.x, y, P.z, rng() * TAU, sc, sc * (0.8 + 0.4 * rng()), sc, c[0], c[1], c[2]);
    }

    const nRock = Math.round(110 * (0.3 + 0.7 * dens));
    for (let a = 0; a < nRock; a++) {
      const sl = rng() * L;
      const side = rng() < 0.5 ? -1 : 1;
      const u = side * (6.4 + Math.pow(rng(), 1.3) * 110);
      ch.pointAt(sl, u, P);
      const y = ch.heightAt(sl, u) - 0.1;
      const sc = 0.5 + Math.pow(rng(), 2.5) * 2.4;
      const k = 0.8 + rng() * 0.35;
      v.push(VT.ROCK, P.x, y, P.z, rng() * TAU, sc, sc * (0.6 + 0.5 * rng()), sc, k, k, k * 0.98,
        (rng() - 0.5) * 0.3, (rng() - 0.5) * 0.3);
    }

    // Roadside fences (continuous sections, driven by low-frequency noise on road coordinate)
    const nSeg = Math.floor(L / 4);
    for (let side = -1; side <= 1; side += 2) {
      const u = side * FENCE_U;
      for (let k = 0; k < nSeg; k++) {
        const sl = k * 4;
        if (!hasFence(this.seed, s0 + sl, side)) continue;
        ch.pointAt(sl, u, P);
        const y1 = ch.heightAt(sl, u);
        const yaw = Math.atan2(P.tx, P.tz);
        v.push(VT.POST, P.x, y1, P.z, yaw, 1, 1, 1, 0.95, 0.95, 0.95);
        ch.pointAt(sl + 2, u, Q);
        const y2 = ch.heightAt(sl + 4, u);
        const ym = ch.heightAt(sl + 2, u);
        const pitch = -Math.atan((y2 - y1) / 4);
        v.push(VT.RAIL, Q.x, ym + 0.9, Q.z, yaw, 1, 1, 1, 0.95, 0.95, 0.95, pitch, 0);
        v.push(VT.RAIL, Q.x, ym + 0.55, Q.z, yaw, 1, 1, 1, 0.9, 0.9, 0.9, pitch, 0);
      }
    }

    // Occasional road sign
    if (rng() < 0.35) {
      const side = rng() < 0.5 ? -1 : 1;
      const sl = 10 + rng() * (L - 20);
      const u = side * 7.6;
      ch.pointAt(sl, u, P);
      const yaw = Math.atan2(P.tx, P.tz) + (side > 0 ? -Math.PI / 2 : Math.PI / 2);
      v.push(VT.SIGN, P.x, ch.heightAt(sl, u), P.z, yaw, 1, 1, 1, 1, 1, 1);
    }
  }

  private populateGrass(ch: Chunk): void {
    ch.grassDone = true;
    const cfg = this.cfg;
    const v = ch.veg;
    const L = cfg.chunkLength;
    const rng = mulberry32(hash32(this.seed, ch.index * 13 + 5));
    const n = Math.round(760 * cfg.vegDensity);
    const c = [1, 1, 1];
    for (let a = 0; a < n; a++) {
      const sl = rng() * L;
      const side = rng() < 0.5 ? -1 : 1;
      const u = side * (6 + Math.pow(rng(), 1.5) * 55);
      ch.pointAt(sl, u, P);
      const forest = this.terrain.forestMask(P.x, P.z);
      if (rng() > 1 - 0.75 * smoothstep(0.45, 0.7, forest)) continue;
      const y = ch.heightAt(sl, u);
      const sc = 0.8 + rng() * 0.8;
      this.tint(rng, c);
      v.push(VT.GRASS, P.x, y, P.z, rng() * TAU, sc, sc * (0.8 + 0.5 * rng()), sc, c[0], c[1], c[2]);
    }
  }

  private copy(ch: Chunk, type: number, mi: number): void {
    const n = ch.veg.count[type];
    if (!n) return;
    const mesh = this.meshes[mi];
    const off = this.counts[mi];
    if (off + n > mesh.instanceMatrix.count) return;
    (mesh.instanceMatrix.array as Float32Array).set(ch.veg.mat[type].subarray(0, n * 16), off * 16);
    (mesh.instanceColor!.array as Float32Array).set(ch.veg.col[type].subarray(0, n * 3), off * 3);
    this.counts[mi] = off + n;
  }

  /** Re-pack all visible chunk instances into the shared buffers (called when the chunk set changes). */
  rebuild(chunks: Chunk[], playerIndex: number): void {
    const cfg = this.cfg;
    this.counts.fill(0);
    for (const ch of chunks) {
      const d = Math.abs(ch.index - playerIndex);
      if (d > cfg.vegChunks) continue;
      const hi = d <= cfg.hiLodChunks;
      if (d <= cfg.grassChunks && !ch.grassDone) this.populateGrass(ch);
      this.copy(ch, VT.PINE, hi ? M.PINE_HI : M.PINE_LO);
      this.copy(ch, VT.TREE, hi ? M.TREE_HI : M.TREE_LO);
      if (d <= Math.ceil(cfg.vegChunks * 0.75)) this.copy(ch, VT.BUSH, M.BUSH);
      this.copy(ch, VT.ROCK, M.ROCK);
      if (d <= cfg.grassChunks) this.copy(ch, VT.GRASS, M.GRASS);
      this.copy(ch, VT.POST, M.POST);
      this.copy(ch, VT.RAIL, M.RAIL);
      this.copy(ch, VT.SIGN, M.SIGN);
    }
    for (let i = 0; i < this.meshes.length; i++) {
      const m = this.meshes[i];
      m.count = this.counts[i];
      m.instanceMatrix.needsUpdate = true;
      m.instanceColor!.needsUpdate = true;
    }
  }

  dispose(): void {
    for (const m of this.meshes) m.dispose();
    for (const g of this.geos) g.dispose();
    this.material.dispose();
  }
}
