import { hash32, mulberry32 } from '../utils/rng';
import { lerp, smoothstep } from '../utils/math';
import { RoadGenerator } from './RoadGenerator';

/** Zone types in order of urbanisation. */
export const ZT = { FOREST: 0, MOUNTAIN: 1, COUNTRY: 2, VILLAGE: 3, SUBURB: 4, TOWN: 5, URBAN: 6, METRO: 7, INDUSTRIAL: 8 } as const;

export interface ZoneInfo {
  urban: number;
  mountain: number;
  forest: number;
  industrial: number;
  country: number;
  type: number;
}
export function makeZone(): ZoneInfo {
  return { urban: 0, mountain: 0, forest: 1, industrial: 0, country: 0, type: 0 };
}
export interface WaterInfo {
  mask: number;
  level: number;
}

const URBAN = [0, 0, 0.04, 0.25, 0.45, 0.62, 0.8, 1.0, 0.55];
const MOUNT = [0, 1, 0, 0, 0, 0, 0, 0, 0];
const FOREST = [1, 0.8, 0.12, 0.4, 0.35, 0.2, 0.05, 0, 0.1];
const INDUS = [0, 0, 0, 0, 0, 0, 0, 0, 1];
const COUNTRY = [0, 0, 1, 0.4, 0.1, 0, 0, 0, 0];
// Markov weights for the next region type
const NEXT: number[][] = [
  [3, 2, 3, 2, 0, 0, 0, 0, 0],
  [3, 2, 3, 1, 0, 0, 0, 0, 0],
  [2, 1, 2, 4, 2, 0, 0, 0, 0],
  [1, 0, 3, 1, 4, 1, 0, 0, 1],
  [0, 0, 1, 2, 2, 4, 1, 0, 2],
  [0, 0, 0, 1, 3, 2, 4, 0, 2],
  [0, 0, 0, 0, 1, 3, 2, 4, 2],
  [0, 0, 0, 0, 0, 1, 5, 2, 1],
  [0, 0, 1, 1, 2, 3, 3, 0, 0],
];
const LEN = [[900, 1600], [900, 1600], [800, 1500], [600, 1000], [800, 1300], [800, 1300], [900, 1500], [1200, 2200], [700, 1200]];
const BLEND = 260;

interface River { sR: number; w: number; amp: number; freq: number; phase: number; slope: number; level: number; sc0: number; half0: number }
interface Lake { sL: number; a: number; b: number; uc: number; side: number; level: number }

const RIVER_CELL = 2600;
const LAKE_CELL = 5200;

/**
 * Region-based world layout along the road: a seeded chain of zones (countryside -> village -> suburb ->
 * town -> city -> metropolis, plus forests, mountains and industrial) with smooth blends,
 * and deterministic rivers + lakes. Everything is a pure function of road coordinate s.
 */
export class Features {
  private segStart: number[] = [];
  private segType: number[] = [];
  private cur = 0;
  private rivers = new Map<number, River | null>();
  private lakes = new Map<number, Lake | null>();
  private tz: ZoneInfo = makeZone();

  constructor(private seed: number, private road: RoadGenerator) {
    // guaranteed showcase opening, then a random walk
    const opening: [number, number][] = [
      [-6000, ZT.COUNTRY], [500, ZT.VILLAGE], [1300, ZT.SUBURB], [2200, ZT.TOWN], [3200, ZT.URBAN],
      [4300, ZT.METRO], [5900, ZT.URBAN], [6900, ZT.INDUSTRIAL], [7800, ZT.SUBURB], [8600, ZT.COUNTRY],
    ];
    for (const o of opening) {
      this.segStart.push(o[0]);
      this.segType.push(o[1]);
    }
    this.lastStart = 8600;
  }
  private lastStart: number;

  private extend(s: number): void {
    while (this.lastStart < s + 6000) {
      const idx = this.segStart.length;
      const rng = mulberry32(hash32(this.seed + 31, idx));
      const prev = this.segType[idx - 1];
      const w = NEXT[prev];
      let sum = 0;
      for (const x of w) sum += x;
      let r = rng() * sum;
      let t = 0;
      for (; t < w.length - 1; t++) {
        r -= w[t];
        if (r <= 0) break;
      }
      const len = LEN[prev][0] + rng() * (LEN[prev][1] - LEN[prev][0]);
      this.lastStart += len;
      this.segStart.push(this.lastStart);
      this.segType.push(t);
    }
  }

  private params(type: number, out: ZoneInfo): void {
    out.urban = URBAN[type];
    out.mountain = MOUNT[type];
    out.forest = FOREST[type];
    out.industrial = INDUS[type];
    out.country = COUNTRY[type];
    out.type = type;
  }

