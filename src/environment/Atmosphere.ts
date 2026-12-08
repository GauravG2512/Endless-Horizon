import * as THREE from 'three';
import { TimeOfDay } from './TimeOfDay';
import { WeatherManager } from './WeatherManager';
import { EnvState, makeEnv } from './LightingManager';
import { clamp, lerp, smoothstep, TAU } from '../utils/math';
import { fbm2, ridged2 } from '../utils/noise';
import { mulberry32 } from '../utils/rng';
import { colorize, mergeGeometries } from '../utils/geo';

const SKY_VERT = [
  'varying vec3 vDir;',
  'void main(){',
  '  vDir = position;',
  '  vec4 clip = projectionMatrix * modelViewMatrix * vec4(position, 1.0);',
  '  gl_Position = clip.xyww;',
  '}',
].join('\n');

const SKY_FRAG = [
  'uniform vec3 uTop; uniform vec3 uHorizon; uniform vec3 uSunDir; uniform vec3 uSunColor; uniform float uGlow;',
  'varying vec3 vDir;',
  'void main(){',
  '  vec3 d = normalize(vDir);',
  '  float t = pow(clamp(d.y, 0.0, 1.0), 0.55);',
  '  vec3 col = mix(uHorizon, uTop, t);',
  '  float sd = max(dot(d, uSunDir), 0.0);',
  '  col += uSunColor * (pow(sd, 8.0) * 0.22 + smoothstep(0.9993, 0.99985, sd) * 2.4 + pow(sd, 260.0) * 0.5) * uGlow;',
  '  col += uSunColor * pow(sd, 3.0) * exp(-abs(d.y) * 7.0) * 0.35 * uGlow;',
  '  gl_FragColor = vec4(col, 1.0);',
  '  #include <tonemapping_fragment>',
  '  #include <colorspace_fragment>',
  '}',
].join('\n');

const RAIN_VERT = [
  'attribute float aEnd; attribute vec3 aSeed;',
  'uniform float uTime; uniform vec3 uCam; uniform vec3 uVel; uniform vec2 uBox; uniform float uFall; uniform float uLen;',
  'varying float vA;',
  'void main(){',
  '  vec3 p;',
  '  p.x = uCam.x + (mod(aSeed.x * uBox.x - uCam.x, uBox.x) - uBox.x * 0.5);',
  '  p.z = uCam.z + (mod(aSeed.z * uBox.x - uCam.z, uBox.x) - uBox.x * 0.5);',
  '  float fall = uTime * uFall * (0.85 + 0.3 * aSeed.y);',
  '  p.y = uCam.y - 4.0 + mod(aSeed.y * uBox.y - fall, uBox.y);',
  '  vec3 vrel = vec3(0.0, -uFall, 0.0) - uVel;',
  '  if (aEnd > 0.5) p -= normalize(vrel) * uLen;',
  '  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);',
  '  vA = 1.0 - aEnd * 0.8;',
  '}',
].join('\n');

const RAIN_FRAG = [
  'uniform float uOpacity; varying float vA;',
  'void main(){ gl_FragColor = vec4(0.75, 0.82, 0.92, 0.38 * vA * uOpacity); }',
].join('\n');

const NIGHT_AMB = new THREE.Color(0x3a4c82);

function desat(c: THREE.Color, amt: number, mul: number): void {
  const l = (0.299 * c.r + 0.587 * c.g + 0.114 * c.b) * mul;
  c.r = lerp(c.r * mul, l, amt);
  c.g = lerp(c.g * mul, l, amt);
  c.b = lerp(c.b * mul, l, amt);
}

