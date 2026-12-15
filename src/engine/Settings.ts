import { PRESETS, Quality } from '../performance/Presets';
import type { TrafficDensity } from '../traffic/Traffic';
import { clamp } from '../utils/math';

export type WeatherMode = 'auto' | 'clear' | 'cloudy' | 'fog' | 'rain';
export type TouchMode = 'auto' | 'on' | 'off';

export interface Settings {
  quality: Quality;
  volume: number;
  renderDistance: number;
  vegetation: number;
  shadows: 0 | 1 | 2;
  timeSpeed: number;
  weather: WeatherMode;
  weatherIntensity: number;
  trafficDensity: TrafficDensity;
  fov: number;
  adaptive: boolean;
  showFps: boolean;
  touchControls: TouchMode;
}

const KEY = 'endless-horizons.settings.v1';

export function defaultSettings(): Settings {
  const p = PRESETS.low;
  return {
    quality: 'low', volume: 0.7, renderDistance: p.renderDistance, vegetation: p.vegetation,
    shadows: p.shadows, timeSpeed: 1, weather: 'auto', weatherIntensity: 0.8,
    trafficDensity: 'medium', fov: 70, adaptive: true, showFps: false,
    touchControls: 'auto',
  };
}

function sanitize(s: Settings): Settings {
  if (!(s.quality in PRESETS)) s.quality = 'low';
  s.volume = clamp(Number(s.volume) || 0, 0, 1);
  s.renderDistance = clamp(Number(s.renderDistance) || 800, 300, 2200);
  s.vegetation = clamp(Number(s.vegetation) || 0, 0, 1);
  s.shadows = (clamp(Math.round(Number(s.shadows) || 0), 0, 2) as 0 | 1 | 2);
  s.timeSpeed = clamp(Number(s.timeSpeed) || 0, 0, 10);
  s.weatherIntensity = clamp(Number(s.weatherIntensity) || 0, 0, 1);
  s.fov = clamp(Number(s.fov) || 70, 55, 100);
  if (['auto', 'clear', 'cloudy', 'fog', 'rain'].indexOf(s.weather) < 0) s.weather = 'auto';
  if (['low', 'medium', 'high', 'rush'].indexOf(s.trafficDensity) < 0) s.trafficDensity = 'medium';
  if (['auto', 'on', 'off'].indexOf(s.touchControls) < 0) s.touchControls = 'auto';
  s.adaptive = !!s.adaptive;
  s.showFps = !!s.showFps;
  return s;
}

export function loadSettings(): Settings {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return sanitize(Object.assign(defaultSettings(), JSON.parse(raw)));
  } catch (e) {
    /* ignore */
  }
  return defaultSettings();
}

export function saveSettings(s: Settings): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch (e) {
    /* ignore */
  }
}

export function applyPreset(s: Settings, q: Quality): void {
  const p = PRESETS[q];
  s.quality = q;
  s.renderDistance = p.renderDistance;
  s.vegetation = p.vegetation;
  s.shadows = p.shadows;
}
