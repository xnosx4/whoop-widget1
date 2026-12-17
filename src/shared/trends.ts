/**
 * 7-day and 30-day points from /v2/cycle, /v2/recovery, and /v2/activity/sleep.
 * A missing score stays null. Nothing here fills a gap with zero.
 */
import { hoursSleptMs } from "./sleep-detail";
import { asNumber, asString, isRecord } from "./parse";
import type { TrendPoint } from "./types";

export type { TrendPoint };

const DAY_MS = 24 * 60 * 60 * 1000;

export const HISTORY_TTL_MS = 6 * 60 * 60 * 1000;

export function historyIsFresh(updatedAt: string | null, nowMs: number): boolean {
  if (!updatedAt) return false;
  const then = Date.parse(updatedAt);
  if (Number.isNaN(then)) return false;
  const age = nowMs - then;
  return age >= 0 && age < HISTORY_TTL_MS;
}

export function withinDays(points: TrendPoint[], nowMs: number, days: 7 | 30): TrendPoint[] {
  const start = nowMs - days * DAY_MS;
  return points.filter((point) => {
    const at = Date.parse(point.at);
    return Number.isFinite(at) && at >= start && at <= nowMs + 60_000;
  });
}

interface RecoveryRow {
  cycleId: string | null;
  sleepId: string | null;
  at: string | null;
  state: string | null;
  recovery: number | null;
  hrvMs: number | null;
  restingHeartRate: number | null;
}

interface SleepRow {
  id: string | null;
  at: string | null;
  nap: boolean;
  state: string | null;
  performance: number | null;
  hoursMs: number | null;
}

interface CycleRow {
  id: string | null;
  at: string | null;
}

export function buildTrendPoints(input: { cycles: unknown; recoveries: unknown; sleeps: unknown }): TrendPoint[] {
  const recoveries = asRows(input.recoveries).map(readRecovery).filter((row): row is RecoveryRow => row != null);
  const sleeps = asRows(input.sleeps).map(readSleep).filter((row): row is SleepRow => row != null);
  const cycles = asRows(input.cycles).map(readCycle).filter((row): row is CycleRow => row != null);
  const sleepById = new Map<string, SleepRow>();
  for (const sleep of sleeps) {
    if (sleep.id) sleepById.set(sleep.id, sleep);
  }
  const recoveryByCycle = new Map<string, RecoveryRow>();
  for (const recovery of recoveries) {
    if (recovery.cycleId && !recoveryByCycle.has(recovery.cycleId)) recoveryByCycle.set(recovery.cycleId, recovery);
  }
  const usedRecovery = new Set<RecoveryRow>();
  const usedSleep = new Set<string>();
  const points: TrendPoint[] = [];

  for (const cycle of cycles) {
    const recovery = cycle.id ? recoveryByCycle.get(cycle.id) : undefined;
    if (recovery) usedRecovery.add(recovery);
    const sleep = recovery?.sleepId ? sleepById.get(recovery.sleepId) : undefined;
    if (sleep?.id) usedSleep.add(sleep.id);
    const point = toPoint(cycle.at ?? recovery?.at ?? null, recovery, sleep);
    if (point) points.push(point);
  }

  for (const recovery of recoveries) {
    if (usedRecovery.has(recovery)) continue;
    const sleep = recovery.sleepId ? sleepById.get(recovery.sleepId) : undefined;
    if (sleep?.id) usedSleep.add(sleep.id);
    const point = toPoint(recovery.at, recovery, sleep);
    if (point) points.push(point);
  }

  for (const sleep of sleeps) {
    if (!sleep.id || usedSleep.has(sleep.id) || sleep.nap || sleep.state !== "SCORED") continue;
    const point = toPoint(sleep.at, undefined, sleep);
    if (point) points.push(point);
  }

  points.sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  return points;
}

export interface ChartSpot {
  x: number;
  y: number;
}

export interface ChartModel {
  min: number | null;
  max: number | null;
  /** Null where that day has no score, so the line breaks instead of dropping to zero. */
  spots: Array<ChartSpot | null>;
}

export function chartModel(values: Array<number | null>, width = 100, height = 36): ChartModel {
  const known = values.filter((value): value is number => value != null && Number.isFinite(value));
  if (known.length === 0) return { min: null, max: null, spots: values.map(() => null) };
  const min = Math.min(...known);
  const max = Math.max(...known);
  const span = max - min || 1;
  const step = values.length <= 1 ? 0 : width / (values.length - 1);
  const spots = values.map((value, index) => {
    if (value == null || !Number.isFinite(value)) return null;
    return { x: index * step, y: height - ((value - min) / span) * (height - 4) - 2 };
  });
  return { min, max, spots };
}

