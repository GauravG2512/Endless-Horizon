import { clamp } from '../utils/math';

export interface AudioState {
  speed: number;
  rpm: number;
  throttle: number;
  brake: number;
  slip: number;
  onRoad: boolean;
  rain: number;
  cloud: number;
  night: number;
  day: number;
}

/** Fully synthesised audio (no asset files): engine, wind, tyres, forest, birds, crickets and rain. */
export class AudioManager {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private volume = 0.7;
  private white!: AudioBuffer;
  private brown!: AudioBuffer;
  private eOsc: OscillatorNode[] = [];
  private eFilter!: BiquadFilterNode;
  private eGain!: GainNode;
  private windGain!: GainNode;
  private windFilter!: BiquadFilterNode;
  private whistleGain!: GainNode;
  private tireGain!: GainNode;
  private tireFilter!: BiquadFilterNode;
  private squealGain!: GainNode;
  private squealOsc!: OscillatorNode;
  private forestGain!: GainNode;
  private leavesGain!: GainNode;
  private rainGain!: GainNode;
  private rumbleGain!: GainNode;
  private cricketGain!: GainNode;
  private nextBird = 4;
  private time = 0;
  private paused = false;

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

    // Engine: saw + square + detuned saw -> lowpass -> soft clip
    this.eFilter = ctx.createBiquadFilter();
    this.eFilter.type = 'lowpass';
    this.eFilter.Q.value = 1.2;
    const shaper = ctx.createWaveShaper();
    const curve = new Float32Array(256);
    for (let i = 0; i < 256; i++) curve[i] = Math.tanh(((i / 255) * 2 - 1) * 2.2);
    shaper.curve = curve;
    this.eGain = ctx.createGain();
    this.eGain.gain.value = 0;
    const types: OscillatorType[] = ['sawtooth', 'square', 'sawtooth'];
    const mix = [0.5, 0.28, 0.24];
    for (let i = 0; i < 3; i++) {
      const o = ctx.createOscillator();
      o.type = types[i];
      o.frequency.value = 30;
      const g = ctx.createGain();
      g.gain.value = mix[i];
      o.connect(g).connect(this.eFilter);
      o.start();
      this.eOsc.push(o);
    }
    this.eFilter.connect(shaper).connect(this.eGain).connect(this.master);

    // Wind (brown noise) + high-speed whistle
    this.windFilter = ctx.createBiquadFilter();
    this.windFilter.type = 'lowpass';
    this.windGain = ctx.createGain();
    this.windGain.gain.value = 0;
    this.src(this.brown).connect(this.windFilter).connect(this.windGain).connect(this.master);
    const wh = ctx.createBiquadFilter();
    wh.type = 'bandpass';
    wh.frequency.value = 1600;
    wh.Q.value = 1.5;
    this.whistleGain = ctx.createGain();
    this.whistleGain.gain.value = 0;
    this.src(this.white).connect(wh).connect(this.whistleGain).connect(this.master);

    // Tyres
    this.tireFilter = ctx.createBiquadFilter();
    this.tireFilter.type = 'bandpass';
    this.tireFilter.frequency.value = 520;
    this.tireFilter.Q.value = 0.6;
    this.tireGain = ctx.createGain();
    this.tireGain.gain.value = 0;
    this.src(this.white).connect(this.tireFilter).connect(this.tireGain).connect(this.master);
    this.squealOsc = ctx.createOscillator();
    this.squealOsc.type = 'sawtooth';
    this.squealOsc.frequency.value = 1100;
    const sq = ctx.createBiquadFilter();
    sq.type = 'bandpass';
    sq.frequency.value = 1500;
    sq.Q.value = 4;
    this.squealGain = ctx.createGain();
    this.squealGain.gain.value = 0;
    this.squealOsc.connect(sq).connect(this.squealGain).connect(this.master);
    this.squealOsc.start();

