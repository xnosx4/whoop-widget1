import { DEFAULT_OVERLAY_SHORTCUT, DEFAULT_REFRESH_MINUTES, MAX_OPACITY, MIN_OPACITY, OVERLAY_MIN_HEIGHT, OVERLAY_MIN_WIDTH, WINDOW_MIN_HEIGHT, WINDOW_MIN_WIDTH, isAllowedInterval } from "./constants";
import type { AuthMode } from "./hosted";
import { asNumber, asString, isRecord } from "./parse";
import type { CachedMetrics, Metrics, TrendPoint, WorkoutReport, WorkoutZone } from "./types";

export { historyIsFresh } from "./trends";

export interface PersistedSettings {
  version: 1;
  windowX: number | null;
  windowY: number | null;
  windowWidth: number | null;
  windowHeight: number | null;
  windowMaximized: boolean;
  alwaysOnTop: boolean;
  aboveFullscreen: boolean;
  showOnScreensaver: boolean;
  showOnLockScreen: boolean;
  everyDesktop: boolean;
  refreshIntervalMinutes: number;
  demoMode: boolean;
  /** hosted uses the client id shipped with the app. own uses a client id saved on this PC. */
  authMode: AuthMode;
  clientId: string;
  /** 20–100. How solid the window background is. Text and rings stay fully opaque. */
  opacity: number;
  heartRateDeviceId: string | null;
  heartRateDeviceName: string | null;
  overlayEnabled: boolean;
  overlayX: number | null;
  overlayY: number | null;
  overlayWidth: number | null;
  overlayHeight: number | null;
  overlayOpacity: number;
  overlayClickThrough: boolean;
  overlayShortcut: string;
  overlayShowBpm: boolean;
  overlayShowRecovery: boolean;
  overlayShowSleep: boolean;
  /** Shown once, the first time the mini widget is locked. */
  sawOverlayLockHint: boolean;
  bpmPopoutEnabled: boolean;
  bpmPopoutX: number | null;
  bpmPopoutY: number | null;
  bpmPopoutOpacity: number;
  bpmPopoutPinned: boolean;
  sawBpmPopoutHint: boolean;
  strainPopoutEnabled: boolean;
  strainPopoutX: number | null;
  strainPopoutY: number | null;
  strainPopoutOpacity: number;
  strainPopoutPinned: boolean;
  sawStrainPopoutHint: boolean;
  stepsPopoutEnabled: boolean;
  stepsPopoutX: number | null;
  stepsPopoutY: number | null;
  stepsPopoutOpacity: number;
  stepsPopoutPinned: boolean;
  sawStepsPopoutHint: boolean;
  sawTrayHint: boolean;
  cache: CachedMetrics | null;
  /** Parsed 30-day history. Refreshed at most every few hours, not on every dashboard poll. */
  history: HistoryCache | null;
}

export interface HistoryCache {
  updatedAt: string;
  trends: TrendPoint[];
  workouts: WorkoutReport;
}

export function defaultSettings(): PersistedSettings {
  return {
    version: 1,
    windowX: null,
    windowY: null,
    windowWidth: null,
    windowHeight: null,
    windowMaximized: false,
    alwaysOnTop: false,
    aboveFullscreen: false,
    showOnScreensaver: false,
    showOnLockScreen: false,
    everyDesktop: false,
    refreshIntervalMinutes: DEFAULT_REFRESH_MINUTES,
    demoMode: true,
    authMode: "hosted",
    clientId: "",
    opacity: 100,
    heartRateDeviceId: null,
    heartRateDeviceName: null,
    overlayEnabled: false,
    overlayX: null,
    overlayY: null,
    overlayWidth: null,
    overlayHeight: null,
    overlayOpacity: 100,
    overlayClickThrough: false,
    overlayShortcut: DEFAULT_OVERLAY_SHORTCUT,
    overlayShowBpm: true,
    overlayShowRecovery: true,
    overlayShowSleep: true,
    sawOverlayLockHint: false,
    bpmPopoutEnabled: false,
    bpmPopoutX: null,
    bpmPopoutY: null,
    bpmPopoutOpacity: 100,
    bpmPopoutPinned: false,
    sawBpmPopoutHint: false,
    strainPopoutEnabled: false,
    strainPopoutX: null,
    strainPopoutY: null,
    strainPopoutOpacity: 100,
    strainPopoutPinned: false,
    sawStrainPopoutHint: false,
    stepsPopoutEnabled: false,
    stepsPopoutX: null,
    stepsPopoutY: null,
    stepsPopoutOpacity: 100,
    stepsPopoutPinned: false,
    sawStepsPopoutHint: false,
    sawTrayHint: false,
    cache: null,
    history: null,
  };
}

function heartRate(value: unknown): number | null {
  const bpm = asNumber(value);
  if (bpm == null || bpm < 1 || bpm > 250) return null;
  return Math.round(bpm);
}

