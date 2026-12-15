import { DEFAULT_REFRESH_MINUTES, MAX_OPACITY, MIN_OPACITY, WINDOW_MIN_HEIGHT, WINDOW_MIN_WIDTH, isAllowedInterval } from "./constants";
import { asNumber, asString, isRecord } from "./parse";
import type { CachedMetrics, Metrics } from "./types";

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
  clientId: string;
  /** 20–100. How solid the window background is. Text and rings stay fully opaque. */
  opacity: number;
  sawTrayHint: boolean;
  cache: CachedMetrics | null;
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
    clientId: "",
    opacity: 100,
    sawTrayHint: false,
    cache: null,
  };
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
    clientId: cleanClientId(input.clientId),
    opacity: clampOpacity(input.opacity),
    sawTrayHint: input.sawTrayHint === true,
    cache: parseCachedMetrics(input.cache),
  };
}
