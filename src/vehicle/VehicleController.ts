import * as THREE from 'three';
import { VehiclePhysics, DriveInput } from './VehiclePhysics';
import { VehicleModel } from './VehicleModel';
import { VehicleKind, VEHICLES } from './VehicleConfig';
import { RoadGenerator, RoadPoint, makeRoadPoint } from '../world/RoadGenerator';
import { GroundSampler } from '../world/types';
import { approach, clamp, damp } from '../utils/math';

export interface RawInput {
  throttle: number;
  brake: number;
  steer: number;
  handbrake: boolean;
  nos: boolean;
}

export type BlinkerMode = 'off' | 'left' | 'right' | 'hazard';

/** Right-hand-traffic lane centre (u is positive to the LEFT of travel). */
export const LANE_U = 1.75;
/** outer lane centre */
export const LANE_OUT = 5.25;

/** Glues raw input -> smoothed controls -> physics -> visual model. Hosts an attract-mode autopilot. */
export class VehicleController {
  readonly physics: VehiclePhysics;
  model: VehicleModel;
  kind: VehicleKind = 'sedan';
  autopilot = true;
  blinker: BlinkerMode = 'off';
  private blinkPhase = 0;
  /** called whenever the model is replaced (vehicle selection) */
  onModelChange: (m: VehicleModel) => void = () => {};
  readonly skid = new Float32Array(4);
  private steerS = 0;
  private thrS = 0;
  private brkS = 0;
  private wheelAngle = 0;
  private drive: DriveInput = { throttle: 0, brake: 0, steer: 0, handbrake: false, nos: false };
  private pt: RoadPoint = makeRoadPoint();

  constructor(private road: RoadGenerator, ground: GroundSampler, private parent: THREE.Object3D) {
    this.physics = new VehiclePhysics(ground);
    this.model = new VehicleModel('sedan');
    parent.add(this.model.root);
    this.reset(0);
  }

  setVehicle(kind: VehicleKind): void {
    if (kind === this.kind && this.model.kind === kind) return;
    this.kind = kind;
    this.parent.remove(this.model.root);
    this.model.dispose();
    this.model = new VehicleModel(kind);
    this.parent.add(this.model.root);
    this.physics.setConfig(VEHICLES[kind]);
    this.onModelChange(this.model);
  }

  /** Put the car in the right-hand lane at road coordinate s, facing along the road. */
  reset(s: number): void {
    const sc = Math.max(s, this.road.firstS + 20);
    this.road.eval(sc, this.pt);
    const yaw = Math.atan2(this.pt.tx, this.pt.tz);
    const x = this.pt.x - this.pt.tz * LANE_U;
    const z = this.pt.z + this.pt.tx * LANE_U;
    this.physics.place(x, z, yaw, sc);
    this.steerS = this.thrS = this.brkS = 0;
    this.blinker = 'off';
    this.blinkPhase = 0;
  }

  toggleLeftBlinker(): void {
    this.blinker = this.blinker === 'left' ? 'off' : 'left';
    this.blinkPhase = 0;
  }

  toggleRightBlinker(): void {
    this.blinker = this.blinker === 'right' ? 'off' : 'right';
    this.blinkPhase = 0;
  }

  toggleHazard(): void {
    this.blinker = this.blinker === 'hazard' ? 'off' : 'hazard';
    this.blinkPhase = 0;
  }

  get blinkerLit(): boolean {
    if (this.blinker === 'off') return false;
    return (this.blinkPhase % 0.64) < 0.34;
  }

  get blinkLeftLit(): boolean {
    return (this.blinker === 'left' || this.blinker === 'hazard') && this.blinkerLit;
  }

  get blinkRightLit(): boolean {
    return (this.blinker === 'right' || this.blinker === 'hazard') && this.blinkerLit;
  }

  update(dt: number, raw: RawInput, wet: number, headlights: number): void {
    const p = this.physics;
    let tThr = raw.throttle, tBrk = raw.brake, tSteer = raw.steer, hand = raw.handbrake, nos = raw.nos;
    if (this.autopilot) {
      const target = 17;
      this.road.eval(p.s + 24, this.pt);
      const tx = this.pt.x - this.pt.tz * LANE_U;
      const tz = this.pt.z + this.pt.tx * LANE_U;
      const dx = tx - p.x, dz = tz - p.z;
      const fwd = dx * Math.sin(p.yaw) + dz * Math.cos(p.yaw);
      const lat = dx * Math.cos(p.yaw) - dz * Math.sin(p.yaw);
      tSteer = clamp(Math.atan2(lat, fwd) * 2.4, -1, 1);
      tThr = clamp((target - p.vLong) * 0.5, 0, 0.7);
      tBrk = p.vLong > target + 3 ? 0.4 : 0;
      hand = false;
      nos = false;
    }
    const sf = clamp(p.speed / 55, 0, 1);
    const shapedSteer = Math.sign(tSteer) * Math.pow(Math.abs(tSteer), 1.18);
    const isReversingDir = Math.sign(shapedSteer) !== Math.sign(this.steerS) && shapedSteer !== 0;
    const sLambda = (Math.abs(shapedSteer) > Math.abs(this.steerS) ? 10.5 : 14.5) * (1 - 0.32 * sf) * (isReversingDir ? 1.45 : 1);
    this.steerS = damp(this.steerS, shapedSteer, sLambda, dt);
    if (Math.abs(tSteer) === 0 && Math.abs(this.steerS) < 0.002) this.steerS = 0;

    this.thrS = approach(this.thrS, tThr, (tThr > this.thrS ? 4.2 : 7.5) * dt);
    this.brkS = approach(this.brkS, tBrk, (tBrk > this.brkS ? 24 : 14) * dt);
    this.drive.throttle = this.thrS;
    this.drive.brake = this.brkS;
    this.drive.steer = this.steerS;
    this.drive.handbrake = hand;
    this.drive.nos = nos;
    p.update(dt, this.drive, wet);
    this.skid[0] = this.skid[1] = p.skidFront;
    this.skid[2] = this.skid[3] = p.skidRear;
    if (this.blinker !== 'off') {
      this.blinkPhase += dt;
    } else {
      this.blinkPhase = 0;
    }
    this.model.setLights(p.braking ? 1 : 0, headlights);
    this.model.setBlinkers(this.blinkLeftLit ? 1 : 0, this.blinkRightLit ? 1 : 0);
    // steering wheel follows the driver's input (plus a little visual counter-steer when sliding)
    const slide = clamp(-p.vLat * 0.04, -0.3, 0.3);
    const target = -(this.steerS + slide) * 1.9;
    this.wheelAngle += (target - this.wheelAngle) * (1 - Math.exp(-22 * dt));
  }

  syncModel(time: number): void {
    const p = this.physics;
    const gear = p.gear < 0 ? 'R' : p.speed < 0.3 ? 'N' : String(p.gear);
    this.model.drawGauges(p.rpm, p.cfg.redline, p.speed * 3.6, gear, p.nos);
    this.model.sync(p.x, p.bodyY, p.z, p.yaw, p.pitch, p.roll, p.steerAngle, p.wheelTravel, p.spinFront, p.spinRear, this.wheelAngle);
    this.model.setExhaust(p.nosBoost, p.backfire, time);
  }

  get steerValue(): number {
    return this.steerS;
  }
  get throttleValue(): number {
    return this.thrS;
  }
}