class MountainRing {
  readonly mesh: THREE.Mesh;
  private pos: Float32Array;
  private lastX = 1e9;
  private lastZ = 1e9;
  constructor(private segs: number, color: number, private tall: number, private seed: number) {
    const cols = segs + 1;
    this.pos = new Float32Array(cols * 3 * 3);
    const idx: number[] = [];
    for (let i = 0; i < segs; i++) {
      for (let r = 0; r < 2; r++) {
        const a = r * cols + i, b = a + 1, c = (r + 1) * cols + i, d = c + 1;
        idx.push(a, c, b, b, c, d);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    g.setIndex(idx);
    this.mesh = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ color, flatShading: true, side: THREE.DoubleSide }));
    this.mesh.frustumCulled = false;
    this.update(0, 0, true);
  }
  update(cx: number, cz: number, force = false): void {
    if (!force && Math.abs(cx - this.lastX) < 25 && Math.abs(cz - this.lastZ) < 25) return;
    this.lastX = cx;
    this.lastZ = cz;
    const R = 1000;
    const cols = this.segs + 1;
    for (let i = 0; i < cols; i++) {
      const a = ((i % this.segs) / this.segs) * TAU;
      const ex = Math.cos(a), ez = Math.sin(a);
      const wx = cx + ex * R, wz = cz + ez * R;
      const n = fbm2(wx * 0.0011, wz * 0.0011, 3, this.seed) * 0.5 + 0.5;
      const rr = ridged2(wx * 0.0016, wz * 0.0016, 3, this.seed + 9);
      const h = (40 + 170 * n * n + 70 * rr) * this.tall;
      const rows = [[R, -450], [R * 0.995, h * 0.35], [R * 0.985, h]];
      for (let r = 0; r < 3; r++) {
        const o = (r * cols + i) * 3;
        this.pos[o] = ex * rows[r][0];
        this.pos[o + 1] = rows[r][1];
        this.pos[o + 2] = ez * rows[r][0];
      }
    }
    this.mesh.geometry.attributes.position.needsUpdate = true;
  }
}

/** Sky dome, stars, moon, mountains, clouds and rain. Also produces the final weather-adjusted EnvState. */
export class Atmosphere {
  readonly env: EnvState = makeEnv();
  readonly group = new THREE.Group();
  private skyMat: THREE.ShaderMaterial;
  private dome: THREE.Mesh;
  private stars: THREE.Points;
  private moon: THREE.Sprite;
  private rings: MountainRing[] = [];
  private clouds!: THREE.InstancedMesh;
  private cloudMat: THREE.MeshLambertMaterial;
  private cloudGeo: THREE.BufferGeometry;
  private cloudBase: { x: number; z: number; y: number; s: number; sy: number }[] = [];
  private rain!: THREE.LineSegments;
  private rainMat: THREE.ShaderMaterial;
  private rainTime = 0;
  private renderDistance = 800;
  private ringY = 0;
  private drops = 700;
  private _m = new THREE.Matrix4();
  private _p = new THREE.Vector3();
  private _s = new THREE.Vector3();
  private _q = new THREE.Quaternion();
  private _sky = new THREE.Color();

