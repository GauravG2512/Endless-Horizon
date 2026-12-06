import * as THREE from 'three';
import { VehicleController } from '../vehicle/VehicleController';
import { GroundSample, GroundSampler } from '../world/types';
import { clamp, damp, smoothstep, wrapAngle } from '../utils/math';

export type CamMode = 0 | 1 | 2;
export const CAM_NAMES = ['Chase', 'Close', 'Hood'];

interface Params { back: number; height: number; look: number; lookH: number; yawRate: number; steerOff: number }
const PARAMS: Params[] = [
  { back: 7.8, height: 2.9, look: 3.5, lookH: 1.1, yawRate: 5, steerOff: 0.7 },
  { back: 4.8, height: 1.75, look: 2.8, lookH: 1.0, yawRate: 6, steerOff: 0.4 },
];

const _tmp = new THREE.Camera(); // Camera.lookAt points -Z at the target (Object3D.lookAt would point +Z = backwards)
const _from = new THREE.Vector3();
const _fromQ = new THREE.Quaternion();
const _tp = new THREE.Vector3();
const _tq = new THREE.Quaternion();
const _look = new THREE.Vector3();

export class CameraController {
  mode: CamMode = 0;
  cinematic = true;
  private camYaw = 0;
  private camY = 0;
  private blend = 1;
  private init = false;
  private cameraReady = false;
  private time = 0;
  private gs: GroundSample = { y: 0, s: 0, u: 0, onRoad: true, tx: 0, tz: 1 };
  baseFov = 70;

  constructor(private camera: THREE.PerspectiveCamera, private ground: GroundSampler) {}

  cycle(): void {
    this.setMode(((this.mode + 1) % 3) as CamMode);
  }

  setMode(m: CamMode): void {
    if (m === this.mode) return;
    this.mode = m;
    this.blend = 0;
    _from.copy(this.camera.position);
    _fromQ.copy(this.camera.quaternion);
  }

  update(dt: number, car: VehicleController): void {
    const p = car.physics;
    this.time += dt;
    if (!this.init) {
      this.camYaw = p.yaw;
      this.camY = p.bodyY + 3;
      this.init = true;
    }
    if (this.mode === 2) {
      car.model.hoodCam.getWorldPosition(_tp);
      car.model.hoodTarget.getWorldPosition(_look);
      this.camYaw = p.yaw;
    } else {
      const pr = PARAMS[this.mode];
      const travelYaw = p.yaw + (p.vLong < -0.5 ? Math.PI : 0);
      this.camYaw += wrapAngle(travelYaw - this.camYaw) * (1 - Math.exp(-pr.yawRate * dt));
      let yaw = this.camYaw;
      if (this.cinematic) yaw += Math.sin(this.time * 0.15) * 0.12;
      const sin = Math.sin(yaw), cos = Math.cos(yaw);
      this.camY = damp(this.camY, p.bodyY + pr.height, 8, dt);
      const side = -car.steerValue * pr.steerOff;
      _tp.set(p.x - sin * pr.back + cos * side, this.camY, p.z - cos * pr.back - sin * side);
      this.ground.sample(_tp.x, _tp.z, p.s, this.gs);
      if (_tp.y < this.gs.y + 0.9) _tp.y = this.gs.y + 0.9;
      _look.set(p.x + sin * pr.look, p.bodyY + pr.lookH, p.z + cos * pr.look);
    }
    _tmp.position.copy(_tp);
    _tmp.lookAt(_look);
    _tq.copy(_tmp.quaternion);
    if (!this.cameraReady) {
      this.camera.position.copy(_tp);
      this.camera.quaternion.copy(_tq);
      this.cameraReady = true;
      this.blend = 1;
    }
    if (this.blend < 1) {
      this.blend = Math.min(1, this.blend + dt / 0.55);
      const k = smoothstep(0, 1, this.blend);
      this.camera.position.lerpVectors(_from, _tp, k);
      this.camera.quaternion.slerpQuaternions(_fromQ, _tq, k);
    } else {
      const follow = 1 - Math.exp(-10 * dt);
      this.camera.position.lerp(_tp, follow);
      this.camera.quaternion.slerp(_tq, follow);
    }
    const target = this.baseFov + clamp(p.speed * 3.6 * 0.045, 0, 8) + (this.mode === 2 ? 6 : 0);
    const fov = damp(this.camera.fov, target, 4, dt);
    if (Math.abs(fov - this.camera.fov) > 0.01) {
      this.camera.fov = fov;
      this.camera.updateProjectionMatrix();
    }
  }
}
