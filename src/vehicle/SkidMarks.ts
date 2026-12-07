import * as THREE from 'three';

const MAX_SEG = 6000;
const LIFE = 32;

/**
 * Tyre marks as a ring buffer of ground-following quads (one draw call).
 * Segments are created from real wheel contact points + slip intensity, fade over LIFE seconds and vanish.
 */
export class SkidMarks {
  readonly mesh: THREE.Mesh;
  private pos = new Float32Array(MAX_SEG * 4 * 3);
  private col = new Float32Array(MAX_SEG * 4 * 4);
  private birth = new Float32Array(MAX_SEG);
  private base = new Float32Array(MAX_SEG);
  private head = 0;
  private count = 0;
  private time = 0;
  private fadeTimer = 0;
  private prevX = new Float32Array(4);
  private prevZ = new Float32Array(4);
  private prevY = new Float32Array(4);
  private prevOk = [false, false, false, false];
  private geo: THREE.BufferGeometry;
  private mat: THREE.MeshBasicMaterial;

  constructor(scene: THREE.Scene) {
    const geo = new THREE.BufferGeometry();
    const pa = new THREE.BufferAttribute(this.pos, 3);
    pa.setUsage(THREE.DynamicDrawUsage);
    const ca = new THREE.BufferAttribute(this.col, 4);
    ca.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('position', pa);
    geo.setAttribute('color', ca);
    const idx = new Uint32Array(MAX_SEG * 6);
    for (let i = 0; i < MAX_SEG; i++) {
      const v = i * 4;
      idx.set([v, v + 1, v + 2, v + 1, v + 3, v + 2], i * 6);
    }
    geo.setIndex(new THREE.BufferAttribute(idx, 1));
    geo.setDrawRange(0, 0);
    this.geo = geo;
    this.mat = new THREE.MeshBasicMaterial({
      vertexColors: true, transparent: true, depthWrite: false, fog: true,
      polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -6,
    });
    this.mat.color.setRGB(1, 1, 1);
    this.mesh = new THREE.Mesh(geo, this.mat);
    this.mesh.frustumCulled = false;
    this.mesh.matrixAutoUpdate = false;
    this.mesh.renderOrder = 2;
    scene.add(this.mesh);
  }

  clear(): void {
    this.head = 0;
    this.count = 0;
    this.col.fill(0);
    this.prevOk.fill(false);
    this.geo.setDrawRange(0, 0);
    (this.geo.attributes.color as THREE.BufferAttribute).needsUpdate = true;
  }

  breakAll(): void {
    this.prevOk.fill(false);
  }

  /** Feed the current wheel contact points. skid[i] in 0..1 (0 = not skidding). */
  update(dt: number, wx: Float32Array, wz: Float32Array, wy: Float32Array, skid: Float32Array | number[], halfWidth: number): void {
    this.time += dt;
    let dirty = false;
    for (let i = 0; i < 4; i++) {
      const s = skid[i];
      if (s < 0.12) {
        this.prevOk[i] = false;
        continue;
      }
      const x = wx[i], z = wz[i], y = wy[i];
      if (!this.prevOk[i]) {
        this.prevX[i] = x; this.prevZ[i] = z; this.prevY[i] = y;
        this.prevOk[i] = true;
        continue;
      }
      const dx = x - this.prevX[i], dz = z - this.prevZ[i];
      const d = Math.hypot(dx, dz);
      if (d < 0.9) continue;
      if (d > 6) {
        this.prevX[i] = x; this.prevZ[i] = z; this.prevY[i] = y;
        continue;
      }
      const nx = -dz / d * halfWidth, nz = dx / d * halfWidth;
      const s0 = this.head;
      const o = s0 * 12;
      const y0 = this.prevY[i] + 0.06, y1 = y + 0.06;
      const px = this.prevX[i], pz = this.prevZ[i];
      const p = this.pos;
      p[o] = px - nx; p[o + 1] = y0; p[o + 2] = pz - nz;
      p[o + 3] = px + nx; p[o + 4] = y0; p[o + 5] = pz + nz;
      p[o + 6] = x - nx; p[o + 7] = y1; p[o + 8] = z - nz;
      p[o + 9] = x + nx; p[o + 10] = y1; p[o + 11] = z + nz;
      const a = Math.min(0.78, 0.2 + s * 0.6);
      this.base[s0] = a;
      this.birth[s0] = this.time;
      const co = s0 * 16;
      for (let v = 0; v < 4; v++) {
        this.col[co + v * 4] = 0.04;
        this.col[co + v * 4 + 1] = 0.04;
        this.col[co + v * 4 + 2] = 0.045;
        this.col[co + v * 4 + 3] = a;
      }
      this.head = (this.head + 1) % MAX_SEG;
      this.count = Math.min(MAX_SEG, this.count + 1);
      this.prevX[i] = x; this.prevZ[i] = z; this.prevY[i] = y;
      dirty = true;
    }
    this.fadeTimer += dt;
    if (this.fadeTimer > 0.25 || dirty) {
      if (this.fadeTimer > 0.25) {
        this.fadeTimer = 0;
        for (let s = 0; s < this.count; s++) {
          const age = this.time - this.birth[s];
          const f = age > LIFE ? 0 : 1 - (age / LIFE) * (age / LIFE);
          const a = this.base[s] * f;
          const co = s * 16;
          this.col[co + 3] = a;
          this.col[co + 7] = a;
          this.col[co + 11] = a;
          this.col[co + 15] = a;
        }
      }
      this.geo.setDrawRange(0, this.count * 6);
      (this.geo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
      (this.geo.attributes.color as THREE.BufferAttribute).needsUpdate = true;
    }
  }

  dispose(): void {
    this.geo.dispose();
    this.mat.dispose();
  }
}
