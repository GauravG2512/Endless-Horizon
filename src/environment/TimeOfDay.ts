import * as THREE from 'three';
import { clamp, smoothstep, TAU } from '../utils/math';

export interface SkyState {
  sinE: number;
  sunDir: THREE.Vector3;
  moonDir: THREE.Vector3;
  zenith: THREE.Color;
  horizon: THREE.Color;
  sunColor: THREE.Color;
  sunI: number;
  hemiI: number;
  moonI: number;
  night: number;
  day: number;
  glow: number;
}

interface Key { k: number; z: THREE.Color; h: THREE.Color; sc: THREE.Color; si: number; hi: number }
const K = (k: number, z: number, h: number, sc: number, si: number, hi: number): Key =>
  ({ k, z: new THREE.Color(z), h: new THREE.Color(h), sc: new THREE.Color(sc), si, hi });

// Keyed by sin(sun elevation): night -> blue hour -> sunrise/sunset -> golden hour -> day.
const KEYS: Key[] = [
  K(-0.35, 0x04060e, 0x0a0f1e, 0x6f88c8, 0, 0.62),
  K(-0.14, 0x0a1230, 0x1a2547, 0x7a8ccc, 0, 0.68),
  K(-0.05, 0x1b3460, 0x56688f, 0xd07a4a, 0, 0.8),
  K(0.0, 0x35608f, 0xf0975a, 0xff6f2e, 0.9, 0.95),
  K(0.07, 0x4a7db3, 0xf6b872, 0xffa24f, 2.0, 1.15),
  K(0.2, 0x4885c6, 0xb9d2e2, 0xffd9a8, 2.6, 1.25),
  K(0.5, 0x3d84d6, 0xaed1ea, 0xfff0dc, 3.0, 1.3),
  K(1.0, 0x3a80dc, 0xa8cfee, 0xfff6e8, 3.2, 1.35),
];

export class TimeOfDay {
  hours = 17.4;
  /** Game hours per real minute. 0 freezes time. */
  scale = 1;
  readonly state: SkyState = {
    sinE: 0, sunDir: new THREE.Vector3(), moonDir: new THREE.Vector3(),
    zenith: new THREE.Color(), horizon: new THREE.Color(), sunColor: new THREE.Color(),
    sunI: 0, hemiI: 0, moonI: 0, night: 0, day: 1, glow: 0,
  };

  constructor() {
    this.compute();
  }

  update(dt: number): void {
    if (this.scale > 0) this.hours = (this.hours + (dt * this.scale) / 60) % 24;
    this.compute();
  }

  setHours(h: number): void {
    this.hours = ((h % 24) + 24) % 24;
    this.compute();
  }

  clock(): string {
    const h = Math.floor(this.hours);
    const m = Math.floor((this.hours - h) * 60);
    return (h < 10 ? '0' : '') + h + ':' + (m < 10 ? '0' : '') + m;
  }

  private compute(): void {
    const s = this.state;
    const th = ((this.hours - 6) / 24) * TAU;
    s.sunDir.set(Math.cos(th), Math.sin(th), 0.28).normalize();
    s.moonDir.copy(s.sunDir).multiplyScalar(-1);
    const e = s.sunDir.y;
    s.sinE = e;
    let i = 0;
    while (i < KEYS.length - 2 && e >= KEYS[i + 1].k) i++;
    const a = KEYS[i], b = KEYS[i + 1];
    const t = clamp((e - a.k) / (b.k - a.k), 0, 1);
    s.zenith.copy(a.z).lerp(b.z, t);
    s.horizon.copy(a.h).lerp(b.h, t);
    s.sunColor.copy(a.sc).lerp(b.sc, t);
    s.sunI = a.si + (b.si - a.si) * t;
    s.hemiI = a.hi + (b.hi - a.hi) * t;
    s.moonI = 1.1 * smoothstep(0.02, -0.12, e);
    s.night = smoothstep(0.0, -0.14, e);
    s.day = smoothstep(-0.02, 0.15, e);
    s.glow = smoothstep(-0.12, 0.0, e);
  }
}
