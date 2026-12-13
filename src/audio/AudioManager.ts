import { clamp, smoothstep } from '../utils/math';
import { EngineSound } from '../vehicle/VehicleConfig';

export interface AudioState {
  speed: number;
  rpm: number;
  redline: number;
  gear: number;
  shifts: number;
  shiftTimer: number;
  throttle: number;
  slip: number;
  onRoad: boolean;
  rain: number;
  cloud: number;
  night: number;
  day: number;
  nos: number;
  nosActive?: boolean;
  impact: number;
  horn?: boolean;
  blinkerLit?: boolean;
}

/**
 * Warm, organic procedural vehicle & environment audio (no external audio files).
 * Uses band-limited custom PeriodicWaves (combustion + exhaust pipe harmonics),
 * throttle-coupled intake induction air roar, warm low-mid body EQ, broadband
 * turbine air spool, JDM compressor surge flutter, and deep exhaust shift thumps.
 */
export class AudioManager {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private volume = 0.7;
  private white!: AudioBuffer;
  private brown!: AudioBuffer;

  // Custom warm band-limited waves
  private combustionWave!: PeriodicWave;
  private exhaustWave!: PeriodicWave;

  // Engine synthesis
  private eOsc: OscillatorNode[] = [];
  private eMix: GainNode[] = [];
  private subOsc!: OscillatorNode;
  private subGain!: GainNode;
  private intakeFilter!: BiquadFilterNode;
  private intakeGain!: GainNode;
  private eFilter!: BiquadFilterNode;
  private bodyShelf!: BiquadFilterNode;
  private eGain!: GainNode;
  private profile: EngineSound | null = null;

  // Subtle helical transmission gear whine
  private whineOsc!: OscillatorNode;
  private whineFilter!: BiquadFilterNode;
  private whineGain!: GainNode;

  // Turbocharger aerodynamic spool (broadband turbine air + subtle harmonic hum)
  private turboOsc!: OscillatorNode;
  private turboOscGain!: GainNode;
  private turboAirFilter!: BiquadFilterNode;
  private turboAirGain!: GainNode;
  private turboGain!: GainNode;
  private boost = 0;
  private prevThrottle = 0;
  private lastShifts = 0;
  private nextCrackle = 0;
  private lastPopTime = 0;

  // Environment & tyres
  private windGain!: GainNode;
  private windFilter!: BiquadFilterNode;
  private tireGain!: GainNode;
  private tireFilter!: BiquadFilterNode;
  private squealGain!: GainNode;
  private squealFilter!: BiquadFilterNode;
  private squeal2Gain!: GainNode;
  private nosGain!: GainNode;
  private nosFilter!: BiquadFilterNode;
  private nosSubOsc!: OscillatorNode;
  private nosSubGain!: GainNode;
  private wasNosActive = false;
  private forestGain!: GainNode;
  private leavesGain!: GainNode;
  private rainGain!: GainNode;
  private rumbleGain!: GainNode;
  private cricketGain!: GainNode;
  private nextBird = 4;
  private time = 0;
  private paused = false;
  private lastImpact = 0;

  // Dual-tone automotive horn + flasher relay tick
  private hornOsc1!: OscillatorNode;
  private hornOsc2!: OscillatorNode;
  private hornFilter!: BiquadFilterNode;
  private hornGain!: GainNode;
  private hornActive = false;
  private lastBlinkerLit = false;

  get ready(): boolean {
    return this.ctx !== null;
  }

