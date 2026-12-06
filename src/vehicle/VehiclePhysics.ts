import { GroundSample, GroundSampler } from '../world/types';
import { FENCE_U } from '../world/Fence';
import { clamp, damp, smoothstep, TAU } from '../utils/math';

export const WHEELBASE = 2.7;
export const TRACK = 1.76;
export const WHEEL_R = 0.33;
const MASS = 1250;
const G = 9.81;
const FINAL = 3.7;
const IDLE = 900;
const TORQUE_PEAK = 260;
const GEARS = [0, 3.6, 2.2, 1.55, 1.15, 0.9, 0.74];
const REVERSE = 3.4;
const DRAG = 0.42;
const V_MAX = 52;

export interface DriveInput {
  throttle: number;
  brake: number;
  /** -1..1, positive = left (already smoothed) */
  steer: number;
  handbrake: boolean;
}

function gearRatio(g: number): number {
  return g < 0 ? REVERSE : GEARS[g];
}

/**
 * Lightweight arcade-sim vehicle: body-frame velocity with a friction-limited lateral tyre model,
 * automatic gearbox, per-wheel ground sampling and spring-damper body (heave / pitch / roll).
 * Yaw convention: forward = (sin yaw, cos yaw); positive yaw rate = turning left.
 */
export class VehiclePhysics {
  x = 0;
  z = 0;
  yaw = 0;
  vLong = 0;
  vLat = 0;
  yawRate = 0;
  steerAngle = 0;
  bodyY = 0;
  bodyVy = 0;
  pitch = 0;
  pitchV = 0;
  roll = 0;
  rollV = 0;
  s = 0;
  u = 0;
  onRoad = true;
  rpm = IDLE;
  gear = 1;
  shiftTimer = 0;
  aLong = 0;
  aLat = 0;
  /** 0..1 tyre slip for audio */
  slip = 0;
  braking = false;
  spinFront = 0;
  spinRear = 0;
  distance = 0;
  needsReset = false;
  /** 0..1 recent barrier impact strength (decays), for audio / effects */
  impact = 0;
  readonly wheelTravel = new Float32Array(4);
  private wheelH = new Float32Array(4);
  private g: GroundSample = { y: 0, s: 0, u: 0, onRoad: true, tx: 0, tz: 1 };
  private prevGround = 0;
  private first = true;

  constructor(private ground: GroundSampler) {}

  place(x: number, z: number, yaw: number, s: number): void {
    this.x = x;
    this.z = z;
    this.yaw = yaw;
    this.s = s;
    this.vLong = this.vLat = this.yawRate = 0;
    this.pitch = this.roll = this.pitchV = this.rollV = this.bodyVy = 0;
    this.gear = 1;
    this.rpm = IDLE;
    this.needsReset = false;
    this.ground.sample(x, z, s, this.g);
    this.s = this.g.s;
    this.u = this.g.u;
    this.bodyY = this.g.y;
    this.prevGround = this.g.y;
    this.first = true;
    this.wheelTravel.fill(0);
  }

  get speed(): number {
    return Math.abs(this.vLong);
  }

  update(dt: number, inp: DriveInput, wet: number): void {
    const n = Math.max(1, Math.ceil(dt / (1 / 60)));
    const h = dt / n;
    for (let i = 0; i < n; i++) this.step(h, inp, wet);
  }

