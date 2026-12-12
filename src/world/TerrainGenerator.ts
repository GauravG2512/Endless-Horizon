import * as THREE from 'three';
import { fbm2, perlin2, ridged2 } from '../utils/noise';
import { lerp, smoothstep } from '../utils/math';
import { hash32 } from '../utils/rng';
import type { ZoneInfo } from './Features';

const GRASS_A = new THREE.Color(0x4d7a33);
const GRASS_B = new THREE.Color(0x739d46);
const DRY = new THREE.Color(0x9c9a5a);
const FOREST = new THREE.Color(0x37582b);
const ROCK = new THREE.Color(0x7f7c74);
const ROCK_D = new THREE.Color(0x5d5b56);
const SNOW = new THREE.Color(0xe8ecef);
const PAVE = new THREE.Color(0x5d6066);
const INDUS = new THREE.Color(0x6a655c);
const SAND = new THREE.Color(0xb7a67a);
const FIELDS = [0x7ea540, 0xc9b25a, 0x6a4a30, 0x9ec44f].map((h) => new THREE.Color(h));

export const NEAR_U = 8.2;

export class TerrainGenerator {
  private sH: number;
  private sD: number;
  private sM: number;
  private sF: number;
  private sC: number;

  constructor(seed: number) {
    this.sH = hash32(seed, 11);
    this.sD = hash32(seed, 12);
    this.sM = hash32(seed, 13);
    this.sF = hash32(seed, 14);
    this.sC = hash32(seed, 15);
  }

  /** Height above the road elevation at the same road coordinate. d = |lateral offset|. */
  offset(x: number, z: number, d: number, E: number, zn?: ZoneInfo): number {
    if (d < 8.6) return 0;
    const ramp = smoothstep(8.6, 83, d);
    const amp = zn ? (1 - 0.88 * zn.urban) * (1 + 1.1 * zn.mountain) : 1;
    const hills = fbm2(x * 0.0032, z * 0.0032, 4, this.sH) * 22 + 5;
    const det = fbm2(x * 0.017, z * 0.017, 2, this.sD) * 1.8;
    let o = ramp * (hills + det) * amp;
    const mt = zn ? zn.mountain : 0;
    const m = smoothstep(E * (0.5 - 0.2 * mt), E, d);
    if (m > 0) o += m * (10 + 46 * ridged2(x * 0.0042, z * 0.0042, 3, this.sM)) * (1 + 0.8 * mt) * (zn ? 1 - 0.6 * zn.urban : 1);
    return o;
  }

  /** 0..1 forest density mask in world space. */
  forestMask(x: number, z: number): number {
    const v = fbm2(x * 0.0055 + 31, z * 0.0055 - 17, 3, this.sF) * 0.9 + 0.5;
    return v < 0 ? 0 : v > 1 ? 1 : v;
  }

  color(x: number, z: number, d: number, off: number, out: { r: number; g: number; b: number }, zn?: ZoneInfo, bank = 0): void {
    const n = fbm2(x * 0.012, z * 0.012, 2, this.sC) * 0.5 + 0.5;
    let r = lerp(GRASS_A.r, GRASS_B.r, n);
    let g = lerp(GRASS_A.g, GRASS_B.g, n);
    let b = lerp(GRASS_A.b, GRASS_B.b, n);
    const fm = smoothstep(0.42, 0.66, this.forestMask(x, z)) * 0.55;
    r = lerp(r, FOREST.r, fm);
    g = lerp(g, FOREST.g, fm);
    b = lerp(b, FOREST.b, fm);
    if (zn && zn.country > 0.05) {
      const ix = Math.floor((x * 0.92 + z * 0.39) / 70);
      const iz = Math.floor((z * 0.92 - x * 0.39) / 95);
      const f = FIELDS[hash32(ix * 73856093, iz * 19349663) & 3];
      const w = zn.country * smoothstep(17, 43, d) * 0.85;
      r = lerp(r, f.r, w); g = lerp(g, f.g, w); b = lerp(b, f.b, w);
    }
    const dry = (1 - smoothstep(8.6, 15, d)) * 0.65;
    r = lerp(r, DRY.r, dry);
    g = lerp(g, DRY.g, dry);
    b = lerp(b, DRY.b, dry);
    if (zn) {
      const ub = zn.urban * (1 - smoothstep(14, 93, d)) * 0.85;
      r = lerp(r, PAVE.r, ub); g = lerp(g, PAVE.g, ub); b = lerp(b, PAVE.b, ub);
      const ib = zn.industrial * (1 - smoothstep(17, 103, d)) * 0.8;
      r = lerp(r, INDUS.r, ib); g = lerp(g, INDUS.g, ib); b = lerp(b, INDUS.b, ib);
    }
    const mt = zn ? zn.mountain : 0;
    const hf = smoothstep(26 - 14 * mt, 52 - 14 * mt, off) * 0.85;
    if (hf > 0) {
      const rr = lerp(ROCK.r, ROCK_D.r, n);
      const rg = lerp(ROCK.g, ROCK_D.g, n);
      const rb = lerp(ROCK.b, ROCK_D.b, n);
      r = lerp(r, rr, hf);
      g = lerp(g, rg, hf);
      b = lerp(b, rb, hf);
      const sn = mt > 0.3 ? smoothstep(58, 80, off) * 0.9 : 0;
      if (sn > 0) { r = lerp(r, SNOW.r, sn); g = lerp(g, SNOW.g, sn); b = lerp(b, SNOW.b, sn); }
    }
    if (bank > 0.05) {
      const k = Math.min(0.75, bank * 0.9);
      r = lerp(r, SAND.r, k); g = lerp(g, SAND.g, k); b = lerp(b, SAND.b, k);
    }
    const j = 1 + perlin2(x * 0.35, z * 0.35, 7) * 0.05;
    out.r = r * j;
    out.g = g * j;
    out.b = b * j;
  }
}
