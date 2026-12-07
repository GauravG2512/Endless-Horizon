import { clamp } from '../utils/math';
import { EngineSound } from '../vehicle/VehicleConfig';

export interface AudioState {
  speed: number;
  rpm: number;
  throttle: number;
  slip: number;
  onRoad: boolean;
  rain: number;
  cloud: number;
  night: number;
  day: number;
  nos: number;
  impact: number;
}

/** Fully synthesised audio (no asset files). Each channel is balanced independently; engine stays on top. */
export class AudioManager {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private volume = 0.7;
  private white!: AudioBuffer;
  private brown!: AudioBuffer;
  private eOsc: OscillatorNode[] = [];
  private eMix: GainNode[] = [];
  private subOsc!: OscillatorNode;
  private subGain!: GainNode;
  private eFilter!: BiquadFilterNode;
  private eGain!: GainNode;
  private profile: EngineSound | null = null;
  private windGain!: GainNode;
  private windFilter!: BiquadFilterNode;
  private tireGain!: GainNode;
  private tireFilter!: BiquadFilterNode;
  private squealGain!: GainNode;
  private squealFilter!: BiquadFilterNode;
  private squeal2Gain!: GainNode;
  private nosGain!: GainNode;
  private nosFilter!: BiquadFilterNode;
  private forestGain!: GainNode;
  private leavesGain!: GainNode;
  private rainGain!: GainNode;
  private rumbleGain!: GainNode;
  private cricketGain!: GainNode;
  private nextBird = 4;
  private time = 0;
  private paused = false;
  private lastImpact = 0;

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

    // Engine: three oscillators (+ sub) -> lowpass -> soft clip
    this.eFilter = ctx.createBiquadFilter();
    this.eFilter.type = 'lowpass';
    this.eFilter.Q.value = 1.2;
    const shaper = ctx.createWaveShaper();
    const curve = new Float32Array(256);
    for (let i = 0; i < 256; i++) curve[i] = Math.tanh(((i / 255) * 2 - 1) * 2.2);
    shaper.curve = curve;
    this.eGain = ctx.createGain();
    this.eGain.gain.value = 0;
    for (let i = 0; i < 3; i++) {
      const o = ctx.createOscillator();
      o.type = 'sawtooth';
      o.frequency.value = 30;
      const g = ctx.createGain();
      g.gain.value = 0.3;
      o.connect(g).connect(this.eFilter);
      o.start();
      this.eOsc.push(o);
      this.eMix.push(g);
    }
    this.subOsc = ctx.createOscillator();
    this.subOsc.type = 'sine';
    this.subGain = ctx.createGain();
    this.subGain.gain.value = 0;
    this.subOsc.connect(this.subGain).connect(this.eFilter);
    this.subOsc.start();
    this.eFilter.connect(shaper).connect(this.eGain).connect(this.master);

    // Wind (brown noise) - kept low, no whistle
    this.windFilter = ctx.createBiquadFilter();
    this.windFilter.type = 'lowpass';
    this.windGain = ctx.createGain();
    this.windGain.gain.value = 0;
    this.src(this.brown).connect(this.windFilter).connect(this.windGain).connect(this.master);

    // Tyre roll
    this.tireFilter = ctx.createBiquadFilter();
    this.tireFilter.type = 'bandpass';
    this.tireFilter.frequency.value = 520;
    this.tireFilter.Q.value = 0.6;
    this.tireGain = ctx.createGain();
    this.tireGain.gain.value = 0;
    this.src(this.white).connect(this.tireFilter).connect(this.tireGain).connect(this.master);

    // Tyre squeal: filtered noise (no oscillator -> no whistle), driven by real slip
    this.squealFilter = ctx.createBiquadFilter();
    this.squealFilter.type = 'bandpass';
    this.squealFilter.frequency.value = 1500;
    this.squealFilter.Q.value = 7;
    this.squealGain = ctx.createGain();
    this.squealGain.gain.value = 0;
    this.src(this.white).connect(this.squealFilter).connect(this.squealGain).connect(this.master);
    const sq2 = ctx.createBiquadFilter();
    sq2.type = 'bandpass';
    sq2.frequency.value = 2300;
    sq2.Q.value = 5;
    this.squeal2Gain = ctx.createGain();
    this.squeal2Gain.gain.value = 0;
    this.src(this.white).connect(sq2).connect(this.squeal2Gain).connect(this.master);

    // NOS whoosh
    this.nosFilter = ctx.createBiquadFilter();
    this.nosFilter.type = 'bandpass';
    this.nosFilter.frequency.value = 900;
    this.nosFilter.Q.value = 0.8;
    this.nosGain = ctx.createGain();
    this.nosGain.gain.value = 0;
    this.src(this.white).connect(this.nosFilter).connect(this.nosGain).connect(this.master);

    // Forest ambience + rustling leaves
    const fl = ctx.createBiquadFilter();
    fl.type = 'lowpass';
    fl.frequency.value = 600;
    this.forestGain = ctx.createGain();
    this.forestGain.gain.value = 0.03;
    this.src(this.brown).connect(fl).connect(this.forestGain).connect(this.master);
    const lf = ctx.createBiquadFilter();
    lf.type = 'bandpass';
    lf.frequency.value = 2400;
    lf.Q.value = 0.5;
    this.leavesGain = ctx.createGain();
    this.leavesGain.gain.value = 0.01;
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 0.13;
    const lfoDepth = ctx.createGain();
    lfoDepth.gain.value = 0.006;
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
    rl.frequency.value = 400;
    this.rumbleGain = ctx.createGain();
    this.rumbleGain.gain.value = 0;
    this.src(this.brown).connect(rl).connect(this.rumbleGain).connect(this.master);

