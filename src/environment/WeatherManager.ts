import { damp, clamp } from '../utils/math';

export type WeatherKind = 'clear' | 'cloudy' | 'fog' | 'rain';
export type WeatherMode = 'auto' | WeatherKind;

// [cloud, fog, rain]
const PRESET: Record<WeatherKind, [number, number, number]> = {
  clear: [0.1, 0, 0],
  cloudy: [0.85, 0.1, 0],
  fog: [0.55, 1, 0],
  rain: [1, 0.35, 1],
};

/** Smoothly blends cloud / fog / rain amounts toward the target weather. */
export class WeatherManager {
  cloud = 0.1;
  fog = 0;
  rain = 0;
  wet = 0;
  mode: WeatherMode = 'auto';
  intensity = 0.8;
  kind: WeatherKind = 'clear';
  private timer = 90;

  update(dt: number): void {
    if (this.mode === 'auto') {
      this.timer -= dt;
      if (this.timer <= 0) {
        this.timer = 100 + Math.random() * 140;
        const r = Math.random();
        const next: WeatherKind = r < 0.4 ? 'clear' : r < 0.7 ? 'cloudy' : r < 0.82 ? 'fog' : 'rain';
        this.kind = next;
      }
    } else {
      this.kind = this.mode;
    }
    const p = PRESET[this.kind];
    const k = this.intensity;
    const tc = 0.1 + (p[0] - 0.1) * k;
    const tf = p[1] * k;
    const tr = p[2] * k;
    this.cloud = damp(this.cloud, tc, 0.12, dt);
    this.fog = damp(this.fog, tf, 0.1, dt);
    this.rain = damp(this.rain, tr, 0.12, dt);
    const wetT = clamp(this.rain * 1.6, 0, 1);
    const rate = wetT > this.wet ? 0.12 : 0.02;
    this.wet = damp(this.wet, wetT, rate, dt);
  }

  label(): string {
    if (this.rain > 0.35) return 'Rain';
    if (this.fog > 0.5) return 'Fog';
    if (this.cloud > 0.55) return 'Cloudy';
    return 'Clear';
  }
}