  constructor(private scene: THREE.Scene, private camera: THREE.PerspectiveCamera, ringSegments: number, cloudCount: number, rainDrops: number) {
    scene.fog = new THREE.Fog(0xffffff, 100, 1000);
    this.skyMat = new THREE.ShaderMaterial({
      uniforms: {
        uTop: { value: new THREE.Color() }, uHorizon: { value: new THREE.Color() },
        uSunDir: { value: new THREE.Vector3(0, 1, 0) }, uSunColor: { value: new THREE.Color() }, uGlow: { value: 1 },
      },
      vertexShader: SKY_VERT, fragmentShader: SKY_FRAG, depthWrite: false, side: THREE.DoubleSide, fog: false,
    });
    this.dome = new THREE.Mesh(new THREE.SphereGeometry(1, 24, 12), this.skyMat);
    this.dome.frustumCulled = false;
    this.dome.renderOrder = 100;
    scene.add(this.dome);

    const rng = mulberry32(4242);
    const sp = new Float32Array(700 * 3);
    for (let i = 0; i < 700; i++) {
      const u = rng() * 2 - 1;
      const a = rng() * TAU;
      const r = Math.sqrt(1 - u * u);
      sp[i * 3] = r * Math.cos(a);
      sp[i * 3 + 1] = Math.abs(u) * 0.95 + 0.05;
      sp[i * 3 + 2] = r * Math.sin(a);
    }
    const sg = new THREE.BufferGeometry();
    sg.setAttribute('position', new THREE.BufferAttribute(sp, 3));
    this.stars = new THREE.Points(sg, new THREE.PointsMaterial({
      size: 1.7, sizeAttenuation: false, color: 0xffffff, transparent: true, opacity: 0, depthWrite: false, fog: false,
    }));
    this.stars.frustumCulled = false;
    scene.add(this.stars);

    const mc = document.createElement('canvas');
    mc.width = mc.height = 128;
    const g = mc.getContext('2d')!;
    const glow = g.createRadialGradient(64, 64, 10, 64, 64, 64);
    glow.addColorStop(0, 'rgba(220,230,255,0.45)');
    glow.addColorStop(1, 'rgba(220,230,255,0)');
    g.fillStyle = glow;
    g.fillRect(0, 0, 128, 128);
    g.fillStyle = '#eef1f7';
    g.beginPath();
    g.arc(64, 64, 22, 0, TAU);
    g.fill();
    g.fillStyle = 'rgba(150,160,180,0.35)';
    g.beginPath(); g.arc(56, 58, 6, 0, TAU); g.arc(72, 70, 4, 0, TAU); g.fill();
    this.moon = new THREE.Sprite(new THREE.SpriteMaterial({
      map: new THREE.CanvasTexture(mc), transparent: true, depthWrite: false, fog: false, opacity: 0,
    }));
    scene.add(this.moon);

    this.cloudGeo = mergeGeometries([
      colorize(new THREE.IcosahedronGeometry(1, 1).scale(1.3, 0.55, 1).translate(0, 0, 0), 0xffffff),
      colorize(new THREE.IcosahedronGeometry(0.8, 1).scale(1.2, 0.55, 0.9).translate(1.5, -0.1, 0.3), 0xffffff),
      colorize(new THREE.IcosahedronGeometry(0.75, 1).scale(1.2, 0.5, 0.9).translate(-1.4, -0.1, -0.2), 0xffffff),
      colorize(new THREE.IcosahedronGeometry(0.7, 1).scale(1.1, 0.6, 0.9).translate(0.4, 0.3, -0.7), 0xffffff),
    ]);
    this.cloudMat = new THREE.MeshLambertMaterial({ color: 0xffffff, vertexColors: true, flatShading: true });
    this.rainMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 }, uCam: { value: new THREE.Vector3() }, uVel: { value: new THREE.Vector3() },
        uBox: { value: new THREE.Vector2(30, 16) }, uFall: { value: 16 }, uLen: { value: 0.35 }, uOpacity: { value: 0 },
      },
      vertexShader: RAIN_VERT, fragmentShader: RAIN_FRAG, transparent: true, depthWrite: false, fog: false,
    });
    this.configure(ringSegments, cloudCount, rainDrops, 800);
  }

  /** (Re)build quality-dependent pieces. */
  configure(ringSegments: number, cloudCount: number, rainDrops: number, renderDistance: number): void {
    this.renderDistance = renderDistance;
    for (const r of this.rings) {
      this.scene.remove(r.mesh);
      r.mesh.geometry.dispose();
      (r.mesh.material as THREE.Material).dispose();
    }
    this.rings = [new MountainRing(ringSegments, 0x6f8296, 1, 3), new MountainRing(ringSegments, 0x8496a8, 1.5, 17)];
    for (const r of this.rings) this.scene.add(r.mesh);

    if (this.clouds) {
      this.scene.remove(this.clouds);
      this.clouds.dispose();
    }
    this.clouds = new THREE.InstancedMesh(this.cloudGeo, this.cloudMat, cloudCount);
    this.clouds.frustumCulled = false;
    this.clouds.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.scene.add(this.clouds);
    const rng = mulberry32(99);
    this.cloudBase = [];
    for (let i = 0; i < cloudCount; i++) {
      this.cloudBase.push({ x: rng() * 2 - 1, z: rng() * 2 - 1, y: 210 + rng() * 140, s: 45 + rng() * 55, sy: 0.7 + rng() * 0.6 });
    }

    if (this.rain) {
      this.scene.remove(this.rain);
      this.rain.geometry.dispose();
    }
    this.drops = rainDrops;
    const pos = new Float32Array(rainDrops * 2 * 3);
    const end = new Float32Array(rainDrops * 2);
    const seed = new Float32Array(rainDrops * 2 * 3);
    const rng2 = mulberry32(7);
    for (let i = 0; i < rainDrops; i++) {
      const a = rng2(), b = rng2(), c = rng2();
      for (let k = 0; k < 2; k++) {
        end[i * 2 + k] = k;
        seed[(i * 2 + k) * 3] = a;
        seed[(i * 2 + k) * 3 + 1] = b;
        seed[(i * 2 + k) * 3 + 2] = c;
      }
    }
    const rg = new THREE.BufferGeometry();
    rg.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    rg.setAttribute('aEnd', new THREE.BufferAttribute(end, 1));
    rg.setAttribute('aSeed', new THREE.BufferAttribute(seed, 3));
    this.rain = new THREE.LineSegments(rg, this.rainMat);
    this.rain.frustumCulled = false;
    this.rain.renderOrder = 5;
    this.scene.add(this.rain);
  }

  setRenderDistance(rd: number): void {
    this.renderDistance = rd;
  }

  update(dt: number, tod: TimeOfDay, weather: WeatherManager, carVel: THREE.Vector3, groundY: number): void {
    const s = tod.state;
    const e = this.env;
    const cl = weather.cloud, fg = weather.fog, rn = weather.rain;
    const cam = this.camera;
    const rd = this.renderDistance;

    // --- final palette (time of day + weather)
    e.zenith.copy(s.zenith);
    desat(e.zenith, clamp(cl * 0.55 + fg * 0.5 + rn * 0.25, 0, 0.85), 1 - 0.35 * cl - 0.15 * rn);
    e.horizon.copy(s.horizon);
    desat(e.horizon, clamp(cl * 0.4 + fg * 0.7 + rn * 0.3, 0, 0.9), 1 - 0.1 * cl);
    e.sunColor.copy(s.sunColor);
    e.sunI = s.sunI * (1 - 0.72 * cl) * (1 - 0.25 * rn) * (1 - 0.4 * fg);
    e.hemiI = s.hemiI * (1 + 0.25 * cl);
    e.moonI = s.moonI * (1 - 0.6 * cl);
    e.glow = s.glow * (1 - 0.85 * cl) * (1 - fg);
    e.hemiSky.copy(e.zenith).lerp(e.horizon, 0.35).lerp(NIGHT_AMB, s.night * 0.8);
    e.hemiGround.setHex(0x55603c).multiplyScalar(0.3 + 0.6 * s.day);
    const fogW = Math.max(fg, rn * 0.5, cl * 0.2);
    e.fogFar = rd * lerp(0.95, 0.3, fogW);
    e.fogNear = e.fogFar * lerp(0.28, 0.03, fg);

    const fog = this.scene.fog as THREE.Fog;
    fog.color.copy(e.horizon);
    fog.near = e.fogNear;
    fog.far = e.fogFar;
    cam.far = rd * 1.15;

    // --- sky
    const u = this.skyMat.uniforms;
    (u.uTop.value as THREE.Color).copy(e.zenith);
    (u.uHorizon.value as THREE.Color).copy(e.horizon);
    (u.uSunDir.value as THREE.Vector3).copy(s.sunDir);
    (u.uSunColor.value as THREE.Color).copy(e.sunColor);
    u.uGlow.value = e.glow;
    this.dome.position.copy(cam.position);

    // --- stars / moon
    const starVis = s.night * (1 - cl * 0.95) * (1 - fg) * (1 - rn);
    (this.stars.material as THREE.PointsMaterial).opacity = starVis;
    this.stars.visible = starVis > 0.01;
    this.stars.position.copy(cam.position);
    this.stars.scale.setScalar(rd * 0.9);
    this.stars.rotation.y = tod.hours * 0.26;
    const mop = s.night * (1 - cl * 0.8) * (1 - fg);
    (this.moon.material as THREE.SpriteMaterial).opacity = mop;
    this.moon.visible = mop > 0.01;
    this._p.copy(s.moonDir).multiplyScalar(rd * 0.95).add(cam.position);
    this.moon.position.copy(this._p);
    this.moon.scale.setScalar(rd * 0.18);

    // --- mountains follow the camera
    this.ringY = this.ringY === 0 ? cam.position.y : lerp(this.ringY, cam.position.y, 1 - Math.exp(-0.8 * dt));
    const ringScale = [0.78, 0.9];
    for (let i = 0; i < this.rings.length; i++) {
      const r = this.rings[i];
      r.update(cam.position.x, cam.position.z);
      r.mesh.position.set(cam.position.x, this.ringY - 10, cam.position.z);
      r.mesh.scale.set((rd * ringScale[i]) / 1000, 1, (rd * ringScale[i]) / 1000);
    }

    // --- clouds (world-fixed, drifting, wrapped around the camera)
    const W = Math.min(rd * 0.85, 1100) * 2;
    const drift = this.rainTime * 2.5;
    const vis = Math.max(1, Math.round(this.cloudBase.length * lerp(0.2, 1, cl)));
    const sizeK = lerp(0.8, 1.5, cl);
    for (let i = 0; i < vis; i++) {
      const c = this.cloudBase[i];
      let dx = ((c.x * W + drift - cam.position.x) % W + W) % W - W / 2;
      let dz = ((c.z * W - cam.position.z) % W + W) % W - W / 2;
      const edge = clamp((1 - Math.max(Math.abs(dx), Math.abs(dz)) / (W / 2)) * 5, 0, 1);
      const sc = c.s * sizeK * edge + 0.001;
      this._p.set(cam.position.x + dx, cam.position.y + c.y, cam.position.z + dz);
      this._s.set(sc, sc * c.sy, sc);
      this._m.compose(this._p, this._q, this._s);
      this.clouds.setMatrixAt(i, this._m);
    }
    this.clouds.count = vis;
    this.clouds.instanceMatrix.needsUpdate = true;
    const dayL = 0.25 + 0.75 * s.day;
    this._sky.setRGB(1, 1, 1);
    desat(this._sky, clamp(cl * 0.5 + rn * 0.3, 0, 0.8), 1 - 0.25 * rn);
    this.cloudMat.color.copy(this._sky);
    this.cloudMat.emissive.setRGB(0.3 * s.day * dayL, 0.32 * s.day * dayL, 0.36 * s.day * dayL);

    // --- rain
    this.rainTime += dt;
    const ru = this.rainMat.uniforms;
    ru.uTime.value = this.rainTime;
    (ru.uCam.value as THREE.Vector3).copy(cam.position);
    (ru.uVel.value as THREE.Vector3).copy(carVel);
    ru.uOpacity.value = clamp(rn * 1.4, 0, 1);
    const n = Math.floor(this.drops * clamp(rn * 1.2, 0, 1));
    this.rain.geometry.setDrawRange(0, n * 2);
    this.rain.visible = n > 0;
  }

  dispose(): void {
    this.skyMat.dispose();
    this.dome.geometry.dispose();
    this.stars.geometry.dispose();
    this.cloudGeo.dispose();
    this.cloudMat.dispose();
    this.rainMat.dispose();
    for (const r of this.rings) r.mesh.geometry.dispose();
  }
}
