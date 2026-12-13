import type { WorldConfig } from '../world/types';

export type Quality = 'potato' | 'low' | 'medium' | 'high';

export interface QualityPreset {
  label: string;
  maxHeight: number;
  renderDistance: number;
  vegetation: number;
  shadows: 0 | 1 | 2;
  rows: number;
  colsPerSide: number;
  lateralExtent: number;
  vegChunks: number;
  hiLodChunks: number;
  grassChunks: number;
  buildingChunks: number;
  rainDrops: number;
  clouds: number;
  ringSegments: number;
  maxAircraft: number;
  dynamicLampLights: number;
  antialias: boolean;
}

export const PRESETS: Record<Quality, QualityPreset> = {
  potato: {
    label: 'Potato', maxHeight: 720, renderDistance: 500, vegetation: 0.12, shadows: 0,
    rows: 8, colsPerSide: 10, lateralExtent: 120, vegChunks: 3, hiLodChunks: 1, grassChunks: 1, buildingChunks: 4,
    rainDrops: 300, clouds: 8, ringSegments: 48, maxAircraft: 1, dynamicLampLights: 0, antialias: false,
  },
  low: {
    label: 'Low', maxHeight: 720, renderDistance: 800, vegetation: 0.45, shadows: 0,
    rows: 12, colsPerSide: 12, lateralExtent: 170, vegChunks: 5, hiLodChunks: 2, grassChunks: 2, buildingChunks: 7,
    rainDrops: 700, clouds: 14, ringSegments: 72, maxAircraft: 2, dynamicLampLights: 4, antialias: false,
  },
  medium: {
    label: 'Medium', maxHeight: 1080, renderDistance: 1200, vegetation: 0.85, shadows: 1,
    rows: 16, colsPerSide: 14, lateralExtent: 220, vegChunks: 8, hiLodChunks: 3, grassChunks: 3, buildingChunks: 11,
    rainDrops: 1500, clouds: 24, ringSegments: 96, maxAircraft: 2, dynamicLampLights: 6, antialias: true,
  },
  high: {
    label: 'High', maxHeight: 1440, renderDistance: 1800, vegetation: 1, shadows: 2,
    rows: 24, colsPerSide: 18, lateralExtent: 230, vegChunks: 12, hiLodChunks: 4, grassChunks: 5, buildingChunks: 17,
    rainDrops: 2600, clouds: 36, ringSegments: 128, maxAircraft: 3, dynamicLampLights: 6, antialias: true,
  },
};

export const QUALITY_ORDER: Quality[] = ['potato', 'low', 'medium', 'high'];

export const CHUNK_LENGTH = 96;

export function buildWorldConfig(renderDistance: number, vegetation: number, shadows: number, p: QualityPreset): WorldConfig {
  const L = CHUNK_LENGTH;
  const ahead = Math.ceil(renderDistance / L) + 1;
  return {
    chunkLength: L,
    rows: p.rows,
    colsPerSide: p.colsPerSide,
    lateralExtent: p.lateralExtent,
    renderDistance,
    ahead,
    behind: 2,
    vegDensity: vegetation,
    vegChunks: Math.min(p.vegChunks, ahead),
    hiLodChunks: p.hiLodChunks,
    grassChunks: p.grassChunks,
    buildingChunks: Math.min(p.buildingChunks, ahead),
    shadows: shadows > 0,
  };
}