export function normalizeShortcut(value: unknown): string {
  if (typeof value !== "string") return DEFAULT_OVERLAY_SHORTCUT;
  const cleaned = value.trim().replace(/\s+/g, "").slice(0, 60);
  if (!/^[A-Za-z0-9+]+$/.test(cleaned)) return DEFAULT_OVERLAY_SHORTCUT;
  if (!/(CommandOrControl|Command|Control|Ctrl|Alt|Shift)\+/.test(cleaned)) return DEFAULT_OVERLAY_SHORTCUT;
  return cleaned;
}

function deviceId(value: unknown): string | null {
  const text = asString(value);
  if (!text || text.length > 300) return null;
  return text;
}

function deviceName(value: unknown): string | null {
  const text = asString(value);
  if (!text) return null;
  return text.slice(0, 80);
}

function finiteSize(value: unknown, min: number): number | null {
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  const rounded = Math.round(value);
  if (rounded < min || rounded > 8000) return null;
  return rounded;
}

function finiteCoord(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  if (value < -10_000 || value > 100_000) return null;
  return Math.round(value);
}

function clampOpacity(value: unknown): number {
  const parsed = asNumber(value);
  if (parsed == null) return 100;
  return Math.min(MAX_OPACITY, Math.max(MIN_OPACITY, Math.round(parsed)));
}

function resolveAuthMode(input: Record<string, unknown>): AuthMode {
  if (input.authMode === "hosted" || input.authMode === "own") return input.authMode;
  if (cleanClientId(input.clientId).length > 0) return "own";
  return "hosted";
}

function cleanClientId(value: unknown): string {
  if (typeof value !== "string") return "";
  return value.trim().replace(/[\u0000-\u001F\u007F]/g, "").slice(0, 200);
}

function wholeCount(value: unknown): number | null {
  const count = asNumber(value);
  if (count == null || count < 0 || count > 1_000_000) return null;
  return Math.round(count);
}

function nullableNumber(value: unknown): number | null {
  if (value == null) return null;
  return asNumber(value);
}

function parseMetrics(value: unknown): Metrics | null {
  if (!isRecord(value)) return null;
  return {
    profileName: asString(value.profileName),
    recovery: nullableNumber(value.recovery),
    strain: nullableNumber(value.strain),
    sleepPerformance: nullableNumber(value.sleepPerformance),
    sleepDurationMs: nullableNumber(value.sleepDurationMs),
    hrvMs: nullableNumber(value.hrvMs),
    restingHeartRate: nullableNumber(value.restingHeartRate),
    respiratoryRate: nullableNumber(value.respiratoryRate),
    calories: nullableNumber(value.calories),
    calibrating: value.calibrating === true,
    pending: value.pending === true,
    steps: wholeCount(value.steps),
    sleepId: asString(value.sleepId),
    sleepStart: asString(value.sleepStart),
    sleepEnd: asString(value.sleepEnd),
    averageHeartRate: heartRate(value.averageHeartRate),
    maxHeartRate: heartRate(value.maxHeartRate),
  };
}

export function parseCachedMetrics(value: unknown): CachedMetrics | null {
  if (!isRecord(value) || typeof value.updatedAt !== "string") return null;
  if (Number.isNaN(Date.parse(value.updatedAt))) return null;
  const metrics = parseMetrics(value.metrics);
  if (!metrics) return null;
  return { updatedAt: value.updatedAt, metrics };
}

