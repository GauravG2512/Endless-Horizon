import * as THREE from 'three';
import { Chunk } from './Chunk';
import { Features, ZoneInfo, makeZone } from './Features';
import { VT } from './VegData';
import { WorldConfig } from './types';
import { mulberry32, hash32 } from '../utils/rng';
import { clamp, lerp } from '../utils/math';

const P = { x: 0, z: 0, tx: 0, tz: 1 };
const C = (h: number) => new THREE.Color(h);
const HOUSE = [0xe8dcc8, 0xd9c7a8, 0xc9d4d9, 0xe0b8a0, 0xcfd9c0, 0xf0ece4, 0xd8b4a8].map(C);
const ROOFS = [0x8a3b2c, 0x4a4f58, 0x6b4a3a, 0x3d5a4a, 0x7a4a3a].map(C);
const APART = [0xc9b9a0, 0xb8b2a8, 0xa9a49c, 0xd8d0c0, 0x9a5a48, 0xc4a98a].map(C);
const GLASS = [0x6f8fa8, 0x7a9aa5, 0x5f7f95, 0x8aa4b0, 0x4a6a85, 0x9bb0bd].map(C);
const TOWER = [0x5f7d96, 0x4a6a85, 0x76909e, 0x8fa3b0, 0x3e5368, 0xb5c2cc, 0x6e8c8f].map(C);
const INDUS = [0x8d949b, 0x9aa39b, 0x7f8c97, 0xa8a49a, 0x6f7a82].map(C);
const VIVID = [0xd8412f, 0x2f7fd8, 0xe2a72b, 0x3aa86a, 0xc23a8a, 0x2fb5b5, 0xf27a2b].map(C);
const CARS = [0xd8d8dc, 0x30343c, 0xb02a2a, 0x2c4f8c, 0xd9c34a, 0x7a7f86, 0x2f6b4a].map(C);
const CONCRETE = C(0x9a9a98);
const ASPHALT = C(0x4c4f54);
const WHITE = C(0xe8e8e8);
const POLE = C(0x6b7076);
const WARM = C(0xffd9a0);

const SHIFT = 3.0;
function su(u: number): number {
  return Math.abs(u) > 1.5 ? u + Math.sign(u) * SHIFT : u;
}
function pt(ch: Chunk, sl: number, u: number): void {
  ch.pointAt(sl, su(u), P);
}

function pick<T>(a: T[], r: () => number): T {
  return a[Math.floor(r() * a.length) % a.length];
}

