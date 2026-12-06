function hash2(ix: number, iy: number, seed: number): number {
  let h = Math.imul(ix, 0x27d4eb2d) ^ Math.imul(iy, 0x165667b1) ^ Math.imul(seed, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  h ^= h >>> 16;
  return h >>> 0;
}

const GX = [1, 0.7071, 0, -0.7071, -1, -0.7071, 0, 0.7071];
const GY = [0, 0.7071, 1, 0.7071, 0, -0.7071, -1, -0.7071];

function fade(t: number): number {
  return t * t * t * (t * (t * 6 - 15) + 10);
}

/** 2D gradient noise, roughly in [-1, 1]. */
export function perlin2(x: number, y: number, seed = 0): number {
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = x - x0;
  const fy = y - y0;
  const i = x0 | 0;
  const j = y0 | 0;
  const h00 = hash2(i, j, seed) & 7;
  const h10 = hash2(i + 1, j, seed) & 7;
  const h01 = hash2(i, j + 1, seed) & 7;
  const h11 = hash2(i + 1, j + 1, seed) & 7;
  const n00 = GX[h00] * fx + GY[h00] * fy;
  const n10 = GX[h10] * (fx - 1) + GY[h10] * fy;
  const n01 = GX[h01] * fx + GY[h01] * (fy - 1);
  const n11 = GX[h11] * (fx - 1) + GY[h11] * (fy - 1);
  const u = fade(fx);
  const v = fade(fy);
  const a = n00 + (n10 - n00) * u;
  const b = n01 + (n11 - n01) * u;
  return (a + (b - a) * v) * 1.4;
}

/** Fractal noise with a rotated domain per octave (hides grid alignment). */
export function fbm2(x: number, y: number, octaves: number, seed = 0): number {
  let amp = 1;
  let sum = 0;
  let norm = 0;
  let fx = x;
  let fy = y;
  for (let o = 0; o < octaves; o++) {
    sum += amp * perlin2(fx, fy, seed + o * 131);
    norm += amp;
    amp *= 0.5;
    const nx = fx * 1.6 - fy * 1.2 + 17.3;
    const ny = fx * 1.2 + fy * 1.6 - 9.1;
    fx = nx;
    fy = ny;
  }
  return sum / norm;
}

/** Ridged noise in [0, 1] — sharp crests, good for mountains. */
export function ridged2(x: number, y: number, octaves: number, seed = 0): number {
  let amp = 1;
  let sum = 0;
  let norm = 0;
  let fx = x;
  let fy = y;
  for (let o = 0; o < octaves; o++) {
    let n = 1 - Math.abs(perlin2(fx, fy, seed + o * 57));
    n *= n;
    sum += amp * n;
    norm += amp;
    amp *= 0.5;
    const nx = fx * 1.6 - fy * 1.2 + 5.7;
    const ny = fx * 1.2 + fy * 1.6 + 3.3;
    fx = nx;
    fy = ny;
  }
  return sum / norm;
}

function rand1(i: number, seed: number): number {
  let h = Math.imul(i, 0x45d9f3b) ^ Math.imul(seed, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 16), 0x45d9f3b);
  h ^= h >>> 16;
  return ((h >>> 0) / 4294967296) * 2 - 1;
}

/** Smooth 1D value noise in [-1, 1]. */
export function vnoise1(x: number, seed = 0): number {
  const i = Math.floor(x);
  const f = x - i;
  const a = rand1(i, seed);
  const b = rand1(i + 1, seed);
  return a + (b - a) * fade(f);
}
