import { DEFAULT_REFRESH_MINUTES, isAllowedInterval } from "./constants";
import { asNumber, asString, isRecord } from "./parse";
import type { CachedMetrics, Metrics } from "./types";

export interface PersistedSettings {
  version: 1;
  windowX: number | null;
  windowY: number | null;
  alwaysOnTop: boolean;
  aboveFullscreen: boolean;
  showOnScreensaver: boolean;
  showOnLockScreen: boolean;
  everyDesktop: boolean;
  refreshIntervalMinutes: number;
  demoMode: boolean;
  clientId: string;
  sawTrayHint: boolean;
  cache: CachedMetrics | null;
}

export function defaultSettings(): PersistedSettings {
  return {
    version: 1,
    windowX: null,
    windowY: null,
    alwaysOnTop: false,
    aboveFullscreen: false,
    showOnScreensaver: false,
    showOnLockScreen: false,
    everyDesktop: false,
    refreshIntervalMinutes: DEFAULT_REFRESH_MINUTES,
    demoMode: true,
    clientId: "",
    sawTrayHint: false,
    cache: null,
  };
}

function finiteCoord(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  if (value < -10_000 || value > 100_000) return null;
  return Math.round(value);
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
    alwaysOnTop: input.alwaysOnTop === true,
    aboveFullscreen: input.aboveFullscreen === true,
    showOnScreensaver: input.showOnScreensaver === true,
    showOnLockScreen: input.showOnLockScreen === true,
    everyDesktop: input.everyDesktop === true,
    refreshIntervalMinutes: interval != null && isAllowedInterval(interval) ? interval : defaults.refreshIntervalMinutes,
    demoMode: typeof input.demoMode === "boolean" ? input.demoMode : defaults.demoMode,
    clientId: cleanClientId(input.clientId),
    sawTrayHint: input.sawTrayHint === true,
    cache: parseCachedMetrics(input.cache),
  };
}