    // Crickets at night
    const co = ctx.createOscillator();
    co.frequency.value = 4300;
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

    if (this.profile) this.setEngine(this.profile);
  }

  /** Select the engine character for the current vehicle. */
  setEngine(p: EngineSound): void {
    this.profile = p;
    if (!this.ctx) return;
    for (let i = 0; i < 3; i++) {
      this.eOsc[i].type = p.types[i];
      this.eMix[i].gain.value = p.mix[i];
    }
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
    this.volume = v;
    if (this.ctx) this.master.gain.setTargetAtTime(v, this.ctx.currentTime, 0.05);
  }

  suspend(): void {
    this.paused = true;
    if (this.ctx) void this.ctx.suspend();
  }

  resume(): void {
    this.paused = false;
    if (this.ctx) void this.ctx.resume();
  }

  private set(p: AudioParam, v: number, tc = 0.08): void {
    p.setTargetAtTime(v, this.ctx!.currentTime, tc);
  }

  update(dt: number, s: AudioState): void {
    const ctx = this.ctx;
    if (!ctx || this.paused) return;
    this.time += dt;
    const e = this.profile ?? { mult: 1, types: ['sawtooth', 'square', 'sawtooth'], mix: [0.5, 0.28, 0.24], filterBase: 250, filterRpm: 0.45, filterThr: 700, gain: 1, sub: 0 };
    const sp = s.speed;
    const f = clamp((s.rpm / 30) * e.mult, 18, 320);
    const t = ctx.currentTime;
    this.eOsc[0].frequency.setTargetAtTime(f, t, 0.03);
    this.eOsc[1].frequency.setTargetAtTime(f * 0.5, t, 0.03);
    this.eOsc[2].frequency.setTargetAtTime(f * 1.004, t, 0.03);
    this.subOsc.frequency.setTargetAtTime(f * 0.5, t, 0.03);
    this.set(this.subGain.gain, e.sub * (0.4 + 0.6 * s.throttle), 0.08);
    this.set(this.eFilter.frequency, e.filterBase + s.rpm * e.filterRpm + s.throttle * e.filterThr + s.nos * 600, 0.05);
    this.set(this.eGain.gain, (0.1 + 0.18 * s.throttle + 0.05 * clamp(s.rpm / 7000, 0, 1) + 0.04 * s.nos) * e.gain, 0.06);

    const v01 = clamp(sp / 60, 0, 1);
    this.set(this.windGain.gain, 0.004 + 0.13 * v01 * v01 + 0.012 * s.cloud, 0.2);
    this.set(this.windFilter.frequency, 160 + 650 * v01, 0.2);

    const roll = clamp(sp / 40, 0, 1);
    this.set(this.tireGain.gain, s.onRoad ? 0.006 + 0.045 * roll : 0.02 + 0.08 * roll, 0.12);
    this.set(this.tireFilter.frequency, s.onRoad ? 420 + 450 * roll : 260 + 300 * roll, 0.1);

    // squeal scales with skid intensity and speed (not with the handbrake itself)
    const sk = s.onRoad ? s.slip : s.slip * 0.25;
    const sv = clamp(sp / 8, 0, 1);
    const body = Math.pow(sk, 1.3) * sv;
    this.set(this.squealGain.gain, 0.085 * body, 0.04);
    this.set(this.squeal2Gain.gain, 0.05 * Math.pow(sk, 2) * sv, 0.04);
    this.squealFilter.frequency.setTargetAtTime(1250 + 700 * sk + sp * 6, t, 0.08);

    this.set(this.nosGain.gain, 0.06 * s.nos, 0.08);
    this.nosFilter.frequency.setTargetAtTime(700 + 1700 * s.nos, t, 0.1);

    if (s.impact > 0.5 && this.lastImpact <= 0.5) this.thump(s.impact);
    this.lastImpact = s.impact;

    this.set(this.forestGain.gain, 0.028 * (1 - 0.5 * s.rain) * (0.5 + 0.5 * s.day), 0.5);
    this.set(this.leavesGain.gain, 0.008 + 0.012 * s.cloud, 0.5);
    this.set(this.rainGain.gain, 0.065 * s.rain, 0.7);
    this.set(this.rumbleGain.gain, 0.025 * s.rain, 0.7);
    this.set(this.cricketGain.gain, 0.01 * s.night * (1 - s.rain), 1.0);

    if (this.time > this.nextBird) {
      this.nextBird = this.time + 3 + Math.random() * 9;
      if (s.day > 0.4 && s.rain < 0.2 && Math.random() < 0.8) this.chirp(1 - s.cloud * 0.5);
    }
  }

  private thump(power: number): void {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = this.brown;
    const g = ctx.createGain();
    const t = ctx.currentTime;
    g.gain.setValueAtTime(0.5 * clamp(power, 0.4, 1), t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.35);
    src.connect(g).connect(this.master);
    src.start(t, Math.random());
    src.stop(t + 0.4);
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
      g.gain.linearRampToValueAtTime(0.022 * loud, t + 0.015);
      g.gain.exponentialRampToValueAtTime(0.0005, t + 0.1);
      o.connect(g).connect(pan);
      o.start(t);
      o.stop(t + 0.12);
      t += 0.1 + Math.random() * 0.06;
    }
  }
}
