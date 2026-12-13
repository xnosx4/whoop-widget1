export const SCREENSAVER_DELAYS = [0, 1, 5, 10, 30] as const;

export type ScreensaverDelay = (typeof SCREENSAVER_DELAYS)[number];

export interface PresencePatch {
  aboveFullscreen?: boolean;
  showOnScreensaver?: boolean;
  showOnLockScreen?: boolean;
  everyDesktop?: boolean;
  everyScreen?: boolean;
  screensaverMinutes?: number;
}

export function isScreensaverDelay(value: number): value is ScreensaverDelay {
  return (SCREENSAVER_DELAYS as readonly number[]).includes(value);
}

/** Z-order for the corner widget. Screensaver and fullscreen need the topmost band. */
export function presenceLevel(prefs: {
  alwaysOnTop: boolean;
  aboveFullscreen: boolean;
  showOnScreensaver: boolean;
}): { onTop: boolean; level: "floating" | "screen-saver" } {
  const above = prefs.aboveFullscreen || prefs.showOnScreensaver;
  return {
    onTop: prefs.alwaysOnTop || above,
    level: above ? "screen-saver" : "floating",
  };
}
