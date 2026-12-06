import * as THREE from 'three';
import { fbm2, perlin2, ridged2 } from '../utils/noise';
import { lerp, smoothstep } from '../utils/math';
import { hash32 } from '../utils/rng';

const GRASS_A = new THREE.Color(0x4d7a33);
const GRASS_B = new THREE.Color(0x739d46);
const DRY = new THREE.Color(0x9c9a5a);
const FOREST = new THREE.Color(0x37582b);
const ROCK = new THREE.Color(0x7f7c74);
const ROCK_D = new THREE.Color(0x5d5b56);

export const NEAR_U = 5.2;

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
  offset(x: number, z: number, d: number, E: number): number {
    if (d < 5.6) return 0;
    const ramp = smoothstep(5.6, 80, d);
    const hills = fbm2(x * 0.0032, z * 0.0032, 4, this.sH) * 22 + 5;
    const det = fbm2(x * 0.017, z * 0.017, 2, this.sD) * 1.8;
    let o = ramp * (hills + det);
    const m = smoothstep(E * 0.5, E, d);
    if (m > 0) o += m * (10 + 46 * ridged2(x * 0.0042, z * 0.0042, 3, this.sM));
    return o;
  }

  /** 0..1 forest density mask in world space. */
  forestMask(x: number, z: number): number {
    const v = fbm2(x * 0.0055 + 31, z * 0.0055 - 17, 3, this.sF) * 0.9 + 0.5;
    return v < 0 ? 0 : v > 1 ? 1 : v;
  }

  color(x: number, z: number, d: number, off: number, out: { r: number; g: number; b: number }): void {
    const n = fbm2(x * 0.012, z * 0.012, 2, this.sC) * 0.5 + 0.5;
    let r = lerp(GRASS_A.r, GRASS_B.r, n);
    let g = lerp(GRASS_A.g, GRASS_B.g, n);
    let b = lerp(GRASS_A.b, GRASS_B.b, n);
    const fm = smoothstep(0.42, 0.66, this.forestMask(x, z)) * 0.55;
    r = lerp(r, FOREST.r, fm);
    g = lerp(g, FOREST.g, fm);
    b = lerp(b, FOREST.b, fm);
    const dry = (1 - smoothstep(5.6, 12, d)) * 0.65;
    r = lerp(r, DRY.r, dry);
    g = lerp(g, DRY.g, dry);
    b = lerp(b, DRY.b, dry);
    const hf = smoothstep(26, 52, off) * 0.85;
    if (hf > 0) {
      const rr = lerp(ROCK.r, ROCK_D.r, n);
      const rg = lerp(ROCK.g, ROCK_D.g, n);
      const rb = lerp(ROCK.b, ROCK_D.b, n);
      r = lerp(r, rr, hf);
      g = lerp(g, rg, hf);
      b = lerp(b, rb, hf);
    }
    const j = 1 + perlin2(x * 0.35, z * 0.35, 7) * 0.05;
    out.r = r * j;
    out.g = g * j;
    out.b = b * j;
  }
}
