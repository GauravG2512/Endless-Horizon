import * as THREE from 'three';
import { Input } from '../input/Input';
import { World } from '../world/World';
import { VehicleController } from '../vehicle/VehicleController';
import { CameraController, CAM_NAMES } from '../camera/CameraController';
import { TimeOfDay } from '../environment/TimeOfDay';
import { WeatherManager } from '../environment/WeatherManager';
import { Atmosphere } from '../environment/Atmosphere';
import { LightingManager } from '../environment/LightingManager';
import { AudioManager } from '../audio/AudioManager';
import { UI } from '../ui/UI';
import { FpsMonitor } from '../performance/FpsMonitor';
import { PRESETS, buildWorldConfig } from '../performance/Presets';
import { Settings, loadSettings, saveSettings, applyPreset } from './Settings';
import { clamp, smoothstep } from '../utils/math';

type State = 'menu' | 'playing' | 'paused';
const SEED = 20260101;

export class Game {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera: THREE.PerspectiveCamera;
  private input = new Input();
  private settings: Settings = loadSettings();
  private world!: World;
  private car!: VehicleController;
  private cam!: CameraController;
  private tod = new TimeOfDay();
  private weather = new WeatherManager();
  private atmo!: Atmosphere;
  private lighting!: LightingManager;
  private audio = new AudioManager();
  private ui!: UI;
  private fps = new FpsMonitor();
  private state: State = 'menu';
  private last = 0;
  private hudTimer = 0;
  private adaptScale = 1;
  private adaptCooldown = 4;
  private lowCount = 0;
  private reconfigTimer = -1;
  private vel = new THREE.Vector3();
  private lightTarget = new THREE.Vector3();
  private shown = { distance: 0 };

