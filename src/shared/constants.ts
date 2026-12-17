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
export const WINDOW_WIDTH = 380;
export const WINDOW_HEIGHT = 680;
export const WINDOW_MIN_WIDTH = 320;
export const WINDOW_MIN_HEIGHT = 520;
/** Dashboard area under the header and above the footer at the default window size. */
export const DESIGN_DASHBOARD_HEIGHT = 550;
/** Fixed DIP size of the mini widget. It is not resizable. */
export const OVERLAY_WIDTH = 340;
export const OVERLAY_HEIGHT = 84;
export const OVERLAY_MIN_WIDTH = OVERLAY_WIDTH;
export const OVERLAY_MIN_HEIGHT = OVERLAY_HEIGHT;
export const MINI_WIDGET_NAME = "Mini widget";
export const BPM_POPOUT_NAME = "BPM pop-out";
export const STRAIN_POPOUT_NAME = "Strain pop-out";
export const STEPS_POPOUT_NAME = "Steps pop-out";
/** Fixed DIP size of each single-metric pop-out. It is not resizable. */
export const POPOUT_WIDTH = 112;
export const POPOUT_HEIGHT = 112;
export const DEFAULT_OVERLAY_SHORTCUT = "CommandOrControl+Shift+H";
/** Shown in Demo Mode so the heart-rate tile and overlay can be previewed without a strap. */
export const DEMO_LIVE_BPM = 162;
export const USER_AGENT = "WHOOPWidget/1.3";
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
