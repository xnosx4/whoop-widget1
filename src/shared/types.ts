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
  sleepId: string | null;
  sleepStart: string | null;
  sleepEnd: string | null;
  /** Today's cycle score. Not a live strap reading. */
  averageHeartRate: number | null;
  maxHeartRate: number | null;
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

export interface SleepStage {
  key: "deep" | "rem" | "light" | "awake";
  label: string;
  durationMs: number | null;
  percent: number | null;
}

/** The night behind the recovery the main card shows. Wake time is for this view only. */
export interface SleepDetail {
  available: boolean;
  pending: boolean;
  nap: boolean;
  performance: number | null;
  hoursSleptMs: number | null;
  sleepNeededMs: number | null;
  stages: SleepStage[];
  efficiency: number | null;
  consistency: number | null;
  disturbances: number | null;
  cycles: number | null;
  inBedMs: number | null;
  bedtime: string | null;
  wake: string | null;
  restingHeartRate: number | null;
  hrvMs: number | null;
  respiratoryRate: number | null;
}

export type HealthStatus = "in-range" | "out-of-range" | "unavailable" | "learning";

export interface HealthReading {
  key: "rhr" | "hrv" | "spo2" | "skinTemp" | "respiratory";
  label: string;
  unit: string;
  /** Digits after the decimal point. */
  digits: number;
  value: number | null;
  low: number | null;
  high: number | null;
  status: HealthStatus;
}

/** One scored recovery: SpO2 and skin temp from that score, respiratory rate from its sleep. */
export interface HealthDay {
  at: string | null;
  respiratoryRate: number | null;
  spo2: number | null;
  skinTempC: number | null;
}

export interface HealthReport {
  /** When the latest scored recovery was recorded. */
  asOf: string | null;
  /** The newest recovery is still scoring. Values are the previous scored day. */
  pending: boolean;
  readings: HealthReading[];
  /** Newest scored recoveries first. Missing fields stay null. */
  days: HealthDay[];
  inRange: number;
  judged: number;
  /** For example "1/4 in range, SpO2 unavailable". */
  summary: string;
}

export interface TrendPoint {
  at: string;
  recovery: number | null;
  hrvMs: number | null;
  restingHeartRate: number | null;
  sleepPerformance: number | null;
  sleepHoursMs: number | null;
}

export interface WorkoutZone {
  key: "z0" | "z1" | "z2" | "z3" | "z4" | "z5";
  label: string;
  durationMs: number | null;
}

export interface WorkoutItem {
  id: string;
  sport: string | null;
  start: string | null;
  durationMs: number | null;
  strain: number | null;
  averageHeartRate: number | null;
  maxHeartRate: number | null;
  calories: number | null;
  zones: WorkoutZone[];
  pending: boolean;
}

export type WorkoutStatus = "ready" | "empty" | "missing-scope" | "error";

export interface WorkoutReport {
  status: WorkoutStatus;
  message: string | null;
  updatedAt: string | null;
  items: WorkoutItem[];
}

export interface AppState {
  dashboard: DashboardModel;
  health: HealthReport;
  sleep: SleepDetail;
  trends: TrendPoint[];
  trendsNote: string | null;
  workouts: WorkoutReport;
  alwaysOnTop: boolean;
  aboveFullscreen: boolean;
  showOnScreensaver: boolean;
  showOnLockScreen: boolean;
  everyDesktop: boolean;
  demoMode: boolean;
  refreshIntervalMinutes: number;
  connected: boolean;
  secretSaved: boolean;
  /** hosted is the built-in connection. own is a client id and secret saved on this PC. */
  authMode: "hosted" | "own";
  /** True when CLIENT_ID and WORKER_URL in hosted.ts are a real connection. */
  hostedReady: boolean;
  clientId: string;
  opacity: number;
  heartRateDeviceId: string | null;
  heartRateDeviceName: string | null;
  overlayEnabled: boolean;
  overlayOpacity: number;
  overlayClickThrough: boolean;
  overlayShortcut: string;
  overlayShowBpm: boolean;
  overlayShowRecovery: boolean;
  overlayShowSleep: boolean;
  bpmPopoutEnabled: boolean;
  bpmPopoutOpacity: number;
  bpmPopoutPinned: boolean;
  strainPopoutEnabled: boolean;
  strainPopoutOpacity: number;
  strainPopoutPinned: boolean;
  stepsPopoutEnabled: boolean;
  stepsPopoutOpacity: number;
  stepsPopoutPinned: boolean;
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
