import { GroundSample, GroundSampler } from '../world/types';
import { BARRIER_INNER } from '../world/Fence';
import { clamp, damp, smoothstep, TAU } from '../utils/math';
import { VehicleConfig, VEHICLES } from './VehicleConfig';

const G = 9.81;
const NOS_DURATION = 7;
const NOS_RECHARGE = 9.5;

export interface DriveInput {
  throttle: number;
  brake: number;
  /** -1..1, positive = left (already smoothed) */
  steer: number;
  handbrake: boolean;
  nos: boolean;
}

/**
 * Shared vehicle model driven by a VehicleConfig.
 * Dynamic bicycle model (front + rear axle, saturating tyre force) gives natural understeer /
 * oversteer; handbrake lowers rear grip and restores it smoothly. Includes NOS and per-wheel skid output.
 * Yaw convention: forward = (sin yaw, cos yaw); positive yaw rate = turning left.
 */
export class VehiclePhysics {
  cfg: VehicleConfig = VEHICLES.sedan;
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
  rpm = 900;
  gear = 1;
  shiftTimer = 0;
  private shiftCooldown = 0;
  aLong = 0;
  aLat = 0;
  /** 0..1 tyre skid intensity (max of axles) */
  slip = 0;
  skidFront = 0;
  skidRear = 0;
  braking = false;
  handbrakeOn = false;
  spinFront = 0;
  spinRear = 0;
  distance = 0;
  needsReset = false;
  impact = 0;
  /** increments on every gear change (audio uses it for shift pops) */
  shifts = 0;
  /** 0..1 visual exhaust flame pop envelope */
  backfire = 0;
  /** NOS */
  nos = 1;
  nosActive = false;
  nosBoost = 0;
  private nosLocked = false;
  private nosCooldown = 0;
  private rearGrip = 1;
  readonly wheelTravel = new Float32Array(4);
  readonly wheelX = new Float32Array(4);
  readonly wheelZ = new Float32Array(4);
  readonly wheelH = new Float32Array(4);
  private g: GroundSample = { y: 0, s: 0, u: 0, onRoad: true, tx: 0, tz: 1 };
  private prevGround = 0;
  private first = true;

  constructor(private ground: GroundSampler) {}

  setConfig(cfg: VehicleConfig): void {
    this.cfg = cfg;
    this.rpm = cfg.idle;
    this.gear = 1;
  }

  place(x: number, z: number, yaw: number, s: number): void {
    this.x = x;
    this.z = z;
    this.yaw = yaw;
    this.s = s;
    this.vLong = this.vLat = this.yawRate = 0;
    this.pitch = this.roll = this.pitchV = this.rollV = this.bodyVy = 0;
    this.gear = 1;
    this.rpm = this.cfg.idle;
    this.shiftTimer = 0;
    this.shiftCooldown = 0;
    this.needsReset = false;
    this.rearGrip = 1;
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
    if (!(dt > 1e-5)) return;
    const n = Math.max(1, Math.ceil(dt / (1 / 120)));
    const h = dt / n;
    for (let i = 0; i < n; i++) this.step(h, inp, wet);
  }

  private step(dt: number, inp: DriveInput, wet: number): void {
    const c = this.cfg;
    const WB = c.wheelbase;
    const TRK = c.track;
    const M = c.mass;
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
      const ox = i & 1 ? -TRK / 2 : TRK / 2;
      const oz = i < 2 ? WB / 2 : -WB / 2;
      const wx = this.x + fx * oz + lx * ox;
      const wz = this.z + fz * oz + lz * ox;
      this.ground.sample(wx, wz, this.s, gs);
      this.wheelH[i] = gs.y;
      this.wheelX[i] = wx;
      this.wheelZ[i] = wz;
    }
    const wh = this.wheelH;
    const hF = (wh[0] + wh[1]) / 2, hR = (wh[2] + wh[3]) / 2;
    const hL = (wh[0] + wh[2]) / 2, hRt = (wh[1] + wh[3]) / 2;
    const ground = (hF + hR) / 2;
    const slopeP = (hF - hR) / WB;
    const slopeR = (hL - hRt) / TRK;

    const mu = (onRoad ? c.mu : c.mu * 0.6) * (1 - 0.28 * wet);
    const vL0 = this.vLong;
    const vT0 = this.vLat;
    const spd = Math.abs(vL0);
    const w0 = this.yawRate;