export function normalizeSettings(input: unknown): PersistedSettings {
  const defaults = defaultSettings();
  if (!isRecord(input)) return defaults;
  const interval = asNumber(input.refreshIntervalMinutes);
  return {
    version: 1,
    windowX: finiteCoord(input.windowX),
    windowY: finiteCoord(input.windowY),
    windowWidth: finiteSize(input.windowWidth, WINDOW_MIN_WIDTH),
    windowHeight: finiteSize(input.windowHeight, WINDOW_MIN_HEIGHT),
    windowMaximized: input.windowMaximized === true,
    alwaysOnTop: input.alwaysOnTop === true,
    aboveFullscreen: input.aboveFullscreen === true,
    showOnScreensaver: input.showOnScreensaver === true,
    showOnLockScreen: input.showOnLockScreen === true,
    everyDesktop: input.everyDesktop === true,
    refreshIntervalMinutes: interval != null && isAllowedInterval(interval) ? interval : defaults.refreshIntervalMinutes,
    demoMode: typeof input.demoMode === "boolean" ? input.demoMode : defaults.demoMode,
    authMode: resolveAuthMode(input),
    clientId: cleanClientId(input.clientId),
    opacity: clampOpacity(input.opacity),
    heartRateDeviceId: deviceId(input.heartRateDeviceId),
    heartRateDeviceName: deviceName(input.heartRateDeviceName),
    overlayEnabled: input.overlayEnabled === true,
    overlayX: finiteCoord(input.overlayX),
    overlayY: finiteCoord(input.overlayY),
    overlayWidth: finiteSize(input.overlayWidth, OVERLAY_MIN_WIDTH),
    overlayHeight: finiteSize(input.overlayHeight, OVERLAY_MIN_HEIGHT),
    overlayOpacity: clampOpacity(input.overlayOpacity),
    overlayClickThrough: input.overlayClickThrough === true,
    overlayShortcut: normalizeShortcut(input.overlayShortcut),
    overlayShowBpm: input.overlayShowBpm !== false,
    overlayShowRecovery: input.overlayShowRecovery !== false,
    overlayShowSleep: input.overlayShowSleep !== false,
    sawOverlayLockHint: input.sawOverlayLockHint === true,
    bpmPopoutEnabled: input.bpmPopoutEnabled === true,
    bpmPopoutX: finiteCoord(input.bpmPopoutX),
    bpmPopoutY: finiteCoord(input.bpmPopoutY),
    bpmPopoutOpacity: clampOpacity(input.bpmPopoutOpacity),
    bpmPopoutPinned: input.bpmPopoutPinned === true,
    sawBpmPopoutHint: input.sawBpmPopoutHint === true,
    strainPopoutEnabled: input.strainPopoutEnabled === true,
    strainPopoutX: finiteCoord(input.strainPopoutX),
    strainPopoutY: finiteCoord(input.strainPopoutY),
    strainPopoutOpacity: clampOpacity(input.strainPopoutOpacity),
    strainPopoutPinned: input.strainPopoutPinned === true,
    sawStrainPopoutHint: input.sawStrainPopoutHint === true,
    stepsPopoutEnabled: input.stepsPopoutEnabled === true,
    stepsPopoutX: finiteCoord(input.stepsPopoutX),
    stepsPopoutY: finiteCoord(input.stepsPopoutY),
    stepsPopoutOpacity: clampOpacity(input.stepsPopoutOpacity),
    stepsPopoutPinned: input.stepsPopoutPinned === true,
    sawStepsPopoutHint: input.sawStepsPopoutHint === true,
    sawTrayHint: input.sawTrayHint === true,
    cache: parseCachedMetrics(input.cache),
    history: parseHistory(input.history),
  };
}

function parseHistory(value: unknown): HistoryCache | null {
  if (!isRecord(value) || typeof value.updatedAt !== "string" || Number.isNaN(Date.parse(value.updatedAt))) return null;
  if (!Array.isArray(value.trends) || !isRecord(value.workouts)) return null;
  const trends = value.trends
    .map(parseTrendPoint)
    .filter((point): point is TrendPoint => point != null)
    .sort((a, b) => Date.parse(a.at) - Date.parse(b.at))
    .slice(-45);
  const workouts = parseWorkoutReport(value.workouts);
  return { updatedAt: value.updatedAt, trends, workouts };
}

function parseTrendPoint(value: unknown): TrendPoint | null {
  if (!isRecord(value) || typeof value.at !== "string" || Number.isNaN(Date.parse(value.at))) return null;
  return {
    at: value.at,
    recovery: nullableNumber(value.recovery),
    hrvMs: nullableNumber(value.hrvMs),
    restingHeartRate: nullableNumber(value.restingHeartRate),
    sleepPerformance: nullableNumber(value.sleepPerformance),
    sleepHoursMs: nullableNumber(value.sleepHoursMs),
  };
}

function parseWorkoutReport(value: Record<string, unknown>): WorkoutReport {
  const status = value.status === "ready" || value.status === "empty" || value.status === "missing-scope" || value.status === "error" ? value.status : "empty";
  const items = Array.isArray(value.items) ? value.items.slice(0, 25).flatMap((item) => {
    const parsed = parseWorkoutItem(item);
    return parsed ? [parsed] : [];
  }) : [];
  return {
    status,
    message: asString(value.message),
    updatedAt: typeof value.updatedAt === "string" ? value.updatedAt : null,
    items,
  };
}

function parseZone(value: unknown): WorkoutZone | null {
  if (!isRecord(value) || typeof value.label !== "string") return null;
  const key = value.key;
  if (key !== "z0" && key !== "z1" && key !== "z2" && key !== "z3" && key !== "z4" && key !== "z5") return null;
  return { key, label: value.label.slice(0, 20), durationMs: nullableNumber(value.durationMs) };
}

function parseWorkoutItem(value: unknown): WorkoutReport["items"][number] | null {
  if (!isRecord(value) || typeof value.id !== "string" || !value.id) return null;
  const zones = Array.isArray(value.zones) ? value.zones.slice(0, 6).flatMap((zone) => {
    const parsed = parseZone(zone);
    return parsed ? [parsed] : [];
  }) : [];
  return {
    id: value.id.slice(0, 80),
    sport: asString(value.sport),
    start: asString(value.start),
    durationMs: nullableNumber(value.durationMs),
    strain: nullableNumber(value.strain),
    averageHeartRate: nullableNumber(value.averageHeartRate),
    maxHeartRate: nullableNumber(value.maxHeartRate),
    calories: nullableNumber(value.calories),
    zones,
    pending: value.pending === true,
  };
}
