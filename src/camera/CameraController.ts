import * as THREE from 'three';
import { VehicleController } from '../vehicle/VehicleController';
import { GroundSample, GroundSampler } from '../world/types';
import { clamp, damp, smoothstep, wrapAngle } from '../utils/math';

export type CamMode = 0 | 1;
export const CAM_NAMES = ['Chase', 'Close'];

interface Params { back: number; height: number; look: number; lookH: number; yawRate: number; steerOff: number }
const PARAMS: Params[] = [
  { back: 7.8, height: 2.9, look: 6, lookH: 1.1, yawRate: 3.2, steerOff: 1.4 },
  { back: 4.8, height: 1.75, look: 5, lookH: 1.0, yawRate: 4.5, steerOff: 0.8 },
];

const _tmp = new THREE.Camera(); // Camera.lookAt points -Z at the target
const _from = new THREE.Vector3();
const _fromQ = new THREE.Quaternion();
const _tp = new THREE.Vector3();
const _tq = new THREE.Quaternion();
const _look = new THREE.Vector3();

export class CameraController {
  mode: CamMode = 0;
  cinematic = true;
  baseFov = 70;
  private camYaw = 0;
  private camY = 0;
  private blend = 1;
  private init = false;
  private time = 0;
  private gs: GroundSample = { y: 0, s: 0, u: 0, onRoad: true, tx: 0, tz: 1 };

  constructor(private camera: THREE.PerspectiveCamera, private ground: GroundSampler) {}

  cycle(): void {
    this.setMode(((this.mode + 1) % 2) as CamMode);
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
    if (!isFinite(this.camY) || !isFinite(this.camYaw)) {
      this.camYaw = isFinite(p.yaw) ? p.yaw : 0;
      this.camY = (isFinite(p.bodyY) ? p.bodyY : 0) + 3;
    }
    if (!this.init) {
      this.camYaw = p.yaw;
      this.camY = p.bodyY + 3;
      this.init = true;
    }
    const nos = p.nosBoost;
    const pr = PARAMS[this.mode];
    const k = clamp(p.cfg.wheelbase / 2.7, 0.9, 1.2);
    this.camYaw += wrapAngle(p.yaw - this.camYaw) * (1 - Math.exp(-pr.yawRate * dt));
    let yaw = this.camYaw;
    if (this.cinematic) yaw += Math.sin(this.time * 0.15) * 1.1 + 0.55;
    const sin = Math.sin(yaw), cos = Math.cos(yaw);
    const back = pr.back * k + nos * 0.8;
    this.camY = damp(this.camY, p.bodyY + pr.height * (0.9 + 0.1 * k), 8, dt);
    const side = -car.steerValue * pr.steerOff;
    _tp.set(p.x - sin * back + cos * side, this.camY, p.z - cos * back - sin * side);
    this.ground.sample(_tp.x, _tp.z, p.s, this.gs);
    if (_tp.y < this.gs.y + 0.9) _tp.y = this.gs.y + 0.9;
    const ls = Math.sin(p.yaw), lc = Math.cos(p.yaw);
    _look.set(p.x + ls * pr.look + lc * car.steerValue * 0.8, p.bodyY + pr.lookH, p.z + lc * pr.look - ls * car.steerValue * 0.8);
    if (nos > 0.02) {
      _tp.x += Math.sin(this.time * 71) * 0.03 * nos;
      _tp.y += Math.sin(this.time * 83) * 0.03 * nos;
    }
    _tmp.position.copy(_tp);
    _tmp.lookAt(_look);
    _tq.copy(_tmp.quaternion);
    if (this.blend < 1) {
      this.blend = Math.min(1, this.blend + dt / 0.55);
      const blendK = smoothstep(0, 1, this.blend);
      this.camera.position.lerpVectors(_from, _tp, blendK);
      this.camera.quaternion.slerpQuaternions(_fromQ, _tq, blendK);
    } else {
      this.camera.position.copy(_tp);
      this.camera.quaternion.copy(_tq);
    }
    const target = this.baseFov + clamp(p.speed * 3.6 * 0.04, 0, 9) + nos * 7;
    const fov = damp(this.camera.fov, target, 4, dt);
    if (Math.abs(fov - this.camera.fov) > 0.01) {
      this.camera.fov = fov;
      this.camera.updateProjectionMatrix();
    }
  }
}
