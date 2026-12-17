/**
 * Personal ranges for the Health Monitor.
 * Each range is the mean ± 1 sample standard deviation of scored readings
 * from the previous 30 days. The day on screen is not part of its own baseline.
 * The public API has no live heart-rate stream, so this never invents one.
 */
import { pageRecords } from "./map-metrics";
import { asNumber, asString, isRecord } from "./parse";
import type { HealthDay, HealthReading, HealthReport, HealthStatus } from "./types";

const DAY_MS = 24 * 60 * 60 * 1000;
const WINDOW_MS = 30 * DAY_MS;
const MIN_SAMPLES = 4;

interface MetricSpec {
  key: HealthReading["key"];
  label: string;
  unit: string;
  digits: number;
  field: string;
  source: "recovery" | "sleep";
}

const METRICS: MetricSpec[] = [
  { key: "rhr", label: "Resting HR", unit: "bpm", digits: 0, field: "resting_heart_rate", source: "recovery" },
  { key: "hrv", label: "HRV", unit: "ms", digits: 1, field: "hrv_rmssd_milli", source: "recovery" },
  { key: "spo2", label: "SpO2", unit: "%", digits: 1, field: "spo2_percentage", source: "recovery" },
  { key: "skinTemp", label: "Skin temp", unit: "°C", digits: 1, field: "skin_temp_celsius", source: "recovery" },
  { key: "respiratory", label: "Respiratory rate", unit: "rpm", digits: 1, field: "respiratory_rate", source: "sleep" },
];

interface RecoveryPoint {
  at: number;
  iso: string | null;
  state: string | null;
  sleepId: string | null;
  cycleId: string | null;
  score: Record<string, unknown> | null;
}

interface SleepPoint {
  at: number;
  id: string | null;
  nap: boolean;
  state: string | null;
  score: Record<string, unknown> | null;
}

export interface PersonalRange {
  mean: number;
  low: number;
  high: number;
}

/** Mean ± 1 sample standard deviation. Needs a handful of days before it means anything. */
export function rangeFromSamples(values: number[]): PersonalRange | null {
  const samples = values.filter((value) => Number.isFinite(value));
  if (samples.length < MIN_SAMPLES) return null;
  const mean = samples.reduce((sum, value) => sum + value, 0) / samples.length;
  const variance = samples.reduce((sum, value) => sum + (value - mean) ** 2, 0) / (samples.length - 1);
  const sd = Math.sqrt(variance);
  return { mean, low: mean - sd, high: mean + sd };
}

export function isInsideRange(value: number, range: PersonalRange): boolean {
  return value >= range.low && value <= range.high;
}

/** Where to paint the normal band and the current dot. The band is the middle of a ± 2 SD track. */
export function rangeMarker(value: number, low: number, high: number): { bandLeft: number; bandWidth: number; marker: number } {
  const span = high - low;
  const pad = span > 0 ? span : Math.max(Math.abs(low) * 0.02, 1);
  const domainLow = low - pad;
  const domain = high + pad - domainLow;
  const percent = (point: number) => Math.min(100, Math.max(0, ((point - domainLow) / domain) * 100));
  const bandLeft = percent(low);
  const bandRight = percent(high);
  return { bandLeft, bandWidth: Math.max(0, bandRight - bandLeft), marker: percent(value) };
}

export function emptyHealth(): HealthReport {
  return buildHealthReport({ recoveries: [], sleeps: [] });
}