    // Forest ambience + rustling leaves (LFO-modulated)
    const fl = ctx.createBiquadFilter();
    fl.type = 'lowpass';
    fl.frequency.value = 600;
    this.forestGain = ctx.createGain();
    this.forestGain.gain.value = 0.05;
    this.src(this.brown).connect(fl).connect(this.forestGain).connect(this.master);
    const lf = ctx.createBiquadFilter();
    lf.type = 'bandpass';
    lf.frequency.value = 2400;
    lf.Q.value = 0.5;
    this.leavesGain = ctx.createGain();
    this.leavesGain.gain.value = 0.02;
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 0.13;
    const lfoDepth = ctx.createGain();
    lfoDepth.gain.value = 0.012;
    lfo.connect(lfoDepth).connect(this.leavesGain.gain);
    lfo.start();
    this.src(this.white).connect(lf).connect(this.leavesGain).connect(this.master);

    // Rain
    const rh = ctx.createBiquadFilter();
    rh.type = 'highpass';
    rh.frequency.value = 1000;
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
    const cbias = ctx.createGain();
    cbias.gain.value = 0.5;
    const trem = ctx.createGain();
    trem.gain.value = 0;
    cl.connect(cd).connect(trem.gain);
    co.connect(trem).connect(this.cricketGain).connect(this.master);
    void cbias;
    co.start();
    cl.start();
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
    const sp = s.speed;
    const f = clamp(s.rpm / 30, 20, 260);
    this.eOsc[0].frequency.setTargetAtTime(f, ctx.currentTime, 0.03);
    this.eOsc[1].frequency.setTargetAtTime(f * 0.5, ctx.currentTime, 0.03);
    this.eOsc[2].frequency.setTargetAtTime(f * 1.004, ctx.currentTime, 0.03);
    this.set(this.eFilter.frequency, 250 + s.rpm * 0.45 + s.throttle * 700, 0.05);
    this.set(this.eGain.gain, 0.045 + 0.1 * s.throttle + 0.03 * clamp(s.rpm / 6500, 0, 1), 0.06);

    const v01 = clamp(sp / 50, 0, 1);
    this.set(this.windGain.gain, 0.01 + 0.34 * v01 * v01 + 0.04 * s.cloud, 0.15);
    this.set(this.windFilter.frequency, 180 + 900 * v01, 0.15);
    this.set(this.whistleGain.gain, 0.05 * Math.max(0, v01 - 0.45) * 1.8, 0.2);

    const roll = clamp(sp / 35, 0, 1);
    this.set(this.tireGain.gain, s.onRoad ? 0.01 + 0.07 * roll : 0.03 + 0.12 * roll, 0.1);
    this.set(this.tireFilter.frequency, s.onRoad ? 420 + 500 * roll : 260 + 300 * roll, 0.1);
    const sq = s.onRoad ? s.slip : s.slip * 0.3;
    this.set(this.squealGain.gain, 0.045 * sq, 0.05);
    this.squealOsc.frequency.setTargetAtTime(900 + 700 * sq + sp * 8, ctx.currentTime, 0.1);

    this.set(this.forestGain.gain, 0.04 * (1 - 0.5 * s.rain) * (0.5 + 0.5 * s.day), 0.5);
    this.set(this.leavesGain.gain, 0.012 + 0.02 * s.cloud, 0.5);
    this.set(this.rainGain.gain, 0.13 * s.rain, 0.6);
    this.set(this.rumbleGain.gain, 0.05 * s.rain, 0.6);
    this.set(this.cricketGain.gain, 0.012 * s.night * (1 - s.rain), 1.0);

    if (this.time > this.nextBird) {
      this.nextBird = this.time + 3 + Math.random() * 9;
      if (s.day > 0.4 && s.rain < 0.2 && Math.random() < 0.8) this.chirp(1 - s.cloud * 0.5);
    }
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
      g.gain.linearRampToValueAtTime(0.03 * loud, t + 0.015);
      g.gain.exponentialRampToValueAtTime(0.0005, t + 0.1);
      o.connect(g).connect(pan);
      o.start(t);
      o.stop(t + 0.12);
      t += 0.1 + Math.random() * 0.06;
    }
  }
}
