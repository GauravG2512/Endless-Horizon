export interface WorldConfig {
  chunkLength: number;
  rows: number;
  colsPerSide: number;
  lateralExtent: number;
  renderDistance: number;
  ahead: number;
  behind: number;
  vegDensity: number;
  vegChunks: number;
  hiLodChunks: number;
  grassChunks: number;
  buildingChunks: number;
  shadows: boolean;
}

export interface GroundSample {
  y: number;
  s: number;
  u: number;
  onRoad: boolean;
  /** Road tangent (horizontal unit vector) at the sampled point. */
  tx: number;
  tz: number;
}

export interface GroundSampler {
  sample(x: number, z: number, hint: number, out: GroundSample): void;
  /** True if there is a guardrail on the given side (+1 left / -1 right) at road coordinate s. */
  fence(s: number, side: number): boolean;
}