    // --- pedal logic: firm braking down to near-zero speed before engaging reverse
    const throttle = inp.throttle;
    const brake = inp.brake;
    let driveDir = 0;
    let brakeCmd = 0;
    if (throttle > 0.01 && brake > 0.01) brakeCmd = brake;
    else if (throttle > 0.01) {
      if (vL0 < -0.15) brakeCmd = 1;
      else driveDir = 1;
    } else if (brake > 0.01) {
      if (vL0 > 0.12) brakeCmd = brake;
      else driveDir = -1;
    }
    const thr = driveDir > 0 ? throttle : driveDir < 0 ? brake : 0;
    const hand = inp.handbrake;
    this.handbrakeOn = hand;
    this.braking = brakeCmd > 0.05 || hand;

    // --- NOS: ~7 s of continuous boost, recharges automatically when released
    const wantNos = inp.nos && driveDir > 0 && !this.nosLocked;
    if (wantNos && this.nos > 0) {
      this.nosActive = true;
      this.nos = Math.max(0, this.nos - dt / NOS_DURATION);
      this.nosCooldown = 0.6;
      if (this.nos <= 0) {
        this.nosLocked = true;
        this.nosActive = false;
      }
    } else {
      this.nosActive = false;
      this.nosCooldown = Math.max(0, this.nosCooldown - dt);
      if (this.nosCooldown <= 0) this.nos = Math.min(1, this.nos + dt / NOS_RECHARGE);
      if (this.nosLocked && this.nos > 0.2) this.nosLocked = false;
      if (!inp.nos && this.nosLocked && this.nos > 0.2) this.nosLocked = false;
    }
    this.nosBoost = damp(this.nosBoost, this.nosActive ? 1 : 0, this.nosActive ? 7 : 5, dt);

    // --- gearbox / rpm (hysteresis-locked upshifts & responsive rev-match downshifts)
    if (driveDir < 0 && vL0 <= 0.12) this.gear = -1;
    else if (this.gear < 0 && (driveDir > 0 || vL0 > 0.2)) this.gear = 1;
    const topGear = c.gears.length - 1;
    let ratio = (this.gear < 0 ? c.reverse : c.gears[this.gear]) * c.finalDrive;
    let wheelRpm = (spd / c.wheelR) * ratio * (60 / TAU);
    if (this.gear > 0) {
      this.shiftTimer = Math.max(0, this.shiftTimer - dt);
      this.shiftCooldown = Math.max(0, this.shiftCooldown - dt);
      if (spd < 1.2 && this.gear > 1) {
        this.gear = 1;
        ratio = c.gears[1] * c.finalDrive;
        wheelRpm = (spd / c.wheelR) * ratio * (60 / TAU);
      } else if (this.shiftTimer <= 0 && this.shiftCooldown <= 0) {
        const upRpm = c.redline * (0.78 + thr * 0.14);
        const downRpm = brakeCmd > 0.08
          ? c.redline * 0.46
          : thr > 0.75
            ? c.redline * 0.42
            : c.redline * 0.34;
        if (this.gear < topGear && wheelRpm > upRpm) {
          this.gear++;
          this.shifts++;
          this.shiftTimer = 0.12;
          this.shiftCooldown = 0.35;
          if (thr > 0.35) this.backfire = 0.85;
          ratio = c.gears[this.gear] * c.finalDrive;
          wheelRpm = (spd / c.wheelR) * ratio * (60 / TAU);
        } else if (this.gear > 1 && wheelRpm < downRpm) {
          const prevRatio = c.gears[this.gear - 1] * c.finalDrive;
          const postDownRpm = (spd / c.wheelR) * prevRatio * (60 / TAU);
          // Only downshift if the lower gear has headroom below the upshift threshold (prevents 1-2 shift hunting)
          if (postDownRpm < upRpm * 0.84) {
            this.gear--;
            this.shifts++;
            this.shiftTimer = 0.08;
            this.shiftCooldown = 0.28;
            this.backfire = 0.75;
            ratio = prevRatio;
            wheelRpm = postDownRpm;
            // Rev-match throttle blip into the lower gear
            this.rpm = Math.min(c.redline * 0.95, Math.max(this.rpm, wheelRpm * 0.96));
          }
        }
      }
    }
    this.backfire = Math.max(0, this.backfire - dt * 5.2);
    if (thr < 0.05 && this.rpm > c.redline * 0.72 && c.engine.crackle > 0.3 && Math.random() < dt * 3.4) {
      this.backfire = Math.max(this.backfire, 0.55 * c.engine.crackle);
    }
    const launch = c.idle + thr * c.redline * 0.45 * (1 - smoothstep(0, 12, spd));
    const rpmTarget = Math.min(c.redline, Math.max(wheelRpm, launch, c.idle));
    this.rpm = damp(this.rpm, rpmTarget, 12, dt);

