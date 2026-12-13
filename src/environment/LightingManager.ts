import * as THREE from 'three';
import type { SkyState } from './TimeOfDay';
import type { NpcLightSample } from '../traffic/Traffic';
import { clamp, smoothstep } from '../utils/math';

export interface EnvState {
  zenith: THREE.Color;
  horizon: THREE.Color;
  sunColor: THREE.Color;
  hemiSky: THREE.Color;
  hemiGround: THREE.Color;
  sunI: number;
  hemiI: number;
  moonI: number;
  glow: number;
  fogNear: number;
  fogFar: number;
}

export interface LampSample {
  x: number;
  y: number;
  z: number;
  distSq: number;
}

export function makeEnv(): EnvState {
  return {
    zenith: new THREE.Color(), horizon: new THREE.Color(), sunColor: new THREE.Color(),
    hemiSky: new THREE.Color(), hemiGround: new THREE.Color(),
    sunI: 1, hemiI: 1, moonI: 0, glow: 1, fogNear: 100, fogFar: 1000,
  };
}

const _right = new THREE.Vector3();
const _up = new THREE.Vector3();
const _t = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);

export class LightingManager {
  readonly hemi = new THREE.HemisphereLight(0xffffff, 0x445533, 1);
  readonly sun = new THREE.DirectionalLight(0xffffff, 3);
  readonly moon = new THREE.DirectionalLight(0x9fb4ff, 0);
  readonly headlight: THREE.SpotLight;
  readonly lampSpot: THREE.SpotLight;
  readonly lampFills: THREE.PointLight[] = [];
  readonly npcLights: THREE.PointLight[] = [];
  private shadowQuality = -1;
  private shadowExtent = 40;

  constructor(private scene: THREE.Scene, bodyParent: THREE.Object3D) {
    scene.add(this.hemi, this.sun, this.sun.target, this.moon, this.moon.target);
    const sh = this.sun.shadow;
    sh.camera.near = 1;
    sh.camera.far = 260;
    sh.bias = -0.0004;
    sh.normalBias = 0.06;

    const spot = new THREE.SpotLight(0xfff0d0, 0, 110, 0.52, 0.5, 1.4);
    spot.position.set(0, 0.85, 2.0);
    spot.target.position.set(0, -0.4, 30);
    bodyParent.add(spot, spot.target);
    this.headlight = spot;

    // Primary overhead streetlamp spotlight (casts real moving car shadows as you pass each lamp)
    const lamp = new THREE.SpotLight(0xffcf87, 0, 48, 1.08, 0.65, 1.4);
    lamp.shadow.camera.near = 1.5;
    lamp.shadow.camera.far = 28;
    lamp.shadow.bias = -0.0012;
    lamp.shadow.normalBias = 0.04;
    lamp.shadow.mapSize.set(512, 512);
    scene.add(lamp, lamp.target);
    this.lampSpot = lamp;

    // Adjacent & upcoming streetlamp dynamic fill lights (configured per quality tier)
    this.setLampPoolSize(6);

    // Dynamic NPC headlights & brake lights
    for (let i = 0; i < 3; i++) {
      const p = new THREE.PointLight(0xffffff, 0, 42, 1.5);
      scene.add(p);
      this.npcLights.push(p);
    }
  }

  setLampPoolSize(count: number): void {
    const target = Math.max(0, Math.floor(count));
    while (this.lampFills.length < target) {
      const p = new THREE.PointLight(0xffcf87, 0, 46, 1.45);
      this.scene.add(p);
      this.lampFills.push(p);
    }
    while (this.lampFills.length > target) {
      const p = this.lampFills.pop()!;
      this.scene.remove(p);
      p.dispose();
    }
  }

  setShadowQuality(q: number): void {
    if (q === this.shadowQuality) return;
    this.shadowQuality = q;
    const sun = this.sun;
    sun.castShadow = q > 0;
    if (q > 0) {
      const size = q === 1 ? 1024 : 2048;
      this.shadowExtent = q === 1 ? 38 : 48;
      sun.shadow.mapSize.set(size, size);
      const c = sun.shadow.camera;
      c.left = -this.shadowExtent;
      c.right = this.shadowExtent;
      c.top = this.shadowExtent;
      c.bottom = -this.shadowExtent;
      c.updateProjectionMatrix();
      if (sun.shadow.map) {
        sun.shadow.map.dispose();
        sun.shadow.map = null as never;
      }
      const lSize = q === 1 ? 512 : 1024;
      this.lampSpot.shadow.mapSize.set(lSize, lSize);
      if (this.lampSpot.shadow.map) {
        this.lampSpot.shadow.map.dispose();
        this.lampSpot.shadow.map = null as never;
      }
    } else {
      this.lampSpot.castShadow = false;
    }
  }