export function demoTrendPoints(nowIso: string): TrendPoint[] {
  const end = Date.parse(nowIso);
  const anchor = Number.isFinite(end) ? end : Date.parse("2026-12-17T08:00:00.000Z");
  const recovery = [71, 64, 80, 58, 76, 69, 74, 62, 81, 55];
  const hrv = [58, 61, 70, 49, 66, 63, 68, 52, 72, 47];
  const rhr = [50, 51, 48, 54, 49, 50, 48, 53, 47, 55];
  const sleep = [86, 79, 91, 70, 88, 84, 90, 73, 92, null];
  const hours = [7.2, 6.6, 7.8, 5.9, 7.4, 7.1, 7.6, 6.1, 8.0, null];
  return recovery.map((score, index) => {
    const at = new Date(anchor - (recovery.length - 1 - index) * DAY_MS).toISOString();
    const slept = hours[index];
    return {
      at,
      recovery: score,
      hrvMs: hrv[index] ?? null,
      restingHeartRate: rhr[index] ?? null,
      sleepPerformance: sleep[index] ?? null,
      sleepHoursMs: slept == null ? null : Math.round(slept * 60 * 60_000),
    };
  });
}

function toPoint(at: string | null, recovery: RecoveryRow | undefined, sleep: SleepRow | undefined): TrendPoint | null {
  if (!at || Number.isNaN(Date.parse(at))) return null;
  const scoredRecovery = recovery?.state === "SCORED" ? recovery : null;
  const scoredSleep = sleep && !sleep.nap && sleep.state === "SCORED" ? sleep : null;
  const point: TrendPoint = {
    at,
    recovery: scoredRecovery?.recovery ?? null,
    hrvMs: scoredRecovery?.hrvMs ?? null,
    restingHeartRate: scoredRecovery?.restingHeartRate ?? null,
    sleepPerformance: scoredSleep?.performance ?? null,
    sleepHoursMs: scoredSleep?.hoursMs ?? null,
  };
  const any =
    point.recovery != null ||
    point.hrvMs != null ||
    point.restingHeartRate != null ||
    point.sleepPerformance != null ||
    point.sleepHoursMs != null;
  return any ? point : null;
}

function readRecovery(record: Record<string, unknown>): RecoveryRow | null {
  const state = typeof record.score_state === "string" ? record.score_state : null;
  if (state === "UNSCORABLE") return null;
  const score = isRecord(record.score) ? record.score : null;
  return {
    cycleId: idText(record.cycle_id),
    sleepId: idText(record.sleep_id),
    at: asString(record.created_at) ?? asString(record.updated_at),
    state,
    recovery: score ? asNumber(score.recovery_score) : null,
    hrvMs: score ? asNumber(score.hrv_rmssd_milli) : null,
    restingHeartRate: score ? asNumber(score.resting_heart_rate) : null,
  };
}

function readSleep(record: Record<string, unknown>): SleepRow | null {
  const state = typeof record.score_state === "string" ? record.score_state : null;
  if (state === "UNSCORABLE") return null;
  const score = isRecord(record.score) ? record.score : null;
  const summary = score && isRecord(score.stage_summary) ? score.stage_summary : null;
  return {
    id: idText(record.id),
    at: asString(record.end) ?? asString(record.start),
    nap: record.nap === true,
    state,
    performance: score ? asNumber(score.sleep_performance_percentage) : null,
    hoursMs: hoursSleptMs(summary),
  };
}

function readCycle(record: Record<string, unknown>): CycleRow | null {
  const state = typeof record.score_state === "string" ? record.score_state : null;
  if (state === "UNSCORABLE") return null;
  return {
    id: idText(record.id),
    at: asString(record.start) ?? asString(record.created_at),
  };
}

function asRows(payload: unknown): Record<string, unknown>[] {
  if (Array.isArray(payload)) return payload.filter(isRecord).slice(0, 200);
  if (!isRecord(payload)) return [];
  if (Array.isArray(payload.records)) return payload.records.filter(isRecord).slice(0, 200);
  return [];
}

function idText(value: unknown): string | null {
  if (typeof value === "number" && Number.isFinite(value)) return String(Math.trunc(value));
  return asString(value);
}