  private step(dt: number, inp: DriveInput, wet: number): void {
    const sinY = Math.sin(this.yaw);
    const cosY = Math.cos(this.yaw);
    const fx = sinY, fz = cosY, lx = cosY, lz = -sinY;
    const gs = this.g;

    this.ground.sample(this.x, this.z, this.s, gs);
    this.s = gs.s;
    this.u = gs.u;
    const cS = gs.s, cU = gs.u, cTx = gs.tx, cTz = gs.tz;
    const onRoad = gs.onRoad;
    this.onRoad = onRoad;
    for (let i = 0; i < 4; i++) {
      const ox = i & 1 ? -TRACK / 2 : TRACK / 2;
      const oz = i < 2 ? WHEELBASE / 2 : -WHEELBASE / 2;
      this.ground.sample(this.x + fx * oz + lx * ox, this.z + fz * oz + lz * ox, this.s, gs);
      this.wheelH[i] = gs.y;
    }
    const wh = this.wheelH;
    const hF = (wh[0] + wh[1]) / 2, hR = (wh[2] + wh[3]) / 2;
    const hL = (wh[0] + wh[2]) / 2, hRt = (wh[1] + wh[3]) / 2;
    const ground = (hF + hR) / 2;
    const slopeP = (hF - hR) / WHEELBASE;
    const slopeR = (hL - hRt) / TRACK;

    const mu = (onRoad ? 1.05 : 0.62) * (1 - 0.28 * wet);
    const vL0 = this.vLong;
    const vT0 = this.vLat;
    const spd = Math.abs(vL0);

    // --- pedal logic
    let throttle = inp.throttle;
    let brake = inp.brake;
    let driveDir = 0;
    let brakeCmd = 0;
    if (throttle > 0.01 && brake > 0.01) {
      brakeCmd = brake;
    } else if (throttle > 0.01) {
      if (vL0 < -0.6) brakeCmd = 1;
      else driveDir = 1;
    } else if (brake > 0.01) {
      if (vL0 > 0.6) brakeCmd = brake;
      else driveDir = -1;
    }
    const thr = driveDir > 0 ? throttle : driveDir < 0 ? brake : 0;
    this.braking = brakeCmd > 0.05 || inp.handbrake;

    // --- gearbox / rpm
    if (driveDir < 0 && vL0 < 0.6) this.gear = -1;
    else if (this.gear < 0 && driveDir > 0) this.gear = 1;
    const ratio = gearRatio(this.gear) * FINAL;
    const wheelRpm = (spd / WHEEL_R) * ratio * (60 / TAU);
    if (this.gear > 0) {
      this.shiftTimer = Math.max(0, this.shiftTimer - dt);
      if (this.shiftTimer <= 0) {
        if (this.gear < 6 && wheelRpm > 5400 + thr * 900) {
          this.gear++;
          this.shiftTimer = 0.22;
        } else if (this.gear > 1 && wheelRpm < 2000) {
          this.gear--;
          this.shiftTimer = 0.12;
        }
      }
    }
    const launch = IDLE + thr * 3200 * (1 - smoothstep(0, 12, spd));
    const rpmTarget = Math.min(6800, Math.max(wheelRpm, launch, IDLE));
    this.rpm = damp(this.rpm, rpmTarget, 10, dt);

    // --- longitudinal forces
    const tq = TORQUE_PEAK * clamp(1 - Math.pow((this.rpm - 4300) / 4600, 2) * 0.85, 0.3, 1);
    let drive = 0;
    if (driveDir !== 0 && (this.shiftTimer <= 0 || this.gear < 0)) {
      drive = driveDir * thr * (tq * ratio * 0.88) / WHEEL_R;
    }
    const vmax = driveDir > 0 ? V_MAX : 9;
    drive *= clamp((vmax - spd) / 4, 0, 1);
    if (inp.handbrake) drive *= 0.2;
    const maxTrac = mu * MASS * G * 0.62;
    drive = clamp(drive, -maxTrac, maxTrac);
    const sgn = Math.tanh(vL0 * 3);
    const rr = (onRoad ? 0.016 : 0.075) * MASS * G;
    const resist = rr * sgn + DRAG * vL0 * spd;
    const eb = driveDir === 0 && this.gear > 0 ? 260 * clamp(this.rpm / 4000, 0, 1.5) * sgn : 0;
    let aF = (drive - resist - eb) / MASS - G * slopeP;
    const bF = brakeCmd * 9800 + (inp.handbrake ? 3500 : 0);

    // --- integrate longitudinal (+ rotating frame coupling)
    const w = this.yawRate;
    let vL = vL0 + aF * dt + w * vT0 * dt;
    const db = Math.min(Math.abs(vL), (bF / MASS) * dt);
    vL -= Math.sign(vL) * db;
    if (driveDir === 0 && brakeCmd === 0 && Math.abs(vL) < 0.25 && Math.abs(G * slopeP) < 2.0) vL *= 0.9;
    const aLongEff = (vL - vL0 - w * vT0 * dt) / dt;

    // --- lateral tyre model (friction circle)
    const gripBase = onRoad ? 8.5 : 4.0;
    const grip = gripBase * (1 - 0.35 * wet) * (inp.handbrake ? 0.22 : 1);
    const aMaxFull = mu * G;
    const frac = clamp(Math.abs(aLongEff) / aMaxFull, 0, 0.95);
    const aMax = aMaxFull * Math.sqrt(1 - frac * frac) * (inp.handbrake ? 0.55 : 1);
    const aTire = clamp(-grip * vT0, -aMax, aMax);
    const slopeLat = (G * (hRt - hL)) / TRACK;
    let vT = vT0 + (aTire + slopeLat) * dt - w * vL0 * dt;
    // sliding scrubs speed
    const scrub = Math.min(Math.abs(vL), 0.35 * Math.abs(vT) * dt);
    vL -= Math.sign(vL) * scrub;

    // --- steering / yaw
    const sp = Math.abs(vL);
    const dMax = 0.62 / (1 + Math.pow(sp / 13, 1.7)) + 0.045;
    this.steerAngle = inp.steer * dMax;
    let wT = (vL * Math.tan(this.steerAngle)) / WHEELBASE;
    const wCap = (1.15 * mu * G) / Math.max(sp, 3);
    wT = clamp(wT, -wCap, wCap);
    if (inp.handbrake && sp > 4) wT *= 1.55;
    const resp = inp.handbrake ? 11 : 7.5;
    this.yawRate += (wT - this.yawRate) * (1 - Math.exp(-resp * dt));
    this.yaw += this.yawRate * dt;

    this.vLong = vL;
    this.vLat = vT;
    this.x += (fx * vL + lx * vT) * dt;
    this.z += (fz * vL + lz * vT) * dt;

    // --- guardrail collision (only where a fence actually exists)
    const side = cU > 0 ? 1 : -1;
    const lim = FENCE_U - 0.1;
    const reach = Math.abs(cU) + 0.95;
    this.impact = Math.max(0, this.impact - dt * 3);
    if (reach > lim && this.ground.fence(cS, side)) {
      const nx = cTz * side, nz = -cTx * side; // outward normal
      const pen = reach - lim;
      this.x -= nx * pen;
      this.z -= nz * pen;
      const wvx = fx * this.vLong + lx * this.vLat;
      const wvz = fz * this.vLong + lz * this.vLat;
      const vOut = wvx * nx + wvz * nz;
      if (vOut > 0) {
        const k = 1.25;
        const nvx = wvx - nx * vOut * k;
        const nvz = wvz - nz * vOut * k;
        this.vLong = (nvx * fx + nvz * fz) * 0.94;
        this.vLat = nvx * lx + nvz * lz;
        const roadYaw = Math.atan2(cTx, cTz);
        const dyaw = roadYaw - this.yaw;
        this.yaw += Math.atan2(Math.sin(dyaw), Math.cos(dyaw)) * 0.2;
        this.yawRate *= 0.3;
        this.impact = Math.max(this.impact, clamp(vOut / 8, 0, 1));
      }
    }
    this.distance += Math.abs(vL) * dt;
    this.spinFront += (vL / WHEEL_R) * dt;
    if (!inp.handbrake) this.spinRear += (vL / WHEEL_R) * dt;

    // --- body dynamics
    this.aLong = damp(this.aLong, aLongEff, 8, dt);
    this.aLat = damp(this.aLat, aTire, 10, dt);
    const pitchT = -Math.atan(slopeP) - 0.0085 * this.aLong;
    const rollT = Math.atan(slopeR) + 0.0125 * this.aLat;
    this.pitchV += (-62 * (this.pitch - pitchT) - 9.5 * this.pitchV) * dt;
    this.pitch += this.pitchV * dt;
    this.rollV += (-70 * (this.roll - rollT) - 10 * this.rollV) * dt;
    this.roll += this.rollV * dt;
    if (this.first) {
      this.prevGround = ground;
      this.bodyY = ground;
      this.first = false;
    }
    const gv = (ground - this.prevGround) / dt;
    this.prevGround = ground;
    this.bodyVy += (-130 * (this.bodyY - ground) - 16 * (this.bodyVy - gv)) * dt;
    this.bodyY += this.bodyVy * dt;
    if (this.bodyY < ground - 0.02) this.bodyY = ground - 0.02;
    const sP = Math.sin(this.pitch), sR = Math.sin(this.roll);
    for (let i = 0; i < 4; i++) {
      const ox = i & 1 ? -TRACK / 2 : TRACK / 2;
      const oz = i < 2 ? WHEELBASE / 2 : -WHEELBASE / 2;
      const plane = this.bodyY - oz * sP + ox * sR;
      const target = clamp(wh[i] - plane, -0.14, 0.1);
      this.wheelTravel[i] += (target - this.wheelTravel[i]) * (1 - Math.exp(-30 * dt));
    }

    // --- audio slip estimate
    let slip = sp > 3 ? clamp((Math.abs(vT) - 1.2) / 4, 0, 1) : 0;
    if (brakeCmd > 0.8 && sp > 8) slip = Math.max(slip, 0.4 * brakeCmd);
    if (inp.handbrake && sp > 5) slip = Math.max(slip, 0.8);
    this.slip = slip;

    if (Math.abs(this.u) > 45 || !isFinite(this.x) || !isFinite(this.z)) this.needsReset = true;
  }
}