    // --- longitudinal forces
    const tq = c.torque * clamp(1 - Math.pow((this.rpm - c.peakRpm) / c.rpmRange, 2) * 0.85, 0.3, 1);
    let drive = 0;
    if (driveDir !== 0) {
      const shiftCut = this.shiftTimer > 0 && this.gear > 0 ? 0.28 : 1.0;
      drive = (driveDir * thr * (tq * ratio * 0.88) * shiftCut) / c.wheelR;
    }
    drive *= 1 + 0.6 * this.nosBoost;
    const vmax = driveDir > 0 ? c.vMax * (1 + 0.09 * this.nosBoost) : 9;
    drive *= clamp((vmax - spd) / (c.vMax * 0.012 + 0.5), 0, 1);
    if (hand) drive *= 0.6;
    const FzR = M * G * (1 - c.frontWeight);
    const maxTrac = mu * c.gripRear * FzR * 0.98;
    const wheelspin = Math.abs(drive) > maxTrac;
    drive = clamp(drive, -maxTrac, maxTrac);
    const sgn = Math.tanh(vL0 * 3);
    const rr = (onRoad ? 0.016 : 0.075) * M * G;
    const resist = rr * sgn + c.drag * vL0 * spd;
    const eb = driveDir === 0 && this.gear > 0 ? 310 * (M / 1250) * clamp(this.rpm / 4000, 0, 1.5) * sgn : 0;
    const aF = (drive - resist - eb) / M - G * slopeP;
    const aeroBrakeBoost = 1 + 0.25 * smoothstep(18, 75, spd);
    const bF = brakeCmd * c.brake * aeroBrakeBoost + (hand ? 5200 * (M / 1250) : 0);

    // --- steering (progressive speed-sensitive curve for smooth, precise handling)
    const dMax = c.steerMax / (1 + Math.pow(spd / c.steerFall, 1.35)) + 0.018;
    const delta = inp.steer * dMax;
    this.steerAngle = delta;

    // --- handbrake: drop rear grip fast, restore smoothly
    const rgTarget = hand && spd > 2.5 ? 0.42 : 1;
    this.rearGrip += (rgTarget - this.rearGrip) * (1 - Math.exp(-(rgTarget < this.rearGrip ? 18 : 3.5) * dt));
    const rg = this.rearGrip;

    // --- smooth lateral tyre model: balanced grip with catchable drift recovery
    const avgGrip = 0.5 * (c.gripFront + c.gripRear);
    const muD = mu * avgGrip * (1 + c.downforce * spd * spd);
    const pwr = clamp(Math.abs(drive) / (maxTrac + 1) - 0.82, 0, 0.18) * 5;
    let gripRate = (onRoad ? 13.5 : 5.5) * avgGrip * (1 - 0.28 * wet) * (0.32 + 0.68 * rg) * (1 - 0.35 * pwr);
    gripRate *= 1 + 3.2 * smoothstep(0.28, 0.62, Math.abs(vT0) / (spd + 2));
    const aMaxFull = muD * G * 1.22;
    const frac = clamp(Math.abs(aF + (bF / M) * Math.sign(vL0)) / aMaxFull, 0, 0.82);
    const aMax = aMaxFull * Math.sqrt(1 - frac * frac) * (0.42 + 0.58 * rg) * (1 - 0.18 * pwr);
    const aTire = clamp(-gripRate * vT0, -aMax, aMax);
    const slopeLat = (G * (hRt - hL)) / TRK;

    // --- integrate longitudinal / lateral velocity (rotating frame)
    let vL = vL0 + aF * dt + w0 * vT0 * dt;
    const db = Math.min(Math.abs(vL), (bF / M) * dt);
    vL -= Math.sign(vL) * db;
    if (driveDir === 0 && brakeCmd === 0 && Math.abs(vL) < 0.25 && Math.abs(G * slopeP) < 2.0) vL *= 0.9;
    const aLongEff = (vL - vL0 - w0 * vT0 * dt) / dt;
    let vT = vT0 + (aTire + slopeLat - w0 * vL0) * dt;
    const scrub = Math.min(Math.abs(vL), 0.22 * Math.abs(vT) * dt);
    vL -= Math.sign(vL) * scrub;

