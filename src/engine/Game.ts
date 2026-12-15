import * as THREE from 'three';
import { Input } from '../input/Input';
import { World } from '../world/World';
import { VehicleController } from '../vehicle/VehicleController';
import { VEHICLES, VehicleKind } from '../vehicle/VehicleConfig';
import { SkidMarks } from '../vehicle/SkidMarks';
import { CameraController, CAM_NAMES } from '../camera/CameraController';
import { TimeOfDay } from '../environment/TimeOfDay';
import { WeatherManager } from '../environment/WeatherManager';
import { Atmosphere } from '../environment/Atmosphere';
import { Aircraft } from '../environment/Aircraft';
import { LampSample, LightingManager } from '../environment/LightingManager';
import { AudioManager } from '../audio/AudioManager';
import { Traffic, TrafficMode } from '../traffic/Traffic';
import { UI } from '../ui/UI';
import { renderVehiclePreviews } from '../ui/Previews';
import { FpsMonitor } from '../performance/FpsMonitor';
import { PRESETS, buildWorldConfig } from '../performance/Presets';
import { RoadPoint, makeRoadPoint } from '../world/RoadGenerator';
import { Settings, loadSettings, saveSettings, applyPreset } from './Settings';
import { clamp } from '../utils/math';

type State = 'menu' | 'playing' | 'paused';
const SEED = 20260101;
const COMPASS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];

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
  private aircraft!: Aircraft;
  private lighting!: LightingManager;
  private audio = new AudioManager();
  private traffic!: Traffic;
  private skid!: SkidMarks;
  private ui!: UI;
  private fps = new FpsMonitor();
  private state: State = 'menu';
  private last = 0;
  private hudTimer = 0;
  private adaptScale = 1;
  private adaptCooldown = 4;
  private lowCount = 0;
  private time = 0;
  private vel = new THREE.Vector3();
  private lightTarget = new THREE.Vector3();
  private nearestLamps: LampSample[] = [];
  private rp: RoadPoint = makeRoadPoint();
  private previews: Record<VehicleKind, string> | null = null;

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
    this.car = new VehicleController(this.world.road, this.world, this.scene);
    this.cam = new CameraController(this.camera, this.world);
    this.cam.baseFov = this.settings.fov;
    this.atmo = new Atmosphere(this.scene, this.camera, preset.ringSegments, preset.clouds, preset.rainDrops);
    this.atmo.setRenderDistance(this.settings.renderDistance);
    this.aircraft = new Aircraft(this.scene, preset.maxAircraft);
    this.lighting = new LightingManager(this.scene, this.car.model.body);
    this.lighting.setShadowQuality(this.settings.shadows);
    this.syncLampPool(preset.dynamicLampLights);
    this.traffic = new Traffic(this.scene, this.world.road);
    this.skid = new SkidMarks(this.scene);
    this.car.onModelChange = (m) => this.lighting.attachTo(m.body);
    this.applyTimeWeather();

    this.world.warmup(this.car.physics.s);
    this.ui = new UI(uiRoot, this.settings, this.input, {
      onStart: (mode, kind) => this.startDriving(mode, kind),
      onResume: () => this.resume(),
      onToMenu: () => this.toMenu(),
      onPauseClick: () => this.togglePause(),
      onPortraitBlocked: () => {
        if (this.state === 'playing') this.pauseGame();
      },
      getPreviews: () => {
        if (!this.previews) this.previews = renderVehiclePreviews();
        return this.previews;
      },
      onSettingsChange: (k, commit) => this.settingsChanged(k, commit),
    });

    this.input.onPause = () => this.onEscape();
    this.input.onCamera = () => this.cam.cycle();
    this.input.onReset = () => this.resetCar();
    this.input.onBlinkLeft = () => { if (this.state === 'playing') this.car.toggleLeftBlinker(); };
    this.input.onBlinkRight = () => { if (this.state === 'playing') this.car.toggleRightBlinker(); };
    this.input.onHazard = () => { if (this.state === 'playing') this.car.toggleHazard(); };
    this.canvas.tabIndex = 0;
    this.canvas.addEventListener('pointerdown', () => {
      if (this.state === 'playing') this.focusGame();
    });
    window.addEventListener('resize', () => this.resize());
    document.addEventListener('visibilitychange', () => {
      if (document.hidden && this.state === 'playing') this.pauseGame();
    });
    this.resize();
    this.showMenu();
  }

  private focusGame(): void {
    const active = document.activeElement as HTMLElement | null;
    if (active && active !== this.canvas && typeof active.blur === 'function') {
      active.blur();
    }
    window.focus();
    this.canvas.focus({ preventScroll: true });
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
    this.car.setVehicle('sedan');
    this.car.autopilot = true;
    this.cam.cinematic = true;
    this.cam.setMode(0);
    this.traffic.setMode('none', this.car.physics.s);
    this.ui.showMenu();
  }

  private startDriving(mode: TrafficMode, kind: VehicleKind): void {
    this.audio.init();
    this.audio.setVolume(this.settings.volume);
    this.audio.resume();
    this.car.setVehicle(kind);
    this.audio.setEngine(VEHICLES[kind].engine);
    this.car.reset(this.car.physics.s);
    this.skid.clear();
    this.traffic.setMode(mode, this.car.physics.s, this.settings.trafficDensity);
    this.car.autopilot = false;
    this.cam.cinematic = false;
    this.state = 'playing';
    this.input.enabled = true;
    this.last = performance.now();
    this.ui.hideMenus();
    this.focusGame();
  }

  private pauseGame(): void {
    if (this.state !== 'playing') return;
    this.state = 'paused';
    this.input.enabled = false;
    this.input.clear();
    this.audio.suspend();
    this.ui.showPause();
  }

  private resume(): void {
    if (this.state !== 'paused') return;
    this.state = 'playing';
    this.input.enabled = true;
    this.audio.resume();
    this.ui.hideMenus();
    this.focusGame();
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
    this.skid.breakAll();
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
      if (commit) this.reconfigure(false);
    }
    if (key === 'volume') this.audio.setVolume(s.volume);
    if (key === 'timeSpeed' || key === 'weather' || key === 'weatherIntensity') this.applyTimeWeather();
    if (key === 'trafficDensity') this.traffic.setDensity(s.trafficDensity, this.car.physics.s);
    if (key === 'fov') this.cam.baseFov = s.fov;
    if (key === 'touchControls') this.ui.syncTouchControls();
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
    this.syncLampPool(p.dynamicLampLights);
    this.atmo.setRenderDistance(s.renderDistance);
    this.aircraft.setMax(p.maxAircraft);
    if (full) this.atmo.configure(p.ringSegments, p.clouds, p.rainDrops, s.renderDistance);
    this.resize();
  }

  private syncLampPool(count: number): void {
    this.lighting.setLampPoolSize(count);
    while (this.nearestLamps.length < count) {
      this.nearestLamps.push({ x: 0, y: 0, z: 0, distSq: 1e9 });
    }
    if (this.nearestLamps.length > count) {
      this.nearestLamps.length = count;
    }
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
    this.time += dt;

    const running = this.state !== 'paused';
    const p = this.car.physics;
    if (running) {
      this.input.update();
      this.car.update(dt, this.input, this.weather.wet, this.headlightLevel());
      if (p.needsReset) {
        this.car.reset(p.s);
        this.skid.breakAll();
      }
      if (this.state === 'playing') this.tod.update(dt);
      this.weather.update(dt);
      this.world.update(p.s, 1);
      this.world.setWetness(this.weather.wet);
      this.world.vegetation.setNight(this.tod.state.night, this.headlightLevel());
      this.updateTraffic(dt);
      this.skid.update(dt, p.wheelX, p.wheelZ, p.wheelH, this.car.skid, 0.13);
    }
    this.car.syncModel(this.time);
    this.cam.update(running ? dt : 0, this.car);

    const sinY = Math.sin(p.yaw), cosY = Math.cos(p.yaw);
    this.vel.set(sinY * p.vLong + cosY * p.vLat, 0, cosY * p.vLong - sinY * p.vLat);
    this.atmo.update(running ? dt : 0, this.tod, this.weather, this.vel, p.bodyY);
    this.aircraft.update(running ? dt : 0, this.camera.position, this.settings.renderDistance, true);
    this.lightTarget.set(p.x, p.bodyY, p.z);
    const headLvl = this.headlightLevel();
    this.lighting.update(this.tod.state, this.atmo.env, this.lightTarget);
    this.lighting.setHeadlights(headLvl);
    this.world.chunks.nearestLamps(p.x, p.z, sinY, cosY, this.nearestLamps);
    this.lighting.updateDynamic(this.nearestLamps, this.traffic.nearestLights, headLvl);
    this.car.model.blob.visible = this.settings.shadows === 0;

    if (this.state !== 'paused') {
      this.audio.update(dt, {
        speed: p.speed, rpm: p.rpm, redline: p.cfg.redline,
        gear: p.gear, shifts: p.shifts, shiftTimer: p.shiftTimer,
        throttle: this.car.throttleValue, slip: p.slip,
        onRoad: p.onRoad, rain: this.weather.rain, cloud: this.weather.cloud,
        night: this.tod.state.night, day: this.tod.state.day,
        nos: p.nosBoost, nosActive: p.nosActive, impact: p.impact,
        horn: this.input.horn, blinkerLit: this.car.blinkerLit,
      });
    }

    this.hudTimer += dt;
    if (this.hudTimer > 0.05) {
      this.hudTimer = 0;
      const info = this.renderer.info.render;
      const bearing = (Math.atan2(sinY, -cosY) * 180) / Math.PI;
      const compass = COMPASS[Math.round(((bearing + 360) % 360) / 45) % 8];
      this.ui.updateHud({
        speed: p.speed * 3.6,
        distance: p.distance,
        clock: this.tod.clock(),
        weather: this.weather.label(),
        gear: p.gear < 0 ? 'R' : p.speed < 0.3 ? 'N' : String(p.gear),
        camera: CAM_NAMES[this.cam.mode],
        compass: compass + ' ' + Math.round((bearing + 360) % 360) + '°',
        nos: p.nos,
        nosActive: p.nosActive,
        blinkLeft: this.car.blinkLeftLit,
        blinkRight: this.car.blinkRightLit,
        stats: 'FPS ' + this.fps.fps.toFixed(0) + '  (' + this.fps.frameMs.toFixed(1) + ' ms)\n' +
          'Draw calls ' + info.calls + '  Tris ' + info.triangles + '\n' +
          'Chunks ' + this.world.chunks.activeCount + '  Scale ' + this.adaptScale.toFixed(2) + '\n' +
          'Geo ' + this.renderer.info.memory.geometries + '  Tex ' + this.renderer.info.memory.textures,
      });
    }
    this.renderer.render(this.scene, this.camera);
  }

  private updateTraffic(dt: number): void {
    const p = this.car.physics;
    const cfg = p.cfg;
    const hit = this.traffic.update(dt, {
      s: p.s, u: p.u, yaw: p.yaw, speed: p.vLong, halfLen: cfg.halfLength, halfWidth: cfg.halfWidth,
    }, this.tod.state.night);
    if (hit && this.state === 'playing') {
      // push the player out along the road Minimum Translation Vector and bleed off speed
      this.world.road.eval(p.s, this.rp);
      const nx = -this.rp.tz, nz = this.rp.tx;
      p.x += this.rp.tx * hit.pushS + nx * hit.pushU;
      p.z += this.rp.tz * hit.pushS + nz * hit.pushU;
        if (hit.lateral) {
          p.vLong *= 0.88;
          p.vLat = p.vLat * 0.35 - hit.side * 1.6;
          p.yawRate += -hit.side * 0.35;
        } else {
        p.vLong *= 0.52;
        p.vLat += -hit.side * 2.0;
      }
      p.impact = Math.max(p.impact, clamp(Math.abs(hit.closing) / 12, 0.35, 1));
    }
  }

  private headlightLevel(): number {
    const s = this.tod.state;
    return clamp(s.night + 0.5 * (1 - s.day) + 0.5 * this.weather.rain * (1 - s.day * 0.5) + 0.4 * this.weather.fog, 0, 1);
  }
}
