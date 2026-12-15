import { recoveryZone, roundRecovery } from "./recovery";
import type { RecoveryZone } from "./types";

export const OVERLAY_LOCK_SHORTCUT = "CommandOrControl+Shift+L";
export const OVERLAY_LOCK_HINT = "Hover the widget to unlock, or press Ctrl+Shift+L";

/** Nearest integer DIP whose device-pixel size is also an integer at this scale. */
export function snapDip(dip: number, scale: number): number {
  const safe = Number.isFinite(scale) && scale > 0 ? scale : 1;
  const device = Math.max(1, Math.round(dip * safe));
  return Math.max(1, Math.round(device / safe));
}

/** Which parts of the floating mini widget are shown. Missing flags stay on. */
export interface OverlayParts {
  showBpm: boolean;
  showRecovery: boolean;
  showSleep: boolean;
}

export interface OverlayStats {
  recovery: number | null;
  recoveryZone: RecoveryZone;
  sleep: number | null;
  showBpm: boolean;
  showRecovery: boolean;
  showSleep: boolean;
}

/** Recovery and sleep percents from the same dashboard numbers as the main card. */
export function overlayStats(input: {
  recovery: number | null;
  sleepPerformance: number | null;
  showBpm?: boolean;
  showRecovery?: boolean;
  showSleep?: boolean;
}): OverlayStats {
  return {
    recovery: roundRecovery(input.recovery),
    recoveryZone: recoveryZone(input.recovery),
    sleep: roundRecovery(input.sleepPerformance),
    showBpm: input.showBpm !== false,
    showRecovery: input.showRecovery !== false,
    showSleep: input.showSleep !== false,
  };
}