  /** Must be called from a user gesture. */
  init(): void {
    if (this.ctx) {
      void this.ctx.resume();
      return;
    }
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    const ctx = new AC();
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.gain.value = this.volume;
    this.master.connect(ctx.destination);
    this.makeNoise();
    this.makeWaves();

    // Warm low-mid body shelf + gentle lowpass + soft saturation (no harsh buzzing)
    this.bodyShelf = ctx.createBiquadFilter();
    this.bodyShelf.type = 'peaking';
    this.bodyShelf.frequency.value = 210;
    this.bodyShelf.Q.value = 0.85;
    this.bodyShelf.gain.value = 4.5;

    this.eFilter = ctx.createBiquadFilter();
    this.eFilter.type = 'lowpass';
    this.eFilter.Q.value = 0.9;

    const shaper = ctx.createWaveShaper();
    const curve = new Float32Array(256);
    for (let i = 0; i < 256; i++) curve[i] = Math.tanh(((i / 255) * 2 - 1) * 1.45);
    shaper.curve = curve;

    this.eGain = ctx.createGain();
    this.eGain.gain.value = 0;

    // 4 layered harmonic oscillators:
    // 0: primary cylinder combustion wave (1.0x firing freq)
    // 1: dual-runner exhaust resonance wave (1.002x firing freq for natural acoustic chorus)
    // 2: half-order mechanical growl (0.501x firing freq)
    // 3: smooth upper singing octave harmonic (2.002x firing freq, blooms cleanly near redline)
    for (let i = 0; i < 4; i++) {
      const o = ctx.createOscillator();
      if (i === 0) o.setPeriodicWave(this.combustionWave);
      else if (i === 1) o.setPeriodicWave(this.exhaustWave);
      else o.type = 'triangle';
      o.frequency.value = 40;
      const g = ctx.createGain();
      g.gain.value = i === 0 ? 0.42 : i === 1 ? 0.34 : i === 2 ? 0.22 : 0.12;
      o.connect(g);
      g.connect(this.bodyShelf);
      o.start();
      this.eOsc.push(o);
      this.eMix.push(g);
    }

    // Sub-bass chest thump (pure sine)
    this.subOsc = ctx.createOscillator();
    this.subOsc.type = 'sine';
    this.subGain = ctx.createGain();
    this.subGain.gain.value = 0;
    this.subOsc.connect(this.subGain).connect(this.bodyShelf);
    this.subOsc.start();

    // Throttle-coupled intake induction air roar (gives realistic breathing & throaty pull)
    this.intakeFilter = ctx.createBiquadFilter();
    this.intakeFilter.type = 'bandpass';
    this.intakeFilter.frequency.value = 460;
    this.intakeFilter.Q.value = 1.2;
    this.intakeGain = ctx.createGain();
    this.intakeGain.gain.value = 0;
    this.src(this.brown).connect(this.intakeFilter).connect(this.intakeGain).connect(this.bodyShelf);

    this.bodyShelf.connect(this.eFilter);
    this.eFilter.connect(shaper);
    shaper.connect(this.eGain).connect(this.master);

    // Subtle helical transmission gear whine (warm triangle, low level)
    this.whineOsc = ctx.createOscillator();
    this.whineOsc.type = 'triangle';
    this.whineOsc.frequency.value = 420;
    this.whineFilter = ctx.createBiquadFilter();
    this.whineFilter.type = 'bandpass';
    this.whineFilter.frequency.value = 820;
    this.whineFilter.Q.value = 2.4;
    this.whineGain = ctx.createGain();
    this.whineGain.gain.value = 0;
    this.whineOsc.connect(this.whineFilter).connect(this.whineGain).connect(this.master);
    this.whineOsc.start();

    // Turbocharger spool (broadband turbine air rush + very subtle soft turbine hum, never a harsh whistle)
    this.turboOsc = ctx.createOscillator();
    this.turboOsc.type = 'triangle';
    this.turboOsc.frequency.value = 1900;
    this.turboOscGain = ctx.createGain();
    this.turboOscGain.gain.value = 0.16;

    this.turboAirFilter = ctx.createBiquadFilter();
    this.turboAirFilter.type = 'bandpass';
    this.turboAirFilter.frequency.value = 2800;
    this.turboAirFilter.Q.value = 5.2;
    this.turboAirGain = ctx.createGain();
    this.turboAirGain.gain.value = 0.84;

    this.turboGain = ctx.createGain();
    this.turboGain.gain.value = 0;
    this.turboOsc.connect(this.turboOscGain).connect(this.turboGain);
    this.src(this.white).connect(this.turboAirFilter).connect(this.turboAirGain).connect(this.turboGain);
    this.turboGain.connect(this.master);
    this.turboOsc.start();

    // Wind (brown noise)
    this.windFilter = ctx.createBiquadFilter();
    this.windFilter.type = 'lowpass';
    this.windGain = ctx.createGain();
    this.windGain.gain.value = 0;
    this.src(this.brown).connect(this.windFilter).connect(this.windGain).connect(this.master);

    // Tyre roll
    this.tireFilter = ctx.createBiquadFilter();
    this.tireFilter.type = 'bandpass';
    this.tireFilter.frequency.value = 480;
    this.tireFilter.Q.value = 0.65;
    this.tireGain = ctx.createGain();
    this.tireGain.gain.value = 0;
    this.src(this.white).connect(this.tireFilter).connect(this.tireGain).connect(this.master);

    // Tyre squeal: filtered noise driven by real slip
    this.squealFilter = ctx.createBiquadFilter();
    this.squealFilter.type = 'bandpass';
    this.squealFilter.frequency.value = 1450;
    this.squealFilter.Q.value = 6.5;
    this.squealGain = ctx.createGain();
    this.squealGain.gain.value = 0;
    this.src(this.white).connect(this.squealFilter).connect(this.squealGain).connect(this.master);
    const sq2 = ctx.createBiquadFilter();
    sq2.type = 'bandpass';
    sq2.frequency.value = 2200;
    sq2.Q.value = 4.8;
    this.squeal2Gain = ctx.createGain();
    this.squeal2Gain.gain.value = 0;
    this.src(this.white).connect(sq2).connect(this.squeal2Gain).connect(this.master);

    // NOS high-pressure jet + deep afterburner turbine rumble
    this.nosFilter = ctx.createBiquadFilter();
    this.nosFilter.type = 'bandpass';
    this.nosFilter.frequency.value = 1050;
    this.nosFilter.Q.value = 0.9;
    this.nosGain = ctx.createGain();
    this.nosGain.gain.value = 0;
    this.src(this.white).connect(this.nosFilter).connect(this.nosGain).connect(this.master);

    this.nosSubOsc = ctx.createOscillator();
    this.nosSubOsc.type = 'triangle';
    this.nosSubOsc.frequency.value = 92;
    const nosSubLp = ctx.createBiquadFilter();
    nosSubLp.type = 'lowpass';
    nosSubLp.frequency.value = 195;
    this.nosSubGain = ctx.createGain();
    this.nosSubGain.gain.value = 0;
    this.nosSubOsc.connect(nosSubLp).connect(this.nosSubGain).connect(this.master);
    this.nosSubOsc.start();

    // Forest ambience + rustling leaves
    const fl = ctx.createBiquadFilter();
    fl.type = 'lowpass';
    fl.frequency.value = 560;
    this.forestGain = ctx.createGain();
    this.forestGain.gain.value = 0.022;
    this.src(this.brown).connect(fl).connect(this.forestGain).connect(this.master);
    const lf = ctx.createBiquadFilter();
    lf.type = 'bandpass';
    lf.frequency.value = 2300;
    lf.Q.value = 0.5;
    this.leavesGain = ctx.createGain();
    this.leavesGain.gain.value = 0.008;
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 0.13;
    const lfoDepth = ctx.createGain();
    lfoDepth.gain.value = 0.005;
    lfo.connect(lfoDepth).connect(this.leavesGain.gain);
    lfo.start();
    this.src(this.white).connect(lf).connect(this.leavesGain).connect(this.master);

    // Rain
    const rh = ctx.createBiquadFilter();
    rh.type = 'highpass';
    rh.frequency.value = 1100;
    this.rainGain = ctx.createGain();
    this.rainGain.gain.value = 0;
    this.src(this.white).connect(rh).connect(this.rainGain).connect(this.master);
    const rl = ctx.createBiquadFilter();
    rl.type = 'lowpass';
    rl.frequency.value = 380;
    this.rumbleGain = ctx.createGain();
    this.rumbleGain.gain.value = 0;
    this.src(this.brown).connect(rl).connect(this.rumbleGain).connect(this.master);

    // Crickets at night
    const co = ctx.createOscillator();
    co.frequency.value = 4200;
    this.cricketGain = ctx.createGain();
    this.cricketGain.gain.value = 0;
    const cl = ctx.createOscillator();
    cl.frequency.value = 26;
    const cd = ctx.createGain();
    cd.gain.value = 0.5;
    const trem = ctx.createGain();
    trem.gain.value = 0;
    cl.connect(cd).connect(trem.gain);
    co.connect(trem).connect(this.cricketGain).connect(this.master);
    co.start();
    cl.start();

    // Dual-tone automotive snail/disc horn (F4 + A4 harmonic interval through warm horn bell formant)
    this.hornOsc1 = ctx.createOscillator();
    this.hornOsc1.type = 'sawtooth';
    this.hornOsc1.frequency.value = 392;
    this.hornOsc2 = ctx.createOscillator();
    this.hornOsc2.type = 'sawtooth';
    this.hornOsc2.frequency.value = 494;
    this.hornFilter = ctx.createBiquadFilter();
    this.hornFilter.type = 'bandpass';
    this.hornFilter.frequency.value = 920;
    this.hornFilter.Q.value = 1.35;
    const hornShaper = ctx.createWaveShaper();
    const hCurve = new Float32Array(256);
    for (let i = 0; i < 256; i++) hCurve[i] = Math.tanh(((i / 255) * 2 - 1) * 1.9);
    hornShaper.curve = hCurve;
    this.hornGain = ctx.createGain();
    this.hornGain.gain.value = 0;
    this.hornOsc1.connect(this.hornFilter);
    this.hornOsc2.connect(this.hornFilter);
    this.hornFilter.connect(hornShaper).connect(this.hornGain).connect(this.master);
    this.hornOsc1.start();
    this.hornOsc2.start();

    if (this.profile) this.setEngine(this.profile);
  }

