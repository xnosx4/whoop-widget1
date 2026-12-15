import { recoveryZone, roundRecovery } from "./recovery";
import type { RecoveryZone } from "./types";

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