function wetAt(ch: Chunk, sl: number, u: number): number {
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

function roadY(ch: Chunk, sl: number): number {
  const rf = clamp(sl / ch.dz, 0, ch.rows - 1e-4);
  const r = rf | 0;
  const fr = rf - r;
  const p = ch.rowPts;
  return p[r * 6 + 1] + (p[r * 6 + 7] - p[r * 6 + 1]) * fr;
}

function roadPitch(ch: Chunk, sl: number): number {
  const rf = clamp(sl / ch.dz, 0, ch.rows - 1e-4);
  const r = rf | 0;
  const fr = rf - r;
  const p = ch.rowPts;
  const ty = p[r * 6 + 5] + (p[r * 6 + 11] - p[r * 6 + 5]) * fr;
  return -Math.atan(ty);
}

/** Box placed in road-local coordinates (sl along the chunk, lateral u, ground-relative base). */
function box(ch: Chunk, sl: number, u: number, ground: number, yUp: number, along: number, lat: number, h: number,
             col: THREE.Color, win = 0, tint = 1): void {
  pt(ch, sl, u);
  ch.veg.pushBox(P.x, ground + yUp, P.z, Math.atan2(P.tx, P.tz), lat, h, along, col.r * tint, col.g * tint, col.b * tint, win);
}
function cyl(ch: Chunk, sl: number, u: number, ground: number, diam: number, h: number, col: THREE.Color): void {
  pt(ch, sl, u);
  ch.veg.push(VT.CYL, P.x, ground - 0.5, P.z, 0, diam, h + 0.5, diam, col.r, col.g, col.b);
}
function roof(ch: Chunk, sl: number, u: number, base: number, along: number, lat: number, h: number, col: THREE.Color): void {
  pt(ch, sl, u);
  ch.veg.push(VT.ROOF, P.x, base, P.z, Math.atan2(P.tx, P.tz), lat, h, along, col.r, col.g, col.b);
}

/** Generates buildings, road furniture, bridges for one chunk using lot-based, zone-driven rules. */
export function populateBuildings(ch: Chunk, index: number, feat: Features, seed: number, cfg: WorldConfig): void {
  const v = ch.veg;
  const L = cfg.chunkLength;
  const LOT = 32;
  const lots = Math.round(L / LOT);
  const zn: ZoneInfo = makeZone();
  const E = cfg.lateralExtent;

  // ---- bridges
  feat.bridgesIn(index * L, index * L + L, (a, b, level) => {
    const s0 = index * L;
    for (let s = Math.max(a, s0); s < Math.min(b, s0 + L); s += 8) {
      const sl = s - s0 + 4;
      if (sl > L) break;
      const ry = roadY(ch, sl);
      box(ch, sl, 0, ry, -0.95, 8.2, 21.6, 0.95, CONCRETE, 0);
      if (Math.round((s + 4) / 8) % 3 === 0) {
        for (const su of [-4, 4]) box(ch, sl, su, level - 4, 0, 2.4, 1.8, ry - 0.95 - (level - 4), CONCRETE, 0, 0.9);
      }
    }
  });

  for (let k = 0; k < lots; k++) {
    const lotIdx = index * lots + k;
    const slc = k * LOT + LOT / 2;
    const sGlobal = index * L + slc;
    feat.zoneAt(sGlobal, zn);
    const ur = zn.urban;
    const rry = roadY(ch, slc);
    const onBridge = wetAt(ch, slc, 0) > -1.5;

    // ---- road furniture
    if (ur > 0.28 && !onBridge) {
      const pitch = roadPitch(ch, slc);
      for (const side of [-1, 1]) {
        if (ur < 0.5 && ((lotIdx & 1) === 0) !== (side > 0)) continue;
        const u = side * 7.6;
        const g = ch.heightAt(slc, u);
        box(ch, slc, u, g, -0.3, 0.2, 0.2, 8.6, POLE);
        box(ch, slc, u - side * 1.1, g, 8.1, 0.16, 2.4, 0.16, POLE);
        pt(ch, slc, u - side * 2.1);
        v.addLight(P.x, g + 8.0, P.z, WARM.r, WARM.g, WARM.b);
        pt(ch, slc, u - side * 3.6);
        v.addLightPool(P.x, rry + 0.07, P.z, Math.atan2(P.tx, P.tz), pitch, 13.5, 18.0);
      }
    }
    if (ur > 0.55 && hash32(seed + 12, lotIdx) % 9 === 0 && !onBridge) {
      for (let i = -3; i <= 3; i++) box(ch, slc + i * 1.15, 0, rry, 0.04, 0.55, 17, 0.03, WHITE);
      for (const side of [-1, 1]) {
        const u = side * 7.5;
        const g = ch.heightAt(slc + 3.5, u);
        box(ch, slc + 3.5, u, g, -0.3, 0.2, 0.2, 5.8, POLE);
        box(ch, slc + 3.5, u, g, 4.6, 0.45, 0.45, 1.2, C(0x1a1b1e));
        pt(ch, slc + 3.5, u - side * 0.35);
        const green = hash32(seed + 13, lotIdx + side) % 3 !== 0;
        v.addLight(P.x, g + 5.5, P.z, green ? 0.2 : 1, green ? 1 : 0.15, green ? 0.3 : 0.1);
      }
    }

    // ---- buildings per side and row
    for (const side of [-1, 1]) {
      const rng0 = mulberry32(hash32(seed + 5000, lotIdx * 7 + (side > 0 ? 1 : 2)));
      if (rng0() < 0.4 && ur > 0.1 && ur < 0.85 && ur > 0.18 && rng0() < 0.1) {
        gasStation(ch, slc, side, rng0, onBridge);
        continue;
      }
      for (let row = 0; row < 3; row++) {
        const rng = mulberry32(hash32(seed + 7000, lotIdx * 29 + (side > 0 ? 1 : 2) * 5 + row));
        const sl = slc + (rng() - 0.5) * 3;
        if (zn.industrial > 0.5) industrial(ch, sl, side, row, rng, E);
        else if (ur < 0.1) rural(ch, sl, side, row, rng);
        else if (ur < 0.4) housing(ch, sl, side, row, rng, ur);
        else if (ur < 0.7) town(ch, sl, side, row, rng, ur);
        else if (ur < 0.92) urbanBlock(ch, sl, side, row, rng, E);
        else metro(ch, sl, side, row, rng, E);
      }
      // billboards in open areas
      if (ur < 0.55 && rng0() < 0.03 && !onBridge) {
        const u = side * (17 + rng0() * 6);
        if (wetAt(ch, slc, u) < -1.5) {
          const g = ch.heightAt(slc, u);
          const col = pick(VIVID, rng0);
          box(ch, slc - 4, u, g, -0.4, 0.4, 0.4, 9, POLE);
          box(ch, slc + 4, u, g, -0.4, 0.4, 0.4, 9, POLE);
          box(ch, slc, u, g, 7.5, 13, 0.4, 5.5, col, 0, 1.2);
        }
      }
    }
  }
}

function clearAt(ch: Chunk, sl: number, u: number, along: number, depth: number): boolean {
  const hd = depth / 2;
  const ha = along / 2;
  return wetAt(ch, sl, u) < -1.5 && wetAt(ch, sl, u + hd) < -1.5 && wetAt(ch, sl, u - hd) < -1.5 &&
    wetAt(ch, sl + ha, u) < -1.5 && wetAt(ch, sl - ha, u) < -1.5;
}

function house(ch: Chunk, sl: number, u: number, side: number, rng: () => number, floors: number): void {
  const along = 9 + rng() * 4, depth = 8 + rng() * 3;
  const uc = u + side * depth / 2;
  if (!clearAt(ch, sl, uc, along, depth)) return;
  const g = ch.heightAt(sl, uc);
  const wall = pick(HOUSE, rng);
  const h = 3.1 * floors + 0.4;
  box(ch, sl, uc, g, -1.5, along, depth, h + 1.5, wall, 1 + rng() * 20);
  roof(ch, sl, uc, g + h, along + 0.6, depth + 0.7, 1.7 + rng() * 0.9, pick(ROOFS, rng));
  if (rng() < 0.6) box(ch, sl + along / 2 + 1.9, uc - side * 1.2, g, -1, 3.6, 4.6, 3.2, wall, 0, 0.92);
}

function rural(ch: Chunk, sl: number, side: number, row: number, rng: () => number): void {
  if (row > 0 || rng() > 0.06) return;
  const u = side * (28 + rng() * 25);
  const along = 12, depth = 9;
  const uc = u + side * depth / 2;
  if (!clearAt(ch, sl, uc, along, depth)) return;
  const g = ch.heightAt(sl, uc);
  box(ch, sl, uc, g, -1.5, along, depth, 7, C(0x8a3a2c), 0);
  roof(ch, sl, uc, g + 5.6, along + 0.6, depth + 0.7, 2.6, C(0x4a4f58));
}

function housing(ch: Chunk, sl: number, side: number, row: number, rng: () => number, ur: number): void {
  const p = row === 0 ? 0.35 + ur * 0.9 : row === 1 ? 0.25 : 0.08;
  if (rng() > p) return;
  const setback = row === 0 ? 13 + rng() * 7 : row === 1 ? 32 + rng() * 14 : 60 + rng() * 25;
  house(ch, sl, side * setback, side, rng, rng() < 0.3 ? 2 : 1);
}

function town(ch: Chunk, sl: number, side: number, row: number, rng: () => number, ur: number): void {
  const p = row === 0 ? 0.78 : row === 1 ? 0.5 : 0.18;
  if (rng() > p) return;
  if (row === 0 && rng() < 0.62) {
    const along = 14 + rng() * 12, depth = 11 + rng() * 5;
    const setback = 9.5 + rng() * 2;
    const uc = side * (setback + depth / 2);
    if (!clearAt(ch, sl, uc, along, depth)) return;
    const g = ch.heightAt(sl, uc);
    const floors = 2 + Math.floor(rng() * 3.2);
    const h = 3.4 * floors + 0.6;
    const wall = rng() < 0.5 ? pick(APART, rng) : pick(GLASS, rng);
    box(ch, sl, uc, g, -1.5, along, depth, h + 1.5, wall, 1 + rng() * 20);
    box(ch, sl, uc, g, h, along + 0.4, depth + 0.4, 0.5, C(0x6a6e74), 0);
    // shop awning toward the road
    box(ch, sl, uc - side * (depth / 2 + 0.5), g, 3.0, along - 1, 1.6, 0.3, pick(VIVID, rng), 0);
    if (rng() < 0.4) parking(ch, sl, side, rng, 20 + rng() * 6);
  } else if (row === 0 && rng() < 0.3) {
    parking(ch, sl, side, rng, 11);
  } else {
    housing(ch, sl, side, row === 0 ? 1 : row, rng, ur);
  }
}

function urbanBlock(ch: Chunk, sl: number, side: number, row: number, rng: () => number, E: number): void {
  const p = row === 0 ? 0.92 : row === 1 ? 0.8 : 0.5;
  if (rng() > p) return;
  const along = 18 + rng() * 11, depth = 14 + rng() * 9;
  const setback = row === 0 ? 9.5 + rng() * 2.5 : row === 1 ? 30 + rng() * 14 : 58 + rng() * 22;
  if (setback + depth > E - 20) return;
  const uc = side * (setback + depth / 2);
  if (!clearAt(ch, sl, uc, along, depth)) return;
  const g = ch.heightAt(sl, uc);
  const hMax = row === 0 ? 40 : row === 1 ? 70 : 100;
  const h = 12 + Math.pow(rng(), 1.5) * hMax;
  const wall = rng() < 0.45 ? pick(APART, rng) : pick(GLASS, rng);
  box(ch, sl, uc, g, -1.5, along, depth, h + 1.5, wall, 1 + rng() * 20);
  box(ch, sl, uc, g, h, along - 3, depth - 3, 2.2, C(0x6a6e74), 0);
  if (row === 0) box(ch, sl, uc - side * (depth / 2 + 0.5), g, 3.2, along - 2, 1.5, 0.3, pick(VIVID, rng), 0);
  if (row === 0 && rng() < 0.18) parking(ch, sl + 16 * (rng() < 0.5 ? 1 : -1), side, rng, 12);
}

function metro(ch: Chunk, sl: number, side: number, row: number, rng: () => number, E: number): void {
  const p = row === 0 ? 0.95 : row === 1 ? 0.9 : 0.7;
  if (rng() > p) return;
  const along = 20 + rng() * 11, depth = 20 + rng() * 12;
  const setback = row === 0 ? 12 + rng() * 6 : row === 1 ? 40 + rng() * 22 : 82 + rng() * 26;
  if (setback + depth > E - 12) return;
  const uc = side * (setback + depth / 2);
  if (!clearAt(ch, sl, uc, along, depth)) return;
  const g = ch.heightAt(sl, uc);
  const base = row === 0 ? 70 : row === 1 ? 110 : 120;
  const h = base + Math.pow(rng(), 1.4) * (row === 0 ? 150 : 190);
  const col = pick(TOWER, rng);
  const wseed = 1 + rng() * 20;
  box(ch, sl, uc, g, -1.5, along + 6, depth + 6, 11.5, pick(APART, rng), wseed);
  box(ch, sl, uc, g, 10, along, depth, h - 10, col, wseed + 3);
  box(ch, sl, uc, g, h, along * 0.62, depth * 0.62, 12, col, wseed + 7);
  if (rng() < 0.6) box(ch, sl, uc, g, h + 12, 0.7, 0.7, 14 + rng() * 22, C(0xb8bcc2), 0);
  if (row === 0 && rng() < 0.3) box(ch, sl, uc - side * (depth / 2 + 3), g, 0, along + 4, 0.5, 4, pick(VIVID, rng), 0);
}

function industrial(ch: Chunk, sl: number, side: number, row: number, rng: () => number, E: number): void {
  const p = row === 0 ? 0.8 : row === 1 ? 0.55 : 0.25;
  if (rng() > p) return;
  const along = 24 + rng() * 7, depth = 18 + rng() * 10;
  const setback = row === 0 ? 16 + rng() * 6 : row === 1 ? 48 + rng() * 14 : 85 + rng() * 20;
  if (setback + depth > E - 14) return;
  const uc = side * (setback + depth / 2);
  if (!clearAt(ch, sl, uc, along, depth)) return;
  const g = ch.heightAt(sl, uc);
  const h = 8 + rng() * 5;
  box(ch, sl, uc, g, 0, along + 6, depth + 8, 0.15, ASPHALT, 0);
  box(ch, sl, uc, g, -1.5, along, depth, h + 1.5, pick(INDUS, rng), 0);
  box(ch, sl, uc, g, h, along + 0.5, depth + 0.5, 0.5, C(0x6a7077), 0);
  box(ch, sl, uc - side * (depth / 2 + 0.1), g, 0, 6, 0.3, 4.5, C(0x2c3138), 0);
  if (rng() < 0.35) cyl(ch, sl - 6, uc + side * depth * 0.2, g, 3, 26 + rng() * 14, C(0xb04a3a));
  if (rng() < 0.3) cyl(ch, sl + 8, uc + side * depth * 0.3, g, 9, 9, C(0xc9cdd0));
}

function parking(ch: Chunk, sl: number, side: number, rng: () => number, setback: number): void {
  const along = 20, depth = 13;
  const uc = side * (setback + depth / 2);
  if (!clearAt(ch, sl, uc, along, depth)) return;
  const g = ch.heightAt(sl, uc);
  box(ch, sl, uc, g, 0, along, depth, 0.12, ASPHALT, 0);
  for (let i = 0; i < 4; i++) {
    if (rng() < 0.7) {
      const c = pick(CARS, rng);
      const su = uc + (rng() < 0.5 ? -3 : 3);
      box(ch, sl - 7.5 + i * 5, su, g, 0.12, 2, 4.2, 1.2, c, 0);
      box(ch, sl - 7.5 + i * 5, su, g, 1.3, 1.6, 2.2, 0.5, c, 0, 0.7);
    }
  }
}

function gasStation(ch: Chunk, sl: number, side: number, rng: () => number, onBridge: boolean): void {
  if (onBridge) return;
  const along = 26, depth = 22;
  const uc = side * (11 + depth / 2);
  if (!clearAt(ch, sl, uc, along, depth)) return;
  const g = ch.heightAt(sl, uc);
  box(ch, sl, uc, g, 0, along, depth, 0.14, ASPHALT, 0);
  const near = uc - side * 3;
  box(ch, sl, near, g, 5.2, 13, 10, 0.6, WHITE, 0);
  box(ch, sl, near, g, 5.8, 13.2, 10.2, 0.25, C(0xd8412f), 0);
  for (const a of [-5, 5]) for (const b of [-3.5, 3.5]) box(ch, sl + a, near + b, g, 0, 0.4, 0.4, 5.2, C(0xc9cdd0), 0);
  for (const a of [-2.5, 2.5]) box(ch, sl + a, near, g, 0.14, 0.7, 0.7, 1.4, C(0xd8412f), 0);
  const shop = uc + side * 6;
  box(ch, sl, shop, g, -0.5, 12, 6, 4.6, C(0xe6e2d8), 1 + rng() * 10);
  box(ch, sl, shop, g, 4.1, 12.4, 6.4, 0.5, C(0xd8412f), 0);
  box(ch, sl + 10, uc - side * 8, g, -0.4, 0.3, 0.3, 8, POLE);
  box(ch, sl + 10, uc - side * 8, g, 6.6, 0.4, 2.0, 1.6, C(0xd8412f), 0);
  pt(ch, sl + 10, uc - side * 8.6);
  ch.veg.addLight(P.x, g + 7.4, P.z, 1, 0.25, 0.2);
  pt(ch, sl, near);
  ch.veg.addLight(P.x, g + 4.9, P.z, 1, 0.97, 0.85);
  ch.veg.addLightPool(P.x, g + 0.18, P.z, Math.atan2(P.tx, P.tz), roadPitch(ch, sl), 14, 15);
}

export const _unused = lerp;