  /** Build warm, band-limited combustion and exhaust harmonic waveforms (no harsh aliasing or buzz). */
  private makeWaves(): void {
    const ctx = this.ctx!;
    // Primary cylinder combustion pulse: strong 1st-4th harmonics, smooth rolloff
    const cReal = new Float32Array([0, 0, 0, 0, 0, 0, 0, 0, 0]);
    const cImag = new Float32Array([0, 1.0, 0.68, 0.44, 0.28, 0.16, 0.09, 0.04, 0.015]);
    this.combustionWave = ctx.createPeriodicWave(cReal, cImag);

    // Exhaust header resonance: rich 2nd-order purr & warm low-mid body
    const eReal = new Float32Array([0, 0, 0, 0, 0, 0, 0, 0]);
    const eImag = new Float32Array([0, 0.82, 1.0, 0.42, 0.24, 0.10, 0.05, 0.02]);
    this.exhaustWave = ctx.createPeriodicWave(eReal, eImag);
  }

  /** Select the engine character for the current vehicle. */
  setEngine(p: EngineSound): void {
    this.profile = p;
    this.boost = 0;
    if (!this.ctx) return;
    this.eMix[0].gain.value = 0.44 * (p.mix[0] / 0.55);
    this.eMix[1].gain.value = 0.36 * (p.mix[1] / 0.38);
    this.eMix[2].gain.value = 0.24 * (p.mix[2] / 0.24);
    this.eMix[3].gain.value = p.flutter ? 0.16 : 0.12;
    // Tailor dual-tone horn pitch to vehicle class (deep SUV vs classic Coupe vs JDM vs Supercar)
    const baseHz = p.mult < 0.85 ? 345 : p.mult > 1.55 ? 455 : p.flutter ? 420 : 395;
    this.hornOsc1.frequency.setValueAtTime(baseHz, this.ctx.currentTime);
    this.hornOsc2.frequency.setValueAtTime(baseHz * 1.255, this.ctx.currentTime);
    this.hornFilter.frequency.setValueAtTime(baseHz * 2.25, this.ctx.currentTime);
  }

