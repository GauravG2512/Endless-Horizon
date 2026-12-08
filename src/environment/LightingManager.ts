import * as THREE from 'three';
import type { SkyState } from './TimeOfDay';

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
  private shadowQuality = -1;
  private shadowExtent = 40;

  constructor(private scene: THREE.Scene, bodyParent: THREE.Object3D) {
    scene.add(this.hemi, this.sun, this.sun.target, this.moon, this.moon.target);
    const sh = this.sun.shadow;
    sh.camera.near = 1;
    sh.camera.far = 260;
    sh.bias = -0.0004;
    sh.normalBias = 0.06;
    const spot = new THREE.SpotLight(0xfff0d0, 0, 90, 0.48, 0.55, 1.5);
    spot.position.set(0, 0.8, 2.0);
    spot.target.position.set(0, 0, 26);
    bodyParent.add(spot, spot.target);
    this.headlight = spot;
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
    }
  }

  setHeadlights(f: number): void {
    this.headlight.intensity = 1400 * f;
  }

  /** Re-parent the headlight to a new vehicle body. */
  attachTo(body: THREE.Object3D): void {
    body.add(this.headlight, this.headlight.target);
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