  zoneAt(s: number, out: ZoneInfo): void {
    this.extend(s + 400);
    let i = this.cur;
    const st = this.segStart;
    while (i > 0 && s < st[i]) i--;
    while (i + 1 < st.length && s >= st[i + 1]) i++;
    this.cur = i;
    this.params(this.segType[i], out);
    const d = s - st[i];
    let other = -1;
    let w = 1;
    if (d < BLEND && i > 0) {
      other = this.segType[i - 1];
      w = smoothstep(-BLEND, BLEND, d);
    } else if (i + 1 < st.length && st[i + 1] - s < BLEND) {
      other = this.segType[i + 1];
      w = smoothstep(BLEND, -BLEND, st[i + 1] - s);
    }
    if (other >= 0) {
      const t = this.tz;
      this.params(other, t);
      out.urban = lerp(t.urban, out.urban, w);
      out.mountain = lerp(t.mountain, out.mountain, w);
      out.forest = lerp(t.forest, out.forest, w);
      out.industrial = lerp(t.industrial, out.industrial, w);
      out.country = lerp(t.country, out.country, w);
      if (w < 0.5) out.type = other;
    }
  }

  private river(c: number): River | null {
    let r = this.rivers.get(c);
    if (r !== undefined) return r;
    const rng = mulberry32(hash32(this.seed + 77, c));
    if (rng() > 0.6) {
      this.rivers.set(c, null);
      return null;
    }
    const sR = c * RIVER_CELL + 500 + rng() * 1600;
    const w = 38 + rng() * 46;
    const amp = 14 + rng() * 22;
    const phase = rng() * 6.28;
    r = {
      sR, w, amp, freq: 0.01 + rng() * 0.008, phase, slope: (rng() - 0.5) * 0.24,
      level: this.road.elevation(sR) - 4.4, sc0: sR + amp * Math.sin(phase), half0: w * 0.45,
    };
    this.rivers.set(c, r);
    return r;
  }

  private lake(c: number): Lake | null {
    let l = this.lakes.get(c);
    if (l !== undefined) return l;
    const rng = mulberry32(hash32(this.seed + 99, c));
    const sL = c * LAKE_CELL + 900 + rng() * 3000;
    const z = makeZone();
    this.zoneAt(sL, z);
    if (rng() > 0.5 || z.urban > 0.5) {
      this.lakes.set(c, null);
      return null;
    }
    l = { sL, a: 160 + rng() * 150, b: 38 + rng() * 32, uc: 78 + rng() * 40, side: rng() < 0.5 ? -1 : 1, level: this.road.elevation(sL) - 6 };
    this.lakes.set(c, l);
    return l;
  }

  /** Water carve mask (0..1) and surface level at road coordinate s, lateral offset u. */
  waterAt(s: number, u: number, out: WaterInfo): void {
    out.mask = 0;
    out.level = -1e9;
    const c0 = Math.floor(s / RIVER_CELL);
    for (let c = c0 - 1; c <= c0 + 1; c++) {
      const r = this.river(c);
      if (!r) continue;
      const sc = r.sR + r.amp * Math.sin(u * r.freq + r.phase) + u * r.slope;
      const half = r.w * 0.5 * (0.9 + 0.15 * Math.sin(u * 0.02));
      const dr = Math.abs(s - sc);
      if (dr > half + 18) continue;
      const au = Math.abs(u);
      const m = (1 - smoothstep(half, half + 14, dr)) * (1 - smoothstep(110, 170, au));
      if (m > out.mask) {
        out.mask = m;
        out.level = r.level;
      }
    }
    const l0 = Math.floor(s / LAKE_CELL);
    for (let c = l0 - 1; c <= l0 + 1; c++) {
      const l = this.lake(c);
      if (!l) continue;
      const ul = u * l.side;
      if (ul < 8) continue;
      const rr = Math.hypot((s - l.sL) / l.a, (ul - l.uc) / l.b);
      if (rr > 1.2) continue;
      const m = 1 - smoothstep(0.7, 1.15, rr);
      if (m > out.mask) {
        out.mask = m;
        out.level = l.level;
      }
    }
  }

  /** Calls cb(sStart, sEnd, waterLevel) for every river bridge overlapping [s0, s1]. */
  bridgesIn(s0: number, s1: number, cb: (a: number, b: number, level: number) => void): void {
    const c0 = Math.floor((s0 - 200) / RIVER_CELL);
    const c1 = Math.floor((s1 + 200) / RIVER_CELL);
    for (let c = c0; c <= c1; c++) {
      const r = this.river(c);
      if (!r) continue;
      const span = r.half0 + 13;
      if (r.sc0 + span > s0 && r.sc0 - span < s1) cb(r.sc0 - span, r.sc0 + span, r.level);
    }
  }
}
