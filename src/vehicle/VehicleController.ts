import { VehiclePhysics, DriveInput } from './VehiclePhysics';
import { VehicleModel } from './VehicleModel';
import { RoadGenerator, RoadPoint, makeRoadPoint } from '../world/RoadGenerator';
import { GroundSampler } from '../world/types';
import { approach, clamp } from '../utils/math';

export interface RawInput {
  throttle: number;
  brake: number;
  steer: number;
  handbrake: boolean;
}

/** Glues raw input -> smoothed controls -> physics -> visual model. Also hosts an attract-mode autopilot. */
export class VehicleController {
  readonly physics: VehiclePhysics;
  readonly model = new VehicleModel();
  autopilot = true;
  private steerS = 0;
  private thrS = 0;
  private brkS = 0;
  private drive: DriveInput = { throttle: 0, brake: 0, steer: 0, handbrake: false };
  private pt: RoadPoint = makeRoadPoint();

  constructor(private road: RoadGenerator, ground: GroundSampler) {
    this.physics = new VehiclePhysics(ground);
    this.reset(0);
  }

  /** Put the car on the road centreline at road coordinate s, facing along the road. */
  reset(s: number): void {
    const sc = Math.max(s, this.road.firstS + 20);
    this.road.eval(sc, this.pt);
    const yaw = Math.atan2(this.pt.tx, this.pt.tz);
    this.physics.place(this.pt.x, this.pt.z, yaw, sc);
    this.steerS = this.thrS = this.brkS = 0;
  }

  update(dt: number, raw: RawInput, wet: number, headlights: number): void {
    const p = this.physics;
    let tThr = raw.throttle, tBrk = raw.brake, tSteer = raw.steer, hand = raw.handbrake;
    if (this.autopilot) {
      const target = 17;
      this.road.eval(p.s + 24, this.pt);
      const dx = this.pt.x - p.x, dz = this.pt.z - p.z;
      const fwd = dx * Math.sin(p.yaw) + dz * Math.cos(p.yaw);
      const lat = dx * Math.cos(p.yaw) - dz * Math.sin(p.yaw);
      tSteer = clamp(Math.atan2(lat, fwd) * 2.4, -1, 1);
      tThr = clamp((target - p.vLong) * 0.5, 0, 0.7);
      tBrk = p.vLong > target + 3 ? 0.4 : 0;
      hand = false;
    }
    const sf = clamp(p.speed / 40, 0, 1);
    const sRate = (Math.abs(tSteer) > Math.abs(this.steerS) ? 4.5 : 7) * (1 - 0.45 * sf);
    this.steerS = approach(this.steerS, tSteer, sRate * dt * (Math.sign(tSteer) !== Math.sign(this.steerS) && tSteer !== 0 ? 1.6 : 1));
    this.thrS = approach(this.thrS, tThr, (tThr > this.thrS ? 3.5 : 6) * dt);
    this.brkS = approach(this.brkS, tBrk, 8 * dt);
    this.drive.throttle = this.thrS;
    this.drive.brake = this.brkS;
    this.drive.steer = this.steerS;
    this.drive.handbrake = hand;
    p.update(dt, this.drive, wet);
    this.model.setLights(p.braking ? 1 : 0, headlights);
  }

  syncModel(): void {
    const p = this.physics;
    this.model.sync(p.x, p.bodyY, p.z, p.yaw, p.pitch, p.roll, p.steerAngle, p.wheelTravel, p.spinFront, p.spinRear);
  }

  get steerValue(): number {
    return this.steerS;
  }
  get throttleValue(): number {
    return this.thrS;
  }
}
