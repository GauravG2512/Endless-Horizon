import { Features } from './Features';
import * as THREE from 'three';
import { RoadGenerator, RoadPoint, makeRoadPoint, ROAD_EDGE } from './RoadGenerator';
import { TerrainGenerator } from './TerrainGenerator';
import { VegetationGenerator } from './VegetationGenerator';
import { ChunkManager } from './ChunkManager';
import { GroundSample, GroundSampler, WorldConfig } from './types';
import { lerp } from '../utils/math';
import { hasFence } from './Fence';

function makeRoadTexture(maxAniso: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const g = c.getContext('2d')!;
  g.fillStyle = '#585b60';
  g.fillRect(0, 0, 256, 256);
  g.fillStyle = '#686a6e';
  g.fillRect(0, 0, 24, 256);
  g.fillRect(232, 0, 24, 256);
  for (let i = 0; i < 5200; i++) {
    const x = Math.random() * 256;
    const y = Math.random() * 256;
    const v = 40 + Math.floor(Math.random() * 34);
    g.fillStyle = 'rgba(' + v + ',' + v + ',' + (v + 2) + ',0.35)';
    g.fillRect(x, y, 1.5, 1.5);
  }
  // solid white edge lines
  g.fillStyle = '#d9d9d2';
  g.fillRect(21.5, 0, 2.6, 256);
  g.fillRect(231.9, 0, 2.6, 256);
  // dashed lane dividers (3 m dash / 9 m gap)
  g.fillRect(74.7, 0, 2.6, 64);
  g.fillRect(178.7, 0, 2.6, 64);
  // double yellow centre line
  g.fillStyle = '#e4c860';
  g.fillRect(122.6, 0, 2.6, 256);
  g.fillRect(130.8, 0, 2.6, 256);
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.min(8, maxAniso);
  return tex;
}

export class World implements GroundSampler {
  readonly group = new THREE.Group();
  readonly road: RoadGenerator;
  readonly terrain: TerrainGenerator;
  readonly vegetation: VegetationGenerator;
  readonly features: Features;
  readonly waterMat: THREE.MeshPhongMaterial;
  readonly chunks: ChunkManager;
  readonly terrainMat: THREE.MeshLambertMaterial;
  readonly roadMat: THREE.MeshPhongMaterial;
  readonly barrierMat: THREE.MeshStandardMaterial;
  private cfg: WorldConfig;
  private su = { s: 0, u: 0 };
  private rp: RoadPoint = makeRoadPoint();

  constructor(scene: THREE.Scene, private seed: number, cfg: WorldConfig, maxAniso: number) {
    this.cfg = cfg;
    this.road = new RoadGenerator(seed);
    this.terrain = new TerrainGenerator(seed);
    this.features = new Features(seed, this.road);
    this.waterMat = new THREE.MeshPhongMaterial({
      color: 0x2f6f8f, transparent: true, opacity: 0.8, shininess: 110, specular: 0x9fb2c0, depthWrite: false, flatShading: true,
    });
    this.vegetation = new VegetationGenerator(this.terrain, seed, this.features);
    this.terrainMat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
    this.roadMat = new THREE.MeshPhongMaterial({
      map: makeRoadTexture(maxAniso), color: 0xffffff, specular: 0x1a1a1a, shininess: 24,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    });
    this.barrierMat = new THREE.MeshStandardMaterial({
      color: 0x788087, emissive: 0x111416, metalness: 0.35, roughness: 0.55, side: THREE.DoubleSide,
    });
    this.chunks = new ChunkManager(this.group, this.road, this.terrain, this.vegetation, this.terrainMat, this.roadMat, this.barrierMat, this.features, this.waterMat, cfg);
    this.group.add(this.vegetation.group);
    scene.add(this.group);
  }

  sample(x: number, z: number, hint: number, out: GroundSample): void {
    this.road.project(x, z, hint, this.su, this.rp);
    const u = this.su.u;
    const d = Math.abs(u);
    out.s = this.su.s;
    out.u = u;
    out.y = this.rp.y + (d > ROAD_EDGE ? this.terrain.offset(x, z, d, this.cfg.lateralExtent) : 0);
    out.onRoad = d < ROAD_EDGE;
    out.tx = this.rp.tx;
    out.tz = this.rp.tz;
  }

  fence(s: number, side: number): boolean {
    return hasFence(this.seed, s, side);
  }

  update(playerS: number, maxBuild = 1): void {
    this.chunks.update(playerS, maxBuild);
  }

  warmup(playerS: number): void {
    this.chunks.warmup(playerS);
  }

  reconfigure(cfg: WorldConfig, playerS: number): void {
    this.cfg = cfg;
    this.chunks.reconfigure(cfg);
    this.chunks.warmup(playerS);
  }

  setWetness(w: number): void {
    this.roadMat.color.setScalar(lerp(1, 0.55, w));
    this.roadMat.specular.setScalar(lerp(0.1, 0.55, w));
    this.roadMat.shininess = lerp(24, 110, w);
    this.terrainMat.color.setScalar(lerp(1, 0.8, w));
    this.vegetation.setWetness(w);
  }

  setReceiveShadows(on: boolean): void {
    this.group.traverse((o) => { if ((o as THREE.Mesh).isMesh) o.receiveShadow = on; });
  }

  dispose(): void {
    this.chunks.dispose();
    this.vegetation.dispose();
    this.terrainMat.dispose();
    this.roadMat.map?.dispose();
    this.roadMat.dispose();
    this.waterMat.dispose();
    this.barrierMat.dispose();
  }
}
