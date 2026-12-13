import * as THREE from 'three';
import { TerrainGenerator } from './TerrainGenerator';
import { Chunk } from './Chunk';
import { WorldConfig } from './types';
import { VT, VEG_CAPS, MAX_LIGHTS, MAX_LIGHT_POOLS } from './VegData';
import * as G from './VegetationGeometry';
import { buildUnitBox, buildUnitRoof, buildUnitCyl } from './BuildingGeometry';
import { Features, ZoneInfo, makeZone } from './Features';
import { populateBuildings } from './Buildings';
import { mulberry32, hash32 } from '../utils/rng';
import { vnoise1, perlin2 } from '../utils/noise';
import { clamp, lerp, smoothstep, TAU } from '../utils/math';
import { hasFence, FENCE_U } from './Fence';

const P = { x: 0, z: 0, tx: 0, tz: 1 };
const Q = { x: 0, z: 0, tx: 0, tz: 1 };

const M = { PINE_HI: 0, PINE_LO: 1, TREE_HI: 2, TREE_LO: 3, BUSH: 4, ROCK: 5, GRASS: 6, POST: 7, RAIL: 8, SIGN: 9, BOX: 10, ROOF: 11, CYL: 12 };
const TYPE_OF = [VT.PINE, VT.PINE, VT.TREE, VT.TREE, VT.BUSH, VT.ROCK, VT.GRASS, VT.POST, VT.RAIL, VT.SIGN, VT.BOX, VT.ROOF, VT.CYL];
const NM = 13;

const WIN_VERT_HEAD = 'attribute float aWin;\nvarying float vWin;\nvarying vec3 vLoc;\nvarying vec3 vNrm;\n';
const WIN_VERT_BODY = [
  'vWin = aWin;',
  'vec3 isc = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));',
  'vLoc = position * isc;',
  'vNrm = normal;',
].join('\n');
const WIN_FRAG_HEAD = [
  'uniform float uNight;', 'varying float vWin;', 'varying vec3 vLoc;', 'varying vec3 vNrm;',
  'float h21(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }',
].join('\n') + '\n';
const WIN_FRAG_BODY = [
  'if (vWin > 0.5 && abs(vNrm.y) < 0.5) {',
  '  float uc = abs(vNrm.x) > 0.5 ? vLoc.z : vLoc.x;',
  '  vec2 cell = vec2(floor(uc / 3.0), floor(vLoc.y / 3.4));',
  '  vec2 f = vec2(fract(uc / 3.0), fract(vLoc.y / 3.4));',
  '  float win = step(0.2, f.x) * step(f.x, 0.8) * step(0.25, f.y) * step(f.y, 0.8);',
  '  float lit = step(0.6, h21(cell + vec2(vWin * 13.7, vWin * 3.1)));',
  '  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.08, 0.11, 0.15), win * 0.82);',
  '  totalEmissiveRadiance += vec3(1.0, 0.82, 0.5) * lit * win * uNight * 0.9;',
  '}',
].join('\n');

function makeLightPoolTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0.0, 'rgba(255, 214, 150, 0.52)');
  grad.addColorStop(0.35, 'rgba(255, 210, 142, 0.30)');
  grad.addColorStop(0.7, 'rgba(255, 204, 132, 0.10)');
  grad.addColorStop(1.0, 'rgba(255, 200, 125, 0.0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Generates vegetation + buildings per chunk and renders them through a few shared InstancedMeshes. */
export class VegetationGenerator {
  readonly group = new THREE.Group();
  readonly material = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
  private boxMat: THREE.MeshLambertMaterial;
  private nightU = { value: 0 };
  private geos: THREE.BufferGeometry[];
  private meshes: THREE.InstancedMesh[] = [];
  private counts = new Int32Array(NM);
  private cfg!: WorldConfig;
  private lightPts: THREE.Points | null = null;
  private lightMat: THREE.PointsMaterial;
  private lightCount = 0;
  private poolGeo: THREE.BufferGeometry;
  private poolMat: THREE.MeshBasicMaterial;
  private poolMesh: THREE.InstancedMesh | null = null;
  private zn: ZoneInfo[] = [makeZone(), makeZone(), makeZone(), makeZone()];

  constructor(private terrain: TerrainGenerator, private seed: number, private feat: Features) {
    this.geos = [
      G.buildPineHi(), G.buildPineLo(), G.buildTreeHi(), G.buildTreeLo(), G.buildBush(),
      G.buildRock(), G.buildGrass(), G.buildPost(), G.buildRail(), G.buildSign(),
      buildUnitBox(), buildUnitRoof(), buildUnitCyl(),
    ];
    this.boxMat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
    this.boxMat.onBeforeCompile = (sh) => {
      sh.uniforms.uNight = this.nightU;
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\n' + WIN_VERT_HEAD)
        .replace('#include <begin_vertex>', '#include <begin_vertex>\n' + WIN_VERT_BODY);
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\n' + WIN_FRAG_HEAD)
        .replace('#include <color_fragment>', '#include <color_fragment>\n' + WIN_FRAG_BODY);
    };
    this.lightMat = new THREE.PointsMaterial({
      size: 2.2, sizeAttenuation: true, vertexColors: true, transparent: true, opacity: 0,
      depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
    });
    this.poolGeo = new THREE.PlaneGeometry(1, 1);
    this.poolGeo.rotateX(-Math.PI / 2);
    this.poolMat = new THREE.MeshBasicMaterial({
      map: makeLightPoolTexture(),
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      polygonOffsetUnits: -4,
      fog: true,
    });
  }

  configure(cfg: WorldConfig, poolSize: number): void {
    this.cfg = cfg;
    for (const m of this.meshes) {
      this.group.remove(m);
      m.dispose();
    }
    this.meshes = [];
    if (this.lightPts) {
      this.group.remove(this.lightPts);
      this.lightPts.geometry.dispose();
    }
    if (this.poolMesh) {
      this.group.remove(this.poolMesh);
      this.poolMesh.dispose();
      this.poolMesh = null;
    }
    const hiN = 2 * cfg.hiLodChunks + 1;
    const bN = Math.min(poolSize, cfg.buildingChunks + cfg.behind + 2);
    for (let i = 0; i < NM; i++) {
      const isB = i >= M.BOX;
      const mult = i === M.PINE_HI || i === M.TREE_HI ? hiN : isB ? bN : poolSize;
      const cap = VEG_CAPS[TYPE_OF[i]] * mult;
      const mesh = new THREE.InstancedMesh(this.geos[i], i === M.BOX ? this.boxMat : this.material, cap);
      mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3), 3);
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
      if (i === M.BOX) {
        const aw = new THREE.InstancedBufferAttribute(new Float32Array(cap), 1);
        aw.setUsage(THREE.DynamicDrawUsage);
        this.geos[i].setAttribute('aWin', aw);
      }
      mesh.frustumCulled = false;
      mesh.matrixAutoUpdate = false;
      mesh.count = 0;
      mesh.castShadow = cfg.shadows && (i === M.PINE_HI || i === M.TREE_HI || i === M.POST);
      this.group.add(mesh);
      this.meshes.push(mesh);
    }
    const lc = MAX_LIGHTS * bN;
    const lg = new THREE.BufferGeometry();
    const pa = new THREE.BufferAttribute(new Float32Array(lc * 3), 3);
    pa.setUsage(THREE.DynamicDrawUsage);
    const ca = new THREE.BufferAttribute(new Float32Array(lc * 3), 3);
    ca.setUsage(THREE.DynamicDrawUsage);
    lg.setAttribute('position', pa);
    lg.setAttribute('color', ca);
    lg.setDrawRange(0, 0);
    this.lightPts = new THREE.Points(lg, this.lightMat);
    this.lightPts.frustumCulled = false;
    this.group.add(this.lightPts);

    const poolCap = MAX_LIGHT_POOLS * bN;
    const pm = new THREE.InstancedMesh(this.poolGeo, this.poolMat, poolCap);
    pm.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    pm.frustumCulled = false;
    pm.matrixAutoUpdate = false;
    pm.renderOrder = 2;
    pm.count = 0;
    this.group.add(pm);
    this.poolMesh = pm;
  }

  setWetness(w: number): void {
    this.material.color.setScalar(1 - 0.14 * w);
    this.boxMat.color.setScalar(1 - 0.1 * w);
  }

  /** 0..1 night/lamp level: window lights, street lamp bulbs, and batched ground light pools. */
  setNight(n: number, lampLevel = n): void {
    this.nightU.value = n;
    this.lightMat.opacity = lampLevel * 0.82;
    if (this.lightPts) this.lightPts.visible = lampLevel > 0.02;
    this.poolMat.opacity = lampLevel * 0.72;
    if (this.poolMesh) this.poolMesh.visible = lampLevel > 0.02;
  }

  private tint(rng: () => number, out: number[]): void {
    const base = 0.85 + rng() * 0.3;
    out[0] = base * (0.94 + 0.12 * rng());
    out[1] = base;
    out[2] = base * (0.9 + 0.2 * rng());
  }

  private wet(ch: Chunk, sl: number, u: number): number {
    const wd = ch.veg.wd;
    const rf = clamp(sl / ch.dz, 0, ch.rows - 1e-4);
    const r = rf | 0;
    const fr = rf - r;
    const us = ch.us;
    let lo = 0, hi = ch.cols - 1;
    while (hi - lo > 1) {
      const m = (lo + hi) >> 1;
      if (us[m] <= u) lo = m;
      else hi = m;
    }
    const fu = clamp((u - us[lo]) / (us[lo + 1] - us[lo]), 0, 1);
    const i0 = r * ch.cols + lo, i1 = i0 + ch.cols;
    const a = wd[i0] + (wd[i0 + 1] - wd[i0]) * fu;
    const b = wd[i1] + (wd[i1 + 1] - wd[i1]) * fu;
    return a + (b - a) * fr;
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
    const zn = this.zn;
    for (let i = 0; i < 4; i++) this.feat.zoneAt(s0 + i * (L / 3), zn[i]);
    const zf = (sl: number, key: 'urban' | 'forest' | 'mountain'): number => {
      const t = clamp(sl / (L / 3), 0, 2.999);
      const i = Math.floor(t);
      return lerp(zn[i][key], zn[i + 1][key], t - i);
    };

    const nTree = Math.round(1100 * dens);
    for (let a = 0; a < nTree; a++) {
      const sl = rng() * L;
      const side = rng() < 0.5 ? -1 : 1;
      const u = side * (10.4 + Math.pow(rng(), 1.6) * (maxU - 10.4));
      const urb = zf(sl, 'urban');
      const tf = (0.3 + 1.0 * zf(sl, 'forest')) * (1 - 0.93 * urb);
      if (tf < 0.03) continue;
      ch.pointAt(sl, u, P);
      const forest = this.terrain.forestMask(P.x, P.z);
      const fp = smoothstep(0.4, 0.64, forest);
      const prob = (0.07 + 0.93 * fp) * (1 - (0.4 * Math.abs(u)) / maxU) * Math.min(1.3, tf);
      if (rng() > prob) continue;
      if (this.wet(ch, sl, u) > -0.8) continue;
      const sp = perlin2(P.x * 0.006 + 5, P.z * 0.006 - 3, 91);
      const pineP = clamp(0.5 + sp * 0.9 + 0.25 * (Math.abs(u) / maxU) + 0.4 * zf(sl, 'mountain'), 0.05, 0.97);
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
      const u = side * (9.6 + Math.pow(rng(), 1.4) * 50);
      const urb = zf(sl, 'urban');
      if (rng() < urb * 0.85) continue;
      ch.pointAt(sl, u, P);
      const forest = this.terrain.forestMask(P.x, P.z);
      if (rng() > 0.25 + 0.75 * smoothstep(0.35, 0.55, forest)) continue;
      if (this.wet(ch, sl, u) > -0.8) continue;
      const y = ch.heightAt(sl, u) - 0.05;
      const sc = 0.7 + rng() * 0.8;
      this.tint(rng, c);
      v.push(VT.BUSH, P.x, y, P.z, rng() * TAU, sc, sc * (0.8 + 0.4 * rng()), sc, c[0], c[1], c[2]);
    }

    const mtn = zf(L / 2, 'mountain');
    const nRock = Math.round(110 * (0.3 + 0.7 * dens) * (1 + 3 * mtn));
    for (let a = 0; a < nRock; a++) {
      const sl = rng() * L;
      const side = rng() < 0.5 ? -1 : 1;
      const u = side * (9.4 + Math.pow(rng(), 1.3) * 110);
      if (rng() < zf(sl, 'urban') * 0.9) continue;
      ch.pointAt(sl, u, P);
      if (this.wet(ch, sl, u) > -0.8) continue;
      const y = ch.heightAt(sl, u) - 0.1;
      const sc = 0.5 + Math.pow(rng(), 2.5) * (2.4 + 2 * mtn);
      const k = 0.8 + rng() * 0.35;
      v.push(VT.ROCK, P.x, y, P.z, rng() * TAU, sc, sc * (0.6 + 0.5 * rng()), sc, k, k, k * 0.98,
        (rng() - 0.5) * 0.3, (rng() - 0.5) * 0.3);
    }

    // legacy decorative rails (disabled: a continuous barrier mesh replaces them)
    const nSeg = Math.floor(L / 4);
    for (let side = -1; side <= 1; side += 2) {
      const u = side * FENCE_U;
      for (let k = 0; k < nSeg; k++) {
        const sl = k * 4;
        if (!hasFence(this.seed, s0 + sl, side)) continue;
        ch.pointAt(sl, u, P);
        v.push(VT.POST, P.x, ch.heightAt(sl, u), P.z, Math.atan2(P.tx, P.tz), 1, 1, 1, 0.95, 0.95, 0.95);
      }
    }
    void Q;

    // Occasional road sign (rural areas)
    if (rng() < 0.35 && zf(L / 2, 'urban') < 0.6) {
      const side = rng() < 0.5 ? -1 : 1;
      const sl = 10 + rng() * (L - 20);
      const u = side * 10.6;
      ch.pointAt(sl, u, P);
      const yaw = Math.atan2(P.tx, P.tz) + (side > 0 ? -Math.PI / 2 : Math.PI / 2);
      v.push(VT.SIGN, P.x, ch.heightAt(sl, u), P.z, yaw, 1, 1, 1, 1, 1, 1);
    }

    populateBuildings(ch, index, this.feat, this.seed, cfg);
  }

  private populateGrass(ch: Chunk): void {
    ch.grassDone = true;
    const cfg = this.cfg;
    const v = ch.veg;
    const L = cfg.chunkLength;
    const rng = mulberry32(hash32(this.seed, ch.index * 13 + 5));
    const n = Math.round(760 * cfg.vegDensity);
    const c = [1, 1, 1];
    const z = this.zn[0];
    this.feat.zoneAt(ch.index * L + L / 2, z);
    const keep = 1 - z.urban;
    for (let a = 0; a < n; a++) {
      const sl = rng() * L;
      const side = rng() < 0.5 ? -1 : 1;
      const u = side * (9 + Math.pow(rng(), 1.5) * 55);
      if (rng() > keep) continue;
      ch.pointAt(sl, u, P);
      const forest = this.terrain.forestMask(P.x, P.z);
      if (rng() > 1 - 0.75 * smoothstep(0.45, 0.7, forest)) continue;
      if (this.wet(ch, sl, u) > -0.8) continue;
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
    if (mi === M.BOX) {
      const aw = this.geos[M.BOX].getAttribute('aWin') as THREE.InstancedBufferAttribute;
      (aw.array as Float32Array).set(ch.veg.win.subarray(0, n), off);
    }
    this.counts[mi] = off + n;
  }

  /** Re-pack all visible chunk instances into the shared buffers (called when the chunk set changes). */
  rebuild(chunks: Chunk[], playerIndex: number): void {
    const cfg = this.cfg;
    this.counts.fill(0);
    this.lightCount = 0;
    let poolCount = 0;
    const lp = this.lightPts!;
    const lpos = lp.geometry.attributes.position.array as Float32Array;
    const lcol = lp.geometry.attributes.color.array as Float32Array;
    const pm = this.poolMesh!;
    const pmat = pm.instanceMatrix.array as Float32Array;
    for (const ch of chunks) {
      const d = Math.abs(ch.index - playerIndex);
      if (d <= cfg.buildingChunks) {
        this.copy(ch, VT.BOX, M.BOX);
        this.copy(ch, VT.ROOF, M.ROOF);
        this.copy(ch, VT.CYL, M.CYL);
        const lv = ch.veg;
        for (let i = 0; i < lv.lightCount; i++) {
          if (this.lightCount * 3 + 3 > lpos.length) break;
          const o = this.lightCount * 3;
          lpos[o] = lv.lights[i * 6]; lpos[o + 1] = lv.lights[i * 6 + 1]; lpos[o + 2] = lv.lights[i * 6 + 2];
          lcol[o] = lv.lights[i * 6 + 3]; lcol[o + 1] = lv.lights[i * 6 + 4]; lcol[o + 2] = lv.lights[i * 6 + 5];
          this.lightCount++;
        }
        if (lv.poolCount > 0 && poolCount + lv.poolCount <= pm.instanceMatrix.count) {
          pmat.set(lv.poolMat.subarray(0, lv.poolCount * 16), poolCount * 16);
          poolCount += lv.poolCount;
        }
      }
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
    (this.geos[M.BOX].getAttribute('aWin') as THREE.InstancedBufferAttribute).needsUpdate = true;
    lp.geometry.setDrawRange(0, this.lightCount);
    lp.geometry.attributes.position.needsUpdate = true;
    lp.geometry.attributes.color.needsUpdate = true;
    pm.count = poolCount;
    pm.instanceMatrix.needsUpdate = true;
  }

  dispose(): void {
    for (const m of this.meshes) m.dispose();
    for (const g of this.geos) g.dispose();
    this.material.dispose();
    this.boxMat.dispose();
    this.lightMat.dispose();
    if (this.lightPts) this.lightPts.geometry.dispose();
    if (this.poolMesh) this.poolMesh.dispose();
    this.poolGeo.dispose();
    this.poolMat.map?.dispose();
    this.poolMat.dispose();
  }
}
