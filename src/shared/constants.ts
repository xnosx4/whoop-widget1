/** Scopes sent during sign-in. Recovery, cycles, sleep, and profile fill the widget.
 *  Workout and body measurement are requested as well so the grant matches a full read-only connection.
 */
export const WHOOP_SCOPES = [
  "read:recovery",
  "read:cycles",
  "read:sleep",
  "read:workout",
  "read:profile",
  "read:body_measurement",
  "offline",
] as const;

export const REDIRECT_URI = "http://localhost:8765/callback";
/** Store packages cannot accept a browser connection on localhost. This redirect is registered on the package instead. */
export const STORE_PROTOCOL = "strapstats";
export const STORE_REDIRECT_URI = "strapstats://oauth/callback";
export const CALLBACK_PORT = 8765;
export const CALLBACK_PATH = "/callback";
export const AUTH_URL = "https://api.prod.whoop.com/oauth/oauth2/auth";
export const TOKEN_URL = "https://api.prod.whoop.com/oauth/oauth2/token";
export const API_BASE = "https://api.prod.whoop.com/developer";
export const DEFAULT_REFRESH_MINUTES = 15;
export const STATE_LENGTH = 8;
/**
 * Windows Widgets Board medium card at 100% scaling.
 * The Adaptive Cards widget host draws `.widget-medium-card` 304px tall.
 * The card is 300px wide inside the host's 302px border-box frame.
 * Microsoft also asks for the medium picker image at 300×304.
 */
export const WIDGET_CARD_WIDTH = 300;
export const WIDGET_CARD_HEIGHT = 304;
export const WINDOW_WIDTH = WIDGET_CARD_WIDTH;
export const WINDOW_HEIGHT = WIDGET_CARD_HEIGHT;
export const WINDOW_MIN_WIDTH = WIDGET_CARD_WIDTH;
export const WINDOW_MIN_HEIGHT = WIDGET_CARD_HEIGHT;
/** The full dashboard. Scale 1 matches this size, and a ring click grows the window to it. */
export const DASHBOARD_WIDTH = 380;
export const DASHBOARD_HEIGHT = 680;
/** At or above both sides, the three-ring card steps up to the full dashboard. */
export const DASHBOARD_BREAK_WIDTH = 360;
export const DASHBOARD_BREAK_HEIGHT = 520;
/** Window sizes this app used to open at. A save that still matches one was never resized. */
export const LEGACY_DEFAULT_WINDOWS = [
  { width: 380, height: 568 },
  { width: 380, height: 632 },
  { width: 380, height: 680 },
  { width: 380, height: 800 },
] as const;
export const OVERLAY_WIDTH = 220;
export const OVERLAY_HEIGHT = 156;
export const OVERLAY_MIN_WIDTH = 160;
export const OVERLAY_MIN_HEIGHT = 120;
export const DEFAULT_OVERLAY_SHORTCUT = "CommandOrControl+Shift+H";
/** Shown in Demo Mode so the heart-rate tile and overlay can be previewed without a strap. */
export const DEMO_LIVE_BPM = 162;
export const USER_AGENT = "WHOOPWidget/1.0";
/** Windows taskbar identity. Shortcuts and pinned icons must use this same id. */
export const APP_USER_MODEL_ID = "com.strapstats.app";
export const MIN_OPACITY = 20;
export const MAX_OPACITY = 100;
export const STRAIN_MAX = 21;
export const ALLOWED_INTERVALS = [5, 15, 30, 60] as const;

export type RefreshInterval = (typeof ALLOWED_INTERVALS)[number];

export function isAllowedInterval(value: number): value is RefreshInterval {
  return (ALLOWED_INTERVALS as readonly number[]).includes(value);
}
