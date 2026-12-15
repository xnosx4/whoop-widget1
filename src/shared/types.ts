export type RecoveryZone = "green" | "yellow" | "red" | "unknown";

export type DataSource = "demo" | "live" | "cache";

export type DashboardStatus = "ready" | "loading" | "error" | "offline" | "pending";

/** Numbers parsed from WHOOP, before they are formatted for the widget. */
export interface Metrics {
  profileName: string | null;
  recovery: number | null;
  strain: number | null;
  sleepPerformance: number | null;
  sleepDurationMs: number | null;
  hrvMs: number | null;
  restingHeartRate: number | null;
  respiratoryRate: number | null;
  calories: number | null;
  calibrating: boolean;
  pending: boolean;
  /** Steps in the current physiological cycle. Null when WHOOP has no step data. */
  steps: number | null;
}

export interface DashboardModel extends Metrics {
  recoveryZone: RecoveryZone;
  source: DataSource;
  status: DashboardStatus;
  errorMessage: string | null;
  updatedAt: string | null;
}

export interface CachedMetrics {
  updatedAt: string;
  metrics: Metrics;
}

export interface AppState {
  dashboard: DashboardModel;
  alwaysOnTop: boolean;
  aboveFullscreen: boolean;
  showOnScreensaver: boolean;
  showOnLockScreen: boolean;
  everyDesktop: boolean;
  demoMode: boolean;
  refreshIntervalMinutes: number;
  connected: boolean;
  secretSaved: boolean;
  clientId: string;
  redirectUri: string;
  connectionError: string | null;
  busy: boolean;
}

export interface TokenSet {
  accessToken: string;
  refreshToken: string;
  expiresAt: number;
  scope: string;
  tokenType: string;
}
