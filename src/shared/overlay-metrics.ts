import { recoveryZone, roundRecovery } from "./recovery";
import type { RecoveryZone } from "./types";

export const OVERLAY_LOCK_SHORTCUT = "CommandOrControl+Shift+L";
export const OVERLAY_LOCK_HINT = "Hover the widget to unlock, or press Ctrl+Shift+L";

/** Click-through is only active while the widget is locked and the pointer is off the unlock chip. */
export function overlayIgnoresMouse(locked: boolean, pointerOverUnlock: boolean): boolean {
  return locked && !pointerOverUnlock;
}

export interface OverlayWorkArea {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Saved width and height are ignored. Only the position is kept, clamped on screen. */
export function overlayOrigin(
  savedX: number | null,
  savedY: number | null,
  work: OverlayWorkArea,
  size: { width: number; height: number },
): { x: number; y: number } {
  const x = savedX ?? work.x + work.width - size.width - 24;
  const y = savedY ?? work.y + 24;
  const maxX = work.x + Math.max(0, work.width - size.width);
  const maxY = work.y + Math.max(0, work.height - size.height);
  return {
    x: Math.round(Math.min(Math.max(x, work.x), maxX)),
    y: Math.round(Math.min(Math.max(y, work.y), maxY)),
  };
}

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