    // --- yaw: crisp, well-damped turn-in with smooth stability assist
    const sp = Math.abs(vL);
    const wRaw = (vL * Math.tan(delta)) / WB;
    const wCap = (1.28 * mu * c.gripFront * (1 + c.downforce * spd * spd) * G * (onRoad ? 1 : 0.75) * (0.52 + 0.48 * rg)) / Math.max(sp, 3.8);
    let wT = clamp(wRaw, -wCap, wCap);
    if (!hand) wT += clamp((vT * 0.95) / (sp + 4.5), -0.55, 0.55);
    if (hand) {
      const hk = smoothstep(2.5, 9, sp);
      wT = clamp(wRaw * 1.32, -0.98, 0.98) * hk + wT * (1 - hk);
      wT += clamp((vT * 0.52) / (sp + 5), -0.35, 0.35);
    }
    const resp = hand ? 8.5 : 13.5;
    const w = w0 + (wT - w0) * (1 - Math.exp(-resp * dt));
    this.yawRate = w;
    this.yaw += w * dt;
    this.vLong = vL;
    this.vLat = vT;
    this.x += (fx * vL + lx * vT) * dt;
    this.z += (fz * vL + lz * vT) * dt;

    // --- barrier collision (continuous roadside wall with yaw-aware oriented bounding box)
    const side = cU > 0 ? 1 : -1;
    const lim = BARRIER_INNER - 0.04;
    const roadYaw = Math.atan2(cTx, cTz);
    const relYaw = this.yaw - roadYaw;
    const latReach = Math.abs(Math.cos(relYaw)) * c.halfWidth + Math.abs(Math.sin(relYaw)) * c.halfLength;
    const reach = Math.abs(cU) + latReach;
    this.impact = Math.max(0, this.impact - dt * 3);
    if (reach > lim) {
      const nx = cTz * side, nz = -cTx * side;
      const pen = reach - lim;
      this.x -= nx * pen;
      this.z -= nz * pen;
      const wvx = fx * this.vLong + lx * this.vLat;
      const wvz = fz * this.vLong + lz * this.vLat;
      const vOut = wvx * nx + wvz * nz;
      if (vOut > 0) {
        const nvx = wvx - nx * vOut * 1.03;
        const nvz = wvz - nz * vOut * 1.03;
        this.vLong = (nvx * fx + nvz * fz) * 0.98;
        this.vLat = nvx * lx + nvz * lz;
        const dyaw = roadYaw - this.yaw;
        this.yaw += Math.atan2(Math.sin(dyaw), Math.cos(dyaw)) * 0.28;
        this.yawRate *= 0.35;
        this.impact = Math.max(this.impact, clamp(vOut / 8, 0, 1));
      }
    }
    this.distance += Math.abs(vL) * dt;
    this.spinFront += (vL / c.wheelR) * dt;
    if (!hand) this.spinRear += (vL / c.wheelR) * dt;

    // --- body dynamics
    this.aLong = damp(this.aLong, aLongEff, 8, dt);
    this.aLat = damp(this.aLat, aTire, 10, dt);
    const pitchT = -Math.atan(slopeP) - 0.0085 * this.aLong * (1250 / M) ** 0.3;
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
      const ox = i & 1 ? -TRK / 2 : TRK / 2;
      const oz = i < 2 ? WB / 2 : -WB / 2;
      const plane = this.bodyY - oz * sP + ox * sR;
      const target = clamp(wh[i] - plane, -0.14, 0.1);
      this.wheelTravel[i] += (target - this.wheelTravel[i]) * (1 - Math.exp(-30 * dt));
    }

    // --- skid intensity from real tyre slip (not just the handbrake)
    let sf = clamp((Math.abs(wRaw) / (wCap + 1e-3) - 1.1) / 0.8, 0, 1) * (sp > 6 ? 1 : 0);
    let sr = clamp((Math.abs(vT) - 1.3) / 3.2, 0, 1) * (sp > 3 ? 1 : 0);
    if (brakeCmd > 0.85 && spd > 14) sf = Math.max(sf, clamp((spd - 14) / 25, 0, 0.6) * brakeCmd);
    if (hand && spd > 4) sr = Math.max(sr, clamp(spd / 10, 0, 1) * 0.95);
    if (wheelspin && spd < 9 && driveDir > 0) sr = Math.max(sr, 0.55 * (1 - spd / 9));
    const k = onRoad ? 1 : 0.35;
    if (spd < 2.5) {
      sf = 0;
      sr = hand ? 0 : sr * 0.5;
    }
    this.skidFront = damp(this.skidFront, sf * k, 18, dt);
    this.skidRear = damp(this.skidRear, sr * k, 18, dt);
    this.slip = Math.max(this.skidFront * 0.85, this.skidRear);

    if (Math.abs(this.u) > 45 || !isFinite(this.x) || !isFinite(this.z) || !isFinite(this.bodyY) ||
        !isFinite(this.yaw) || !isFinite(this.vLong) || !isFinite(this.pitch) || !isFinite(this.roll)) this.needsReset = true;
  }
}
