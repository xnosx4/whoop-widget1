import type { RecoveryZone } from "./types";

/** Round to the integer the widget displays, clamped to 0–100. */
export function roundRecovery(score: number | null): number | null {
  if (score == null || !Number.isFinite(score)) return null;
  return Math.max(0, Math.min(100, Math.round(score)));
}

/**
 * Color follows the rounded score the widget shows.
 * Green is 67% and above, yellow is 34–66%, red is 33% and below.
 */
export function recoveryZone(score: number | null): RecoveryZone {
  const rounded = roundRecovery(score);
  if (rounded == null) return "unknown";
  if (rounded >= 67) return "green";
  if (rounded >= 34) return "yellow";
  return "red";
}
