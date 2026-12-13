export interface PresencePatch {
  aboveFullscreen?: boolean;
  showOnScreensaver?: boolean;
  showOnLockScreen?: boolean;
  everyDesktop?: boolean;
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