/** A scored month with one reading outside the skin-temp range, for Demo Mode. */
export function demoHealth(asOf: string): HealthReport {
  const end = Date.parse(asOf);
  const anchor = Number.isFinite(end) ? end : Date.parse("2026-12-15T07:30:00.000Z");
  const rhr = [48, 50, 47, 49, 51, 48, 50, 49];
  const hrv = [62, 70, 66, 58, 64, 61, 68, 64];
  const spo2 = [96.2, 97.1, 96.8, 95.9, 96.4, 97, 96.5, 96.4];
  const temp = [34.1, 34.2, 34, 34.3, 34.1, 34.2, 34, 33.4];
  const resp = [15.2, 14.8, 15, 14.6, 15.1, 14.9, 15, 14.8];
  const recoveries = rhr.map((heart, index) => {
    const at = new Date(anchor - (rhr.length - 1 - index) * DAY_MS).toISOString();
    return {
      created_at: at,
      sleep_id: `demo-sleep-${index}`,
      score_state: "SCORED",
      score: {
        resting_heart_rate: heart,
        hrv_rmssd_milli: hrv[index],
        spo2_percentage: spo2[index],
        skin_temp_celsius: temp[index],
      },
    };
  });
  const sleeps = resp.map((rate, index) => ({
    id: `demo-sleep-${index}`,
    end: recoveries[index]?.created_at,
    nap: false,
    score_state: "SCORED",
    score: { respiratory_rate: rate },
  }));
  const current = recoveries[recoveries.length - 1];
  return buildHealthReport({
    currentCycle: { records: [{ id: "demo-cycle" }] },
    currentRecovery: { records: [{ ...current, cycle_id: "demo-cycle" }] },
    recoveries: recoveries.map((record, index) => ({
      ...record,
      cycle_id: index === recoveries.length - 1 ? "demo-cycle" : `demo-old-${index}`,
    })),
    sleeps,
  });
}

export function buildHealthReport(input: {
  /** Latest cycle from /v2/cycle?limit=1. Its id picks the recovery the main card uses. */
  currentCycle?: unknown;
  /** Latest recovery page from /v2/recovery?limit=1. The first record is the card's recovery. */
  currentRecovery?: unknown;
  recoveries: unknown;
  sleeps: unknown;
}): HealthReport {
  const history = asRecords(input.recoveries)
    .map(readRecovery)
    .filter((point): point is RecoveryPoint => point != null);
  const currentPage = asRecords(input.currentRecovery)
    .map(readRecovery)
    .filter((point): point is RecoveryPoint => point != null);
  const chosen = selectCurrent(input.currentCycle, currentPage, history);
  const sleeps = asRecords(input.sleeps)
    .map(readSleep)
    .filter((point): point is SleepPoint => point != null);
  const matched = chosen ? sleeps.find((sleep) => sleep.id != null && sleep.id === chosen.sleepId) ?? null : null;
  const earliest = chosen && chosen.at > 0 ? chosen.at - WINDOW_MS : 0;
  const readings = METRICS.map((metric) => readingFor(metric, chosen, matched, history, sleeps, earliest));
  const judged = readings.filter((reading) => reading.status === "in-range" || reading.status === "out-of-range");
  const inRange = judged.filter((reading) => reading.status === "in-range").length;
  return {
    asOf: chosen?.state === "SCORED" ? chosen.iso : null,
    pending: chosen?.state === "PENDING_SCORE",
    readings,
    days: healthDays(history, sleeps),
    inRange,
    judged: judged.length,
    summary: healthSummary(readings, inRange, judged.length),
  };
}

/** Newest scored recovery first. Respiratory rate is the sleep behind that recovery, not a guess. */
function healthDays(recoveries: RecoveryPoint[], sleeps: SleepPoint[]): HealthDay[] {
  return recoveries
    .filter((point) => point.state === "SCORED" && point.at > 0)
    .sort((a, b) => b.at - a.at)
    .slice(0, 14)
    .map((point) => {
      const sleep = point.sleepId ? sleeps.find((item) => item.id === point.sleepId && !item.nap) ?? null : null;
      const fromRecovery = scoreNumber(point.score, "respiratory_rate");
      const fromSleep = sleep?.state === "SCORED" ? scoreNumber(sleep.score, "respiratory_rate") : null;
      return {
        at: point.iso,
        respiratoryRate: fromRecovery ?? fromSleep,
        spo2: scoreNumber(point.score, "spo2_percentage"),
        skinTempC: scoreNumber(point.score, "skin_temp_celsius"),
      };
    });
}

