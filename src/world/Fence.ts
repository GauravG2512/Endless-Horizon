import { ROAD_EDGE } from './RoadGenerator';

/** The continuous roadside barrier wall: inner face (distance from road centre) used for collision. */
export const BARRIER_INNER = ROAD_EDGE + 0.28;

/** Decorative outer guard rails were replaced by the continuous barrier mesh. */
export const FENCE_U = ROAD_EDGE + 1.1;
export function hasFence(_seed: number, _s: number, _side: number): boolean {
  return false;
}
