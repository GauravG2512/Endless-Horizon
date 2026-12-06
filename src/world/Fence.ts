import { vnoise1 } from '../utils/noise';

/** Where is there a guardrail? Shared by the vegetation (visuals) and vehicle physics (collision). */
export const FENCE_U = 6.7;
export const FENCE_THRESHOLD = -0.05;

/** side: +1 = left of travel, -1 = right. */
export function hasFence(seed: number, s: number, side: number): boolean {
  return vnoise1(s / 340, seed + (side > 0 ? 11 : 23)) >= FENCE_THRESHOLD;
}