  setHeadlights(f: number): void {
    this.headlight.intensity = 1650 * f;
  }

  /** Re-parent the headlight to a new vehicle body. */
  attachTo(body: THREE.Object3D): void {
    body.add(this.headlight, this.headlight.target);
  }

  /** Update dynamic streetlamp lights (with moving car shadow) and dynamic NPC vehicle lights. */
  updateDynamic(lamps: LampSample[], npc: NpcLightSample[], lampLevel: number): void {
    const lvl = clamp(lampLevel, 0, 1);
    const l0 = lamps[0];
    if (l0 && l0.distSq < 3600 && lvl > 0.03 && this.shadowQuality > 0) {
      const fade = 1 - smoothstep(25, 58, Math.sqrt(l0.distSq));
      this.lampSpot.position.set(l0.x, l0.y, l0.z);
      this.lampSpot.target.position.set(l0.x, l0.y - 8.2, l0.z);
      this.lampSpot.target.updateMatrixWorld();
      this.lampSpot.intensity = 300 * lvl * fade;
      // Enable real shadow casting from the nearest streetlamp when shadows are on
      this.lampSpot.castShadow = lvl * fade > 0.16;
    } else {
      this.lampSpot.intensity = 0;
      this.lampSpot.castShadow = false;
    }

    // Smooth Hermite distance falloff across all pooled fill lights so approaching lamps never pop
    const FADE_START = 52;
    const FADE_END = 95;
    const fadeEndSq = FADE_END * FADE_END;
    const baseIntensity = 130 * lvl;

    for (let i = 0; i < this.lampFills.length; i++) {
      const lp = lamps[i];
      const pl = this.lampFills[i];
      if (!lp || lp.distSq >= fadeEndSq || lvl <= 0.01) {
        pl.intensity = 0;
        continue;
      }
      const dist = Math.sqrt(lp.distSq);
      const t = clamp((FADE_END - dist) / (FADE_END - FADE_START), 0, 1);
      const fade = t * t * (3 - 2 * t);
      pl.position.set(lp.x, lp.y - 0.3, lp.z);
      pl.intensity = baseIntensity * fade;
    }

    for (let i = 0; i < this.npcLights.length; i++) {
      const src = npc[i];
      const pl = this.npcLights[i];
      if (src && src.intensity > 0.1 && src.distSq < 4200) {
        const fade = 1 - smoothstep(24, 62, Math.sqrt(src.distSq));
        pl.position.set(src.x, src.y, src.z);
        pl.color.setRGB(src.r, src.g, src.b);
        pl.intensity = src.intensity * fade * 3.2;
      } else {
        pl.intensity = 0;
      }
    }
  }

  update(sky: SkyState, env: EnvState, target: THREE.Vector3): void {
    this.hemi.color.copy(env.hemiSky);
    this.hemi.groundColor.copy(env.hemiGround);
    this.hemi.intensity = env.hemiI;
    this.sun.color.copy(env.sunColor);
    this.sun.intensity = env.sunI;
    this.moon.intensity = env.moonI;

    // Snap the shadow focus to texel increments to avoid shimmering while driving.
    _t.copy(target);
    if (this.sun.castShadow) {
      _right.crossVectors(UP, sky.sunDir).normalize();
      _up.crossVectors(sky.sunDir, _right).normalize();
      const texel = (this.shadowExtent * 2) / this.sun.shadow.mapSize.x;
      const r = Math.round(_t.dot(_right) / texel) * texel;
      const u = Math.round(_t.dot(_up) / texel) * texel;
      const d = _t.dot(sky.sunDir);
      _t.copy(_right).multiplyScalar(r).addScaledVector(_up, u).addScaledVector(sky.sunDir, d);
    }
    this.sun.target.position.copy(_t);
    this.sun.position.copy(_t).addScaledVector(sky.sunDir, 120);
    this.moon.target.position.copy(target);
    this.moon.position.copy(target).addScaledVector(sky.moonDir, 100);
    this.sun.target.updateMatrixWorld();
    this.moon.target.updateMatrixWorld();
  }
}
