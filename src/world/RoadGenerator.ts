import { vnoise1 } from '../utils/noise';
import { clamp, smoothstep } from '../utils/math';
import { hash32 } from '../utils/rng';

export const ROAD_HALF_WIDTH = 4.0;
export const ROAD_EDGE = 5.6;

export interface RoadPoint {
  s: number;
  x: number;
  y: number;
  z: number;
  /** Horizontal unit tangent. */
  tx: number;
  tz: number;
  /** dy per horizontal metre. */
  ty: number;
}

export function makeRoadPoint(): RoadPoint {
  return { s: 0, x: 0, y: 0, z: 0, tx: 0, tz: 1, ty: 0 };
}

const KMAX = 1 / 290;

/**
 * Infinite deterministic road. The centreline is built by integrating a smooth
 * curvature function (clothoid-like transitions), sampled every STEP metres and
 * evaluated with Catmull-Rom splines. Heading convention: tangent = (sin h, cos h),
 * positive lateral offset u is to the LEFT of travel.
 */
export class RoadGenerator {
  static readonly STEP = 4;
  static readonly START_S = -480;

  private xs: number[] = [];
  private ys: number[] = [];
  private zs: number[] = [];
  private hs: number[] = [];
  private base: number;
  private sA: number;
  private sB: number;
  private sC: number;
  private sD: number;
  private sE: number;
  private sF: number;
  private tmp = makeRoadPoint();

  constructor(public readonly seed = 1337) {
    this.sA = hash32(seed, 1);
    this.sB = hash32(seed, 2);
    this.sC = hash32(seed, 3);
    this.sD = hash32(seed, 4);
    this.sE = hash32(seed, 5);
    this.sF = hash32(seed, 6);
    this.base = Math.round(RoadGenerator.START_S / RoadGenerator.STEP);
    this.xs.push(0);
    this.zs.push(0);
    this.hs.push(0);
    this.ys.push(this.elevation(this.base * RoadGenerator.STEP));
    this.ensure(RoadGenerator.START_S + 1600);
  }

  get firstS(): number {
    return (this.base + 1) * RoadGenerator.STEP;
  }

  curvature(s: number): number {
    const n = vnoise1(s / 380, this.sA);
    const t = smoothstep(0.18, 0.68, Math.abs(n)) * (n < 0 ? -1 : 1);
    const amp = 0.4 + 0.6 * (vnoise1(s / 1300, this.sB) * 0.5 + 0.5);
    const wig = vnoise1(s / 110, this.sC) * 0.00045 * smoothstep(0.1, 0.5, Math.abs(n));
    return clamp(t * amp * KMAX + wig, -0.004, 0.004);
  }

  elevation(s: number): number {
    return 13 * vnoise1(s / 1000, this.sD) + 4 * vnoise1(s / 380, this.sE) + 0.8 * vnoise1(s / 90, this.sF);
  }

  ensure(sMax: number): void {
    const STEP = RoadGenerator.STEP;
    while ((this.base + this.xs.length - 1) * STEP < sMax + 3 * STEP) this.append();
  }

  private append(): void {
    const STEP = RoadGenerator.STEP;
    const k = this.xs.length - 1;
    const s = (this.base + k) * STEP;
    const h0 = this.hs[k];
    const h1 = h0 + this.curvature(s + STEP * 0.5) * STEP;
    const hm = (h0 + h1) * 0.5;
    this.xs.push(this.xs[k] + Math.sin(hm) * STEP);
    this.zs.push(this.zs[k] + Math.cos(hm) * STEP);
    this.hs.push(h1);
    this.ys.push(this.elevation(s + STEP));
  }

  /** Drop samples far behind the player so memory stays bounded. */
  trim(sKeep: number): void {
    const STEP = RoadGenerator.STEP;
    const k = Math.floor(sKeep / STEP) - this.base;
    if (k > 512) {
      this.xs.splice(0, k);
      this.ys.splice(0, k);
      this.zs.splice(0, k);
      this.hs.splice(0, k);
      this.base += k;
    }
  }

  eval(s: number, out: RoadPoint): void {
    const STEP = RoadGenerator.STEP;
    const f = s / STEP;
    const i = Math.floor(f);
    let t = f - i;
    let k = i - this.base;
    const n = this.xs.length;
    if (k < 1) {
      k = 1;
      t = 0;
    } else if (k > n - 3) {
      k = n - 3;
      t = 1;
    }
    const t2 = t * t;
    const t3 = t2 * t;
    const c0 = -0.5 * t3 + t2 - 0.5 * t;
    const c1 = 1.5 * t3 - 2.5 * t2 + 1;
    const c2 = -1.5 * t3 + 2 * t2 + 0.5 * t;
    const c3 = 0.5 * t3 - 0.5 * t2;
    const d0 = -1.5 * t2 + 2 * t - 0.5;
    const d1 = 4.5 * t2 - 5 * t;
    const d2 = -4.5 * t2 + 4 * t + 0.5;
    const d3 = 1.5 * t2 - t;
    const xs = this.xs, ys = this.ys, zs = this.zs;
    const a = k - 1, b = k, c = k + 1, d = k + 2;
    out.s = s;
    out.x = xs[a] * c0 + xs[b] * c1 + xs[c] * c2 + xs[d] * c3;
    out.y = ys[a] * c0 + ys[b] * c1 + ys[c] * c2 + ys[d] * c3;
    out.z = zs[a] * c0 + zs[b] * c1 + zs[c] * c2 + zs[d] * c3;
    const dx = xs[a] * d0 + xs[b] * d1 + xs[c] * d2 + xs[d] * d3;
    const dy = ys[a] * d0 + ys[b] * d1 + ys[c] * d2 + ys[d] * d3;
    const dz = zs[a] * d0 + zs[b] * d1 + zs[c] * d2 + zs[d] * d3;
    const len = Math.hypot(dx, dz) || 1;
    out.tx = dx / len;
    out.tz = dz / len;
    out.ty = dy / len;
  }

  /** Project a world point onto the road. Writes road coord s, lateral offset u and the centre point. */
  project(x: number, z: number, sHint: number, out: { s: number; u: number }, pt: RoadPoint): void {
    let s = sHint;
    for (let i = 0; i < 3; i++) {
      this.eval(s, pt);
      s += (x - pt.x) * pt.tx + (z - pt.z) * pt.tz;
    }
    this.eval(s, pt);
    out.s = s;
    out.u = (x - pt.x) * pt.tz - (z - pt.z) * pt.tx;
  }
}