  constructor(private canvas: HTMLCanvasElement, uiRoot: HTMLElement) {
    const preset = PRESETS[this.settings.quality];
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: preset.antialias, powerPreference: 'high-performance' });
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.0;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.camera = new THREE.PerspectiveCamera(this.settings.fov, 1, 0.25, 1500);

    const cfg = buildWorldConfig(this.settings.renderDistance, this.settings.vegetation, this.settings.shadows, preset);
    this.world = new World(this.scene, SEED, cfg, this.renderer.capabilities.getMaxAnisotropy());
    this.car = new VehicleController(this.world.road, this.world);
    this.scene.add(this.car.model.root);
    this.cam = new CameraController(this.camera, this.world);
    this.cam.baseFov = this.settings.fov;
    this.atmo = new Atmosphere(this.scene, this.camera, preset.ringSegments, preset.clouds, preset.rainDrops);
    this.atmo.setRenderDistance(this.settings.renderDistance);
    this.lighting = new LightingManager(this.scene, this.car.model.body);
    this.lighting.setShadowQuality(this.settings.shadows);
    this.applyTimeWeather();

    this.world.warmup(this.car.physics.s);
    this.ui = new UI(uiRoot, this.settings, {
      onStart: () => this.startDriving(),
      onResume: () => this.resume(),
      onToMenu: () => this.toMenu(),
      onPauseClick: () => this.togglePause(),
      onSettingsChange: (k, commit) => this.settingsChanged(k, commit),
    });

    this.input.onPause = () => this.onEscape();
    this.input.onCamera = () => this.cam.cycle();
    this.input.onReset = () => this.resetCar();
    window.addEventListener('resize', () => this.resize());
    document.addEventListener('visibilitychange', () => {
      if (document.hidden && this.state === 'playing') this.pauseGame();
    });
    this.resize();
    this.showMenu();
  }

  start(): void {
    this.last = performance.now();
    requestAnimationFrame((t) => this.frame(t));
  }

  // ---------------------------------------------------------------- state
  private showMenu(): void {
    this.state = 'menu';
    this.input.enabled = false;
    this.input.clear();
    this.car.autopilot = true;
    this.cam.cinematic = true;
    this.cam.setMode(0);
    this.ui.showMenu();
  }

  private startDriving(): void {
    this.audio.init();
    this.audio.setVolume(this.settings.volume);
    this.audio.resume();
    this.car.autopilot = false;
    this.cam.cinematic = false;
    this.state = 'playing';
    this.input.enabled = true;
    this.ui.hideMenus();
  }

  private pauseGame(): void {
    if (this.state !== 'playing') return;
    this.state = 'paused';
    this.input.enabled = false;
    this.input.clear();
    this.audio.suspend();
    this.ui.hideMenus();
    this.ui.showPause();
  }

  private resume(): void {
    if (this.state !== 'paused') return;
    this.state = 'playing';
    this.input.enabled = true;
    this.audio.resume();
    this.ui.hideMenus();
    this.last = performance.now();
  }

  private togglePause(): void {
    if (this.state === 'playing') this.pauseGame();
    else if (this.state === 'paused') this.resume();
  }

  private onEscape(): void {
    if (this.ui.settingsOpen) {
      this.ui.closeSettings();
      return;
    }
    this.togglePause();
  }

  private toMenu(): void {
    this.audio.resume();
    this.audio.suspend();
    this.showMenu();
  }

  private resetCar(): void {
    if (this.state !== 'playing') return;
    this.car.reset(this.car.physics.s);
  }

  // ---------------------------------------------------------------- settings
  private applyTimeWeather(): void {
    this.tod.scale = this.settings.timeSpeed;
    this.weather.mode = this.settings.weather;
    this.weather.intensity = this.settings.weatherIntensity;
  }

  private settingsChanged(key: keyof Settings, commit: boolean): void {
    const s = this.settings;
    if (key === 'quality') {
      applyPreset(s, s.quality);
      this.ui.refreshSettings();
      this.reconfigure(true);
    } else if (key === 'renderDistance' || key === 'vegetation' || key === 'shadows') {
      if (commit) this.reconfigure(key === 'shadows' ? false : false);
    }
    if (key === 'volume') this.audio.setVolume(s.volume);
    if (key === 'timeSpeed' || key === 'weather' || key === 'weatherIntensity') this.applyTimeWeather();
    if (key === 'fov') this.cam.baseFov = s.fov;
    if (key === 'adaptive') {
      this.adaptScale = 1;
      this.resize();
    }
    if (commit) saveSettings(s);
  }

  private reconfigure(full: boolean): void {
    const s = this.settings;
    const p = PRESETS[s.quality];
    const cfg = buildWorldConfig(s.renderDistance, s.vegetation, s.shadows, p);
    this.world.reconfigure(cfg, this.car.physics.s);
    this.lighting.setShadowQuality(s.shadows);
    this.atmo.setRenderDistance(s.renderDistance);
    if (full) this.atmo.configure(p.ringSegments, p.clouds, p.rainDrops, s.renderDistance);
    this.resize();
  }

  private resize(): void {
    const w = window.innerWidth;
    const h = window.innerHeight;
    const p = PRESETS[this.settings.quality];
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    let pr = Math.min(dpr, p.maxHeight / h);
    if (this.settings.adaptive) pr *= this.adaptScale;
    pr = Math.max(0.35, pr);
    this.renderer.setPixelRatio(pr);
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  private adapt(): void {
    if (!this.settings.adaptive) return;
    this.adaptCooldown -= 0.5;
    if (this.adaptCooldown > 0) return;
    if (this.fps.fps < 27) this.lowCount++;
    else this.lowCount = 0;
    if (this.lowCount >= 2 && this.adaptScale > 0.5) {
      this.adaptScale = Math.max(0.5, this.adaptScale - 0.1);
      this.adaptCooldown = 3;
      this.lowCount = 0;
      this.resize();
    } else if (this.fps.fps > 58 && this.adaptScale < 1) {
      this.adaptScale = Math.min(1, this.adaptScale + 0.05);
      this.adaptCooldown = 8;
      this.resize();
    }
  }

  // ---------------------------------------------------------------- loop
  private frame(now: number): void {
    requestAnimationFrame((t) => this.frame(t));
    let dt = (now - this.last) / 1000;
    this.last = now;
    dt = clamp(dt, 0, 0.1);
    if (this.fps.tick(dt)) this.adapt();

    const running = this.state !== 'paused';
    const p = this.car.physics;
    if (running) {
      this.input.update();
      this.car.update(dt, this.input, this.weather.wet, this.headlightLevel());
      if (p.needsReset) this.car.reset(p.s);
      if (this.state === 'playing') this.tod.update(dt);
      this.weather.update(dt);
      this.world.update(p.s, 1);
      this.world.setWetness(this.weather.wet);
    }
    this.car.syncModel();
    this.cam.update(running ? dt : 0, this.car);

    const sinY = Math.sin(p.yaw), cosY = Math.cos(p.yaw);
    this.vel.set(sinY * p.vLong + cosY * p.vLat, 0, cosY * p.vLong - sinY * p.vLat);
    this.atmo.update(running ? dt : 0, this.tod, this.weather, this.vel, p.bodyY);
    this.lightTarget.set(p.x, p.bodyY, p.z);
    this.lighting.update(this.tod.state, this.atmo.env, this.lightTarget);
    this.lighting.setHeadlights(this.headlightLevel());
    this.car.model.blob.visible = this.settings.shadows === 0;

    if (this.state !== 'paused') {
      this.audio.update(dt, {
        speed: p.speed, rpm: p.rpm, throttle: this.car.throttleValue, brake: p.braking ? 1 : 0, slip: p.slip,
        onRoad: p.onRoad, rain: this.weather.rain, cloud: this.weather.cloud,
        night: this.tod.state.night, day: this.tod.state.day,
      });
    }

    this.hudTimer += dt;
    if (this.hudTimer > 0.1) {
      this.hudTimer = 0;
      const info = this.renderer.info.render;
      this.ui.updateHud({
        speed: p.speed * 3.6,
        distance: p.distance,
        clock: this.tod.clock(),
        weather: this.weather.label(),
        gear: p.gear < 0 ? 'R' : p.speed < 0.3 ? 'N' : String(p.gear),
        camera: CAM_NAMES[this.cam.mode],
        stats: 'FPS ' + this.fps.fps.toFixed(0) + '  (' + this.fps.frameMs.toFixed(1) + ' ms)\n' +
          'Draw calls ' + info.calls + '  Tris ' + info.triangles + '\n' +
          'Chunks ' + this.world.chunks.activeCount + '  Scale ' + this.adaptScale.toFixed(2) + '\n' +
          'Geo ' + this.renderer.info.memory.geometries + '  Tex ' + this.renderer.info.memory.textures,
      });
    }
    this.renderer.render(this.scene, this.camera);
  }

  private headlightLevel(): number {
    const s = this.tod.state;
    return clamp(s.night + 0.5 * (1 - s.day) + 0.5 * this.weather.rain * (1 - s.day * 0.5) + 0.4 * this.weather.fog, 0, 1);
  }
}
