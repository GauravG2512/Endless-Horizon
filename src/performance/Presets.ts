import type { WorldConfig } from '../world/types';

export type Quality = 'potato' | 'low' | 'medium';

export interface QualityPreset {
  label: string;
  maxHeight: number;
  renderDistance: number;
  vegetation: number;
  shadows: 0 | 1 | 2;
  rows: number;
  lateralExtent: number;
  vegChunks: number;
  hiLodChunks: number;
  grassChunks: number;
  rainDrops: number;
  clouds: number;
  ringSegments: number;
  antialias: boolean;
}

export const PRESETS: Record<Quality, QualityPreset> = {
  potato: {
    label: 'Potato', maxHeight: 720, renderDistance: 500, vegetation: 0.12, shadows: 0,
    rows: 8, lateralExtent: 120, vegChunks: 3, hiLodChunks: 1, grassChunks: 1,
    rainDrops: 300, clouds: 8, ringSegments: 48, antialias: false,
  },
  low: {
    label: 'Low', maxHeight: 720, renderDistance: 800, vegetation: 0.45, shadows: 0,
    rows: 12, lateralExtent: 170, vegChunks: 5, hiLodChunks: 2, grassChunks: 2,
    rainDrops: 700, clouds: 14, ringSegments: 72, antialias: false,
  },
  medium: {
    label: 'Medium', maxHeight: 1080, renderDistance: 1200, vegetation: 0.85, shadows: 1,
    rows: 16, lateralExtent: 220, vegChunks: 8, hiLodChunks: 3, grassChunks: 3,
    rainDrops: 1500, clouds: 24, ringSegments: 96, antialias: true,
  },
};

export const CHUNK_LENGTH = 96;

export function buildWorldConfig(renderDistance: number, vegetation: number, shadows: number, p: QualityPreset): WorldConfig {
  const L = CHUNK_LENGTH;
  const ahead = Math.ceil(renderDistance / L) + 1;
  return {
    chunkLength: L,
    rows: p.rows,
    lateralExtent: p.lateralExtent,
    renderDistance,
    ahead,
    behind: 2,
    vegDensity: vegetation,
    vegChunks: Math.min(p.vegChunks, ahead),
    hiLodChunks: p.hiLodChunks,
    grassChunks: p.grassChunks,
    shadows: shadows > 0,
  };
}
