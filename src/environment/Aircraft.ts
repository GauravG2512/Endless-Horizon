import * as THREE from 'three';
import { colorize, mergeGeometries } from '../utils/geo';
import { TAU } from '../utils/math';

interface Plane {
  active: boolean;
  x: number; y: number; z: number;
  yaw: number;
  speed: number;
  bank: number;
  scale: number;
  timer: number;
  color: THREE.Color;
}

const _m = new THREE.Matrix4();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();

/** A few distant low-poly planes crossing the sky (one instanced mesh, one draw call). */
export class Aircraft {
  readonly mesh: THREE.InstancedMesh;
  private planes: Plane[] = [];
  private geo: THREE.BufferGeometry;
  private mat: THREE.MeshLambertMaterial;
  private max: number;

  constructor(scene: THREE.Scene, max: number) {
    this.max = Math.max(1, max);
    const body = 0xf2f2f0;
    this.geo = mergeGeometries([
      colorize(new THREE.CylinderGeometry(0.55, 0.45, 7.5, 8).rotateX(Math.PI / 2), body),
      colorize(new THREE.ConeGeometry(0.55, 1.6, 8).rotateX(Math.PI / 2).translate(0, 0, 4.5), 0xc8ccd2),
      colorize(new THREE.BoxGeometry(10, 0.12, 1.7).translate(0, -0.1, 0.4), 0xdfe2e6),
      colorize(new THREE.BoxGeometry(0.12, 1.7, 1.3).translate(0, 1.0, -3.2), 0xd04a3a),
      colorize(new THREE.BoxGeometry(3.6, 0.1, 0.9).translate(0, 0.1, -3.2), 0xdfe2e6),
      colorize(new THREE.CylinderGeometry(0.28, 0.28, 1.5, 6).rotateX(Math.PI / 2).translate(2.6, -0.55, 0.5), 0x9aa0a8),
      colorize(new THREE.CylinderGeometry(0.28, 0.28, 1.5, 6).rotateX(Math.PI / 2).translate(-2.6, -0.55, 0.5), 0x9aa0a8),
    ]);
    this.mat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
    this.mesh = new THREE.InstancedMesh(this.geo, this.mat, this.max);
    this.mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(this.max * 3), 3);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
    scene.add(this.mesh);
    for (let i = 0; i < this.max; i++) {
      this.planes.push({
        active: false, x: 0, y: 0, z: 0, yaw: 0, speed: 0, bank: 0, scale: 4, timer: 6 + Math.random() * 20,
        color: new THREE.Color(1, 1, 1),
      });
    }
  }

  private spawn(p: Plane, cam: THREE.Vector3, R: number): void {
    const a = Math.random() * TAU;
    const dist = R * (0.85 + Math.random() * 0.15);
    p.x = cam.x + Math.cos(a) * dist;
    p.z = cam.z + Math.sin(a) * dist;
    p.y = cam.y + 220 + Math.random() * 380;
    // aim near the camera (with offset) so the plane crosses the sky
    const tx = cam.x + (Math.random() - 0.5) * R * 0.9;
    const tz = cam.z + (Math.random() - 0.5) * R * 0.9;
    p.yaw = Math.atan2(tx - p.x, tz - p.z);
    p.speed = 45 + Math.random() * 85;
    p.scale = 3.5 + Math.random() * 2.5;
    p.bank = 0;
    const t = 0.85 + Math.random() * 0.15;
    p.color.setRGB(t, t, t * (0.95 + Math.random() * 0.05));
    p.active = true;
  }

  update(dt: number, cam: THREE.Vector3, renderDistance: number, enabled: boolean): void {
    const R = renderDistance * 0.9;
    let n = 0;
    for (let i = 0; i < this.planes.length; i++) {
      const p = this.planes[i];
      if (!p.active) {
        if (!enabled) continue;
        p.timer -= dt;
        if (p.timer <= 0) {
          this.spawn(p, cam, R);
          p.timer = 15 + Math.random() * 50;
        }
        if (!p.active) continue;
      }
      p.x += Math.sin(p.yaw) * p.speed * dt;
      p.z += Math.cos(p.yaw) * p.speed * dt;
      p.bank += (Math.sin(this.time(i)) * 0.05 - p.bank) * Math.min(1, dt);
      const dx = p.x - cam.x, dz = p.z - cam.z;
      const d = Math.hypot(dx, dz);
      const away = dx * Math.sin(p.yaw) + dz * Math.cos(p.yaw) > 0;
      if (d > R * 1.1 && away) {
        p.active = false;
        continue;
      }
      _e.set(0, p.yaw, p.bank, 'YXZ');
      _q.setFromEuler(_e);
      _p.set(p.x, p.y, p.z);
      _s.setScalar(p.scale);
      _m.compose(_p, _q, _s);
      this.mesh.setMatrixAt(n, _m);
      this.mesh.setColorAt(n, p.color);
      n++;
    }
    this.mesh.count = n;
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }

  private t = 0;
  private time(i: number): number {
    this.t += 0.0005;
    return this.t + i * 1.7;
  }

  setMax(max: number): void {
    for (let i = max; i < this.planes.length; i++) this.planes[i].active = false;
    for (let i = 0; i < this.planes.length; i++) if (i >= max) this.planes[i].timer = 1e9;
  }

  dispose(): void {
    this.geo.dispose();
    this.mat.dispose();
    this.mesh.dispose();
  }
}