  private makeNoise(): void {
    const ctx = this.ctx!;
    const len = ctx.sampleRate * 2;
    this.white = ctx.createBuffer(1, len, ctx.sampleRate);
    this.brown = ctx.createBuffer(1, len, ctx.sampleRate);
    const w = this.white.getChannelData(0);
    const b = this.brown.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) {
      const r = Math.random() * 2 - 1;
      w[i] = r;
      last = (last + 0.02 * r) / 1.02;
      b[i] = last * 3.5;
    }
  }

  private src(buf: AudioBuffer): AudioBufferSourceNode {
    const s = this.ctx!.createBufferSource();
    s.buffer = buf;
    s.loop = true;
    s.start(0, Math.random() * 1.5);
    return s;
  }

  setVolume(v: number): void {
    if (!Number.isFinite(v)) return;
    this.volume = v;
    if (this.ctx) this.master.gain.setTargetAtTime(v, this.ctx.currentTime, 0.05);
  }

  suspend(): void {
    this.paused = true;
    this.hornActive = false;
    if (this.ctx) {
      this.hornGain.gain.setValueAtTime(0, this.ctx.currentTime);
      void this.ctx.suspend();
    }
  }

  resume(): void {
    this.paused = false;
    if (this.ctx) void this.ctx.resume();
  }

  private set(p: AudioParam, v: number, tc = 0.08): void {
    if (!Number.isFinite(v)) return;
    p.setTargetAtTime(v, this.ctx!.currentTime, tc);
  }

  update(dt: number, s: AudioState): void {
    const ctx = this.ctx;
    if (!ctx || this.paused) return;
    if (!Number.isFinite(dt) || dt < 0) return;
    this.time += dt;
    const e = this.profile ?? {
      mult: 1.02, maxFreq: 420, types: ['triangle', 'sine', 'triangle'], mix: [0.55, 0.35, 0.22],
      filterBase: 230, filterRpm: 0.38, filterThr: 520, gain: 1, sub: 0.24, turbo: 0.12, whine: 0.12, crackle: 0.25,
    };
    const sp = Number.isFinite(s.speed) ? s.speed : 0;
    const rpm = Number.isFinite(s.rpm) ? s.rpm : 900;
    const redline = Number.isFinite(s.redline) && s.redline > 0 ? s.redline : 6800;
    const throttle = Number.isFinite(s.throttle) ? s.throttle : 0;
    const nos = Number.isFinite(s.nos) ? s.nos : 0;
    const rpmNorm = clamp(rpm / Math.max(4000, redline), 0, 1.05);

    // Subtle organic firing-order pulse so idle has a gentle mechanical lope and high RPM sings cleanly
    const idleFactor = 1 - smoothstep(950, 2600, rpm);
    const lope = 1 + (Math.sin(this.time * 24) * 0.008 + Math.sin(this.time * 53) * 0.004) * (0.35 + 0.65 * idleFactor);
    const f = clamp((rpm / 30) * e.mult * lope, 22, e.maxFreq);

    this.set(this.eOsc[0].frequency, f, 0.025);
    this.set(this.eOsc[1].frequency, f * 1.0025, 0.025); // dual-runner warm chorus
    this.set(this.eOsc[2].frequency, f * 0.501, 0.025);  // half-order mechanical growl
    this.set(this.eOsc[3].frequency, f * 2.002, 0.025);  // octave singing harmonic
    this.set(this.subOsc.frequency, f * 0.5, 0.03);

    // Upper singing octave blooms smoothly as RPM approaches redline
    this.set(this.eMix[3].gain, (e.flutter ? 0.18 : 0.13) * (0.25 + 0.95 * rpmNorm * rpmNorm), 0.05);

    // Shift detection: warm exhaust thump + turbo blow-off / JDM compressor surge flutter
    const shifting = (s.shiftTimer ?? 0) > 0.02;
    if (s.shifts !== undefined && s.shifts !== this.lastShifts) {
      this.lastShifts = s.shifts;
      if (sp > 3.5 && throttle > 0.3 && this.time - this.lastPopTime > 0.28) {
        this.lastPopTime = this.time;
        const popPower = clamp(0.42 + 0.45 * e.crackle * rpmNorm, 0.35, 0.9);
        this.exhaustPop(popPower);
      }
      if (e.turbo > 0.25 && this.boost > 0.36) {
        if (e.flutter) {
          this.turboFlutter(this.boost * e.turbo);
        } else {
          this.blowOff(this.boost * e.turbo);
        }
        this.boost *= 0.35;
      }
    }

    // Turbo boost buildup & lift-off blow-off / JDM compressor surge flutter ("stututu")
    if (!Number.isFinite(this.boost)) this.boost = 0;
    const spoolThreshold = e.flutter ? 2100 : 2300;
    const boostTarget = clamp((rpm - spoolThreshold) / Math.max(2400, redline - spoolThreshold), 0, 1) * throttle * (1 + 0.3 * nos);
    if (boostTarget > this.boost) {
      this.boost += (boostTarget - this.boost) * Math.min(1, dt * (e.flutter ? 3.5 : 3.0));
    } else {
      if (this.boost > 0.4 && throttle < 0.14 && this.prevThrottle >= 0.14 && e.turbo > 0.25) {
        if (e.flutter) {
          this.turboFlutter(this.boost * e.turbo);
        } else {
          this.blowOff(this.boost * e.turbo);
        }
      }
      this.boost += (boostTarget - this.boost) * Math.min(1, dt * 5.2);
    }
    this.prevThrottle = throttle;

    // Gentle overrun exhaust burbles when lifting off at high RPM
    if (throttle < 0.08 && rpm > 4200 && e.crackle > 0.25 && this.time > this.nextCrackle && this.time - this.lastPopTime > 0.14) {
      this.nextCrackle = this.time + 0.12 + Math.random() * 0.22;
      this.lastPopTime = this.time;
      this.exhaustPop((0.25 + 0.42 * rpmNorm) * e.crackle);
    }

    // Engine filter, intake induction air roar & gain
    const cut = shifting ? 0.62 : 1.0;
    this.set(this.subGain.gain, e.sub * (0.55 + 0.55 * throttle) * cut, 0.05);

    this.set(this.intakeFilter.frequency, clamp(320 + rpm * 0.11 + throttle * 380, 260, 1450), 0.05);
    this.set(this.intakeGain.gain, (0.04 + 0.26 * throttle * (0.4 + 0.6 * rpmNorm)) * cut, 0.045);

    const cutoff = (e.filterBase + rpm * e.filterRpm + throttle * e.filterThr + nos * 550) * (shifting ? 0.78 : 1.0);
    this.set(this.eFilter.frequency, clamp(cutoff, 160, 4200), 0.04);

    const engLevel = (0.14 + 0.20 * throttle + 0.09 * rpmNorm + 0.04 * nos) * e.gain * cut;
    this.set(this.eGain.gain, engLevel, 0.04);

    // Subtle helical transmission gear whine
    const whineHz = clamp(340 + sp * 15 + rpm * 0.075, 300, 2600);
    this.set(this.whineOsc.frequency, whineHz, 0.05);
    this.set(this.whineFilter.frequency, whineHz, 0.05);
    const whineAmt = e.whine * clamp(sp / 24, 0, 1) * (0.006 + 0.014 * throttle + 0.008 * rpmNorm) * cut;
    this.set(this.whineGain.gain, whineAmt, 0.06);

    // Turbo spool (smooth aerodynamic turbine air rush + subtle harmonic hum)
    const spoolHz = (e.flutter ? 2200 : 1950) + this.boost * (e.flutter ? 2600 : 2200) + nos * 450;
    this.set(this.turboOsc.frequency, spoolHz * 0.85, 0.05);
    this.set(this.turboAirFilter.frequency, spoolHz * 1.15, 0.05);
    const turboLevel = (e.flutter ? 0.042 : 0.032) * e.turbo * Math.pow(Math.max(0, this.boost), 1.2);
    this.set(this.turboGain.gain, turboLevel, 0.05);

    // Wind & tyres
    const v01 = clamp(sp / 75, 0, 1);
    this.set(this.windGain.gain, 0.004 + 0.095 * v01 * v01 + 0.01 * s.cloud, 0.2);
    this.set(this.windFilter.frequency, 150 + 560 * v01, 0.2);

    const roll = clamp(sp / 45, 0, 1);
    this.set(this.tireGain.gain, s.onRoad ? 0.005 + 0.036 * roll : 0.016 + 0.065 * roll, 0.12);
    this.set(this.tireFilter.frequency, s.onRoad ? 400 + 420 * roll : 250 + 280 * roll, 0.1);

    // Tyre squeal from real slip
    const sk = s.onRoad ? s.slip : s.slip * 0.25;
    const sv = clamp(sp / 8, 0, 1);
    const body = Math.pow(Math.max(0, sk), 1.3) * sv;
    this.set(this.squealGain.gain, 0.075 * body, 0.04);
    this.set(this.squeal2Gain.gain, 0.04 * Math.pow(Math.max(0, sk), 2) * sv, 0.04);
    this.set(this.squealFilter.frequency, 1250 + 680 * sk + sp * 6, 0.08);

    // NOS ignition burst + sustained afterburner jet & sub-turbine roar
    const nosOn = !!s.nosActive || nos > 0.25;
    if (nosOn && !this.wasNosActive) {
      this.triggerNosIgnition();
    }
    this.wasNosActive = nosOn;
    this.set(this.nosGain.gain, 0.19 * nos, 0.05);
    this.set(this.nosFilter.frequency, 900 + 2100 * nos, 0.08);
    this.set(this.nosSubOsc.frequency, 84 + 68 * nos + rpmNorm * 20, 0.06);
    this.set(this.nosSubGain.gain, 0.14 * nos, 0.05);

    if (s.impact > 0.5 && this.lastImpact <= 0.5) this.thump(s.impact);
    this.lastImpact = s.impact;

    // Dual-tone automotive horn (H key)
    const hornOn = !!s.horn;
    if (hornOn !== this.hornActive) {
      this.hornActive = hornOn;
      this.set(this.hornGain.gain, hornOn ? 0.24 : 0, hornOn ? 0.015 : 0.03);
    }

    // Subtle flasher relay tick-tock when blinkers or hazard lights pulse
    const blinkOn = !!s.blinkerLit;
    if (blinkOn !== this.lastBlinkerLit) {
      this.lastBlinkerLit = blinkOn;
      this.triggerRelayTick(blinkOn);
    }

    this.set(this.forestGain.gain, 0.02 * (1 - 0.5 * s.rain) * (0.5 + 0.5 * s.day), 0.5);
    this.set(this.leavesGain.gain, 0.007 + 0.01 * s.cloud, 0.5);
    this.set(this.rainGain.gain, 0.05 * s.rain, 0.7);
    this.set(this.rumbleGain.gain, 0.02 * s.rain, 0.7);
    this.set(this.cricketGain.gain, 0.008 * s.night * (1 - s.rain), 1.0);

    if (this.time > this.nextBird) {
      this.nextBird = this.time + 3 + Math.random() * 9;
      if (s.day > 0.4 && s.rain < 0.2 && Math.random() < 0.8) this.chirp(1 - s.cloud * 0.5);
    }
  }

  /** Pressurized nitrous purge + afterburner ignition whoosh when engaging NOS. */
  private triggerNosIgnition(): void {
    const ctx = this.ctx!;
    const t = ctx.currentTime;

    const src = ctx.createBufferSource();
    src.buffer = this.white;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(2200, t);
    bp.frequency.exponentialRampToValueAtTime(950, t + 0.3);
    bp.Q.value = 1.4;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.001, t);
    g.gain.linearRampToValueAtTime(0.2, t + 0.02);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.34);
    src.connect(bp).connect(g).connect(this.master);
    src.start(t, Math.random());
    src.stop(t + 0.36);

    const sub = ctx.createOscillator();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(125, t);
    sub.frequency.exponentialRampToValueAtTime(48, t + 0.22);
    const sg = ctx.createGain();
    sg.gain.setValueAtTime(0.24, t);
    sg.gain.exponentialRampToValueAtTime(0.001, t + 0.25);
    sub.connect(sg).connect(this.master);
    sub.start(t);
    sub.stop(t + 0.26);
  }

  /** Deep, warm exhaust shift thump / burble (natural low-mid resonance, never harsh). */
  private exhaustPop(power: number): void {
    const ctx = this.ctx!;
    const t = ctx.currentTime;
    const amp = clamp(power, 0.2, 0.9);

    // Warm low-end exhaust pressure thump
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(118 + Math.random() * 26, t);
    osc.frequency.exponentialRampToValueAtTime(44, t + 0.095);
    const og = ctx.createGain();
    og.gain.setValueAtTime(0.24 * amp, t);
    og.gain.exponentialRampToValueAtTime(0.001, t + 0.11);
    osc.connect(og).connect(this.master);
    osc.start(t);
    osc.stop(t + 0.12);

    // Warm low-mid exhaust burble burst
    const src = ctx.createBufferSource();
    src.buffer = this.brown;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(320 + Math.random() * 140, t);
    bp.Q.value = 1.4;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.32 * amp, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.115 + Math.random() * 0.035);
    src.connect(bp).connect(g).connect(this.master);
    src.start(t, Math.random());
    src.stop(t + 0.16);
  }

  /** Warm JDM turbocharger compressor surge flutter ("stututu") on lift-off or gear change. */
  private turboFlutter(power: number): void {
    const ctx = this.ctx!;
    const t = ctx.currentTime;
    const pwr = clamp(power, 0.2, 1);
    const pulses = 5;
    const spacing = 0.052;

    for (let i = 0; i < pulses; i++) {
      const start = t + i * spacing;
      const decay = Math.pow(0.74, i);
      const amp = 0.068 * pwr * decay;
      const fBase = 2350 - i * 145;

      // Warm aerodynamic air-chop pulse
      const src = ctx.createBufferSource();
      src.buffer = this.white;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(fBase, start);
      bp.frequency.exponentialRampToValueAtTime(fBase * 0.74, start + 0.04);
      bp.Q.value = 5.0;

      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0008, start);
      g.gain.linearRampToValueAtTime(amp, start + 0.009);
      g.gain.exponentialRampToValueAtTime(0.0008, start + 0.042);

      src.connect(bp).connect(g).connect(this.master);
      src.start(start, Math.random());
      src.stop(start + 0.046);
    }
  }

  /** Turbo blow-off valve air release on throttle lift or upshift. */
  private blowOff(power: number): void {
    const ctx = this.ctx!;
    const t = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.white;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(2800, t);
    bp.frequency.exponentialRampToValueAtTime(1400, t + 0.24);
    bp.Q.value = 3.8;
    const g = ctx.createGain();
    const amp = 0.065 * clamp(power, 0.15, 1);
    g.gain.setValueAtTime(0.001, t);
    g.gain.linearRampToValueAtTime(amp, t + 0.018);
    g.gain.exponentialRampToValueAtTime(0.0008, t + 0.26);
    src.connect(bp).connect(g).connect(this.master);
    src.start(t, Math.random());
    src.stop(t + 0.28);
  }

  private thump(power: number): void {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = this.brown;
    const g = ctx.createGain();
    const t = ctx.currentTime;
    g.gain.setValueAtTime(0.45 * clamp(power, 0.4, 1), t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.35);
    src.connect(g).connect(this.master);
    src.start(t, Math.random());
    src.stop(t + 0.4);
  }

  /** Crisp automotive flasher relay tick-tock click on each blinker on/off transition. */
  private triggerRelayTick(on: boolean): void {
    const ctx = this.ctx!;
    const t = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.white;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(on ? 1950 : 1550, t);
    bp.Q.value = 3.2;
    const g = ctx.createGain();
    g.gain.setValueAtTime(on ? 0.045 : 0.032, t);
    g.gain.exponentialRampToValueAtTime(0.0005, t + 0.018);
    src.connect(bp).connect(g).connect(this.master);
    src.start(t, Math.random());
    src.stop(t + 0.022);
  }

  private chirp(loud: number): void {
    const ctx = this.ctx!;
    const pan = ctx.createStereoPanner();
    pan.pan.value = Math.random() * 2 - 1;
    pan.connect(this.master);
    const notes = 2 + Math.floor(Math.random() * 4);
    const f0 = 2400 + Math.random() * 1800;
    let t = ctx.currentTime + 0.05;
    for (let i = 0; i < notes; i++) {
      const o = ctx.createOscillator();
      o.type = 'sine';
      const g = ctx.createGain();
      const up = Math.random() < 0.5;
      o.frequency.setValueAtTime(f0 * (up ? 0.8 : 1.15), t);
      o.frequency.exponentialRampToValueAtTime(f0 * (up ? 1.2 : 0.85), t + 0.09);
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(0.02 * loud, t + 0.015);
      g.gain.exponentialRampToValueAtTime(0.0005, t + 0.1);
      o.connect(g).connect(pan);
      o.start(t);
      o.stop(t + 0.12);
      t += 0.1 + Math.random() * 0.06;
    }
  }
}