/** The main card's recovery, not whichever history row has the newest timestamp. */
function selectCurrent(cycle: unknown, currentPage: RecoveryPoint[], history: RecoveryPoint[]): RecoveryPoint | null {
  const cycleId = idText(asRecords(cycle)[0]?.id);
  if (cycleId) {
    const match = [...currentPage, ...history].find((point) => point.cycleId === cycleId);
    if (match) return match;
  }
  return currentPage[0] ?? null;
}

function healthSummary(readings: HealthReading[], inRange: number, judged: number): string {
  const head = judged > 0 ? `${inRange}/${judged} in range` : "Not enough history yet";
  const missing = readings.filter((reading) => reading.status === "unavailable").map((reading) => reading.label);
  return missing.length > 0 ? `${head}, ${missing.join(", ")} unavailable` : head;
}

function readingFor(
  metric: MetricSpec,
  chosen: RecoveryPoint | null,
  matched: SleepPoint | null,
  recoveries: RecoveryPoint[],
  sleeps: SleepPoint[],
  earliest: number,
): HealthReading {
  const value = metric.source === "sleep" ? scoreNumber(matched?.score ?? null, metric.field) : scoreNumber(chosen?.score ?? null, metric.field);
  const history =
    metric.source === "sleep"
      ? sleeps
          .filter((sleep) => (matched == null || sleep.id !== matched.id) && !sleep.nap && sleep.state === "SCORED" && sleep.at >= earliest && (chosen == null || chosen.at === 0 || sleep.at <= chosen.at))
          .map((sleep) => scoreNumber(sleep.score, metric.field))
      : recoveries
          .filter((point) => !sameRecovery(point, chosen) && point.state === "SCORED" && point.at >= earliest && (chosen == null || chosen.at === 0 || point.at <= chosen.at))
          .map((point) => scoreNumber(point.score, metric.field));
  const range = rangeFromSamples(history.filter((item): item is number => item != null));
  return {
    key: metric.key,
    label: metric.label,
    unit: metric.unit,
    digits: metric.digits,
    value,
    low: range?.low ?? null,
    high: range?.high ?? null,
    status: statusFor(value, range),
  };
}

function statusFor(value: number | null, range: PersonalRange | null): HealthStatus {
  if (value == null) return "unavailable";
  if (!range) return "learning";
  return isInsideRange(value, range) ? "in-range" : "out-of-range";
}

function readRecovery(record: Record<string, unknown>): RecoveryPoint | null {
  const state = typeof record.score_state === "string" ? record.score_state : null;
  if (state === "UNSCORABLE") return null;
  const iso = asString(record.created_at) ?? asString(record.updated_at);
  const parsed = iso ? Date.parse(iso) : 0;
  return {
    at: Number.isFinite(parsed) ? parsed : 0,
    iso,
    state,
    sleepId: idText(record.sleep_id),
    cycleId: idText(record.cycle_id),
    score: isRecord(record.score) ? record.score : null,
  };
}

function readSleep(record: Record<string, unknown>): SleepPoint | null {
  const state = typeof record.score_state === "string" ? record.score_state : null;
  if (state === "UNSCORABLE") return null;
  const iso = asString(record.end) ?? asString(record.created_at) ?? asString(record.start);
  const at = iso ? Date.parse(iso) : 0;
  return {
    at: Number.isFinite(at) ? at : 0,
    id: idText(record.id),
    nap: record.nap === true,
    state,
    score: isRecord(record.score) ? record.score : null,
  };
}

function sameRecovery(point: RecoveryPoint, chosen: RecoveryPoint | null): boolean {
  if (!chosen) return false;
  if (point === chosen) return true;
  if (chosen.cycleId && point.cycleId === chosen.cycleId) return true;
  return chosen.sleepId != null && point.sleepId === chosen.sleepId;
}

function scoreNumber(score: Record<string, unknown> | null, field: string): number | null {
  return asNumber(score?.[field]);
}

function asRecords(payload: unknown): Record<string, unknown>[] {
  if (Array.isArray(payload)) return payload.filter(isRecord).slice(0, 60);
  return pageRecords(payload);
}

function idText(value: unknown): string | null {
  if (typeof value === "number" && Number.isFinite(value)) return String(Math.trunc(value));
  return asString(value);
}
