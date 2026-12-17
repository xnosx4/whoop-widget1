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

export const TREND_VIEW = { width: 100, height: 32 };
/** Keeps the first and last dots, including their stroke, inside the plot. */
export const TREND_INSET = 3.6;

/**
 * Places a tooltip in the trends view. Above the point when that stays clear of the
 * header and the date labels; otherwise beside the point, still above the dates.
 */
export function placeTrendTip(input: {
  spotCenter: number;
  spotLeft: number;
  spotRight: number;
  spotTop: number;
  spotBottom: number;
  tipWidth: number;
  tipHeight: number;
  viewLeft: number;
  viewRight: number;
  cardLeft: number;
  cardRight: number;
  headerBottom: number;
  datesTop: number;
  margin?: number;
}): { left: number; top: number; beside: boolean } {
  const margin = input.margin ?? 6;
  const minLeft = Math.max(input.viewLeft, input.cardLeft) + margin;
  const maxRight = Math.min(input.viewRight, input.cardRight) - margin;
  const maxLeft = Math.max(minLeft, maxRight - input.tipWidth);
  const clampLeft = (value: number) => Math.min(Math.max(value, minLeft), maxLeft);
  const aboveTop = input.spotTop - margin - input.tipHeight;
  const clearsHeader = aboveTop >= input.headerBottom + margin;
  const clearsDates = aboveTop + input.tipHeight <= input.datesTop - margin;
  if (clearsHeader && clearsDates) {
    return { left: clampLeft(input.spotCenter - input.tipWidth / 2), top: aboveTop, beside: false };
  }
  const roomLeft = input.spotLeft - margin - input.tipWidth - minLeft;
  const roomRight = maxRight - (input.spotRight + margin + input.tipWidth);
  const left = roomLeft >= roomRight
    ? clampLeft(input.spotLeft - margin - input.tipWidth)
    : clampLeft(input.spotRight + margin);
  const minTop = input.headerBottom + margin;
  const datesLimit = input.datesTop - margin - input.tipHeight;
  const centered = (input.spotTop + input.spotBottom) / 2 - input.tipHeight / 2;
  const top = datesLimit < minTop ? datesLimit : Math.min(Math.max(centered, minTop), datesLimit);
  return { left, top, beside: true };
}

export interface TrendSample {
  at: string;
  value: number | null;
}

export interface TrendDot {
  x: number;
  y: number;
  at: string;
  value: number;
  latest: boolean;
}

export interface TrendDraw {
  /** Two or more scored days are required before a line is drawn. */
  enough: boolean;
  latest: number | null;
  average: number | null;
  min: number | null;
  max: number | null;
  start: string | null;
  end: string | null;
  lines: string[];
  fills: string[];
  dots: TrendDot[];
  averageY: number | null;
}

/** Latest scored value, the mean of scored days, and the first and last dates in the window. */
export function summarizeTrend(samples: TrendSample[]): Pick<TrendDraw, "enough" | "latest" | "average" | "min" | "max" | "start" | "end"> {
  const known = samples.filter((sample) => sample.value != null && Number.isFinite(sample.value));
  const latest = [...known].reverse()[0]?.value ?? null;
  const average = known.length === 0 ? null : known.reduce((sum, sample) => sum + (sample.value ?? 0), 0) / known.length;
  const values = known.map((sample) => sample.value ?? 0);
  const dated = samples.filter((sample) => Number.isFinite(Date.parse(sample.at)));
  return {
    enough: known.length >= 2,
    latest,
    average,
    min: values.length ? Math.min(...values) : null,
    max: values.length ? Math.max(...values) : null,
    start: dated[0]?.at ?? null,
    end: dated.at(-1)?.at ?? null,
  };
}

/**
 * Monotone cubic segments in viewBox space. A missing day is a null and splits the line.
 * The curve does not leave the range of its neighbours.
 */
export function trendDraw(samples: TrendSample[]): TrendDraw {
  const summary = summarizeTrend(samples);
  const width = TREND_VIEW.width;
  const height = TREND_VIEW.height;
  if (!summary.enough || summary.min == null || summary.max == null || summary.average == null) {
    return { ...summary, lines: [], fills: [], dots: [], averageY: null };
  }
  const span = summary.max - summary.min || 1;
  const pad = span * 0.16;
  const low = summary.min - pad;
  const high = summary.max + pad;
  const yOf = (value: number) => TREND_INSET + (1 - (value - low) / (high - low)) * (height - TREND_INSET * 2);
  const inner = width - TREND_INSET * 2;
  const step = samples.length <= 1 ? 0 : inner / (samples.length - 1);
  const xOf = (index: number) => TREND_INSET + index * step;
  const dots: TrendDot[] = [];
  let latestIndex = -1;
  samples.forEach((sample, index) => {
    if (sample.value != null && Number.isFinite(sample.value)) latestIndex = index;
  });
  const runs: Array<Array<{ x: number; y: number }>> = [];
  let run: Array<{ x: number; y: number }> = [];
  const close = () => {
    if (run.length > 0) runs.push(run);
    run = [];
  };
  samples.forEach((sample, index) => {
    if (sample.value == null || !Number.isFinite(sample.value)) {
      close();
      return;
    }
    const point = { x: xOf(index), y: yOf(sample.value) };
    run.push(point);
    dots.push({ ...point, at: sample.at, value: sample.value, latest: index === latestIndex });
  });
  close();
  const lines: string[] = [];
  const fills: string[] = [];
  for (const points of runs) {
    if (points.length < 2) continue;
    const line = monotonePath(points);
    lines.push(line);
    const first = points[0];
    const last = points[points.length - 1];
    if (first && last) fills.push(`${line} L${last.x.toFixed(2)} ${height} L${first.x.toFixed(2)} ${height} Z`);
  }
  return { ...summary, lines, fills, dots, averageY: yOf(summary.average) };
}

/** Y samples of a monotone cubic through the values. Used to check the curve does not overshoot. */
export function monotoneSamples(values: number[], steps = 8): number[] {
  if (values.length < 2) return values.slice();
  const points = values.map((value, index) => ({ x: index, y: value }));
  const tangents = monotoneTangents(points);
  const samples: number[] = [];
  for (let index = 0; index < points.length - 1; index += 1) {
    const left = points[index];
    const right = points[index + 1];
    if (!left || !right) continue;
    const span = right.x - left.x;
    for (let step = 0; step <= steps; step += 1) {
      if (index > 0 && step === 0) continue;
      samples.push(hermite(left.y, right.y, tangents[index] ?? 0, tangents[index + 1] ?? 0, span, step / steps));
    }
  }
  return samples;
}

function monotonePath(points: Array<{ x: number; y: number }>): string {
  const tangents = monotoneTangents(points);
  const first = points[0];
  if (!first) return "";
  let path = `M${first.x.toFixed(2)} ${first.y.toFixed(2)}`;
  for (let index = 0; index < points.length - 1; index += 1) {
    const left = points[index];
    const right = points[index + 1];
    if (!left || !right) continue;
    const span = right.x - left.x;
    const c1x = left.x + span / 3;
    const c1y = left.y + (tangents[index] ?? 0) * span / 3;
    const c2x = right.x - span / 3;
    const c2y = right.y - (tangents[index + 1] ?? 0) * span / 3;
    path += ` C${c1x.toFixed(2)} ${c1y.toFixed(2)} ${c2x.toFixed(2)} ${c2y.toFixed(2)} ${right.x.toFixed(2)} ${right.y.toFixed(2)}`;
  }
  return path;
}

function monotoneTangents(points: Array<{ x: number; y: number }>): number[] {
  const count = points.length;
  const slope: number[] = [];
  for (let index = 0; index < count - 1; index += 1) {
    const left = points[index];
    const right = points[index + 1];
    const dx = left && right ? right.x - left.x : 0;
    slope.push(!left || !right || dx === 0 ? 0 : (right.y - left.y) / dx);
  }
  const tangent = new Array<number>(count).fill(0);
  if (count > 1) {
    tangent[0] = slope[0] ?? 0;
    tangent[count - 1] = slope[count - 2] ?? 0;
  }
  for (let index = 1; index < count - 1; index += 1) {
    const before = slope[index - 1] ?? 0;
    const after = slope[index] ?? 0;
    tangent[index] = before * after <= 0 ? 0 : (before + after) / 2;
  }
  for (let index = 0; index < count - 1; index += 1) {
    const delta = slope[index] ?? 0;
    if (delta === 0) {
      tangent[index] = 0;
      tangent[index + 1] = 0;
      continue;
    }
    const alpha = (tangent[index] ?? 0) / delta;
    const beta = (tangent[index + 1] ?? 0) / delta;
    const size = alpha * alpha + beta * beta;
    if (size > 9) {
      const scale = 3 / Math.sqrt(size);
      tangent[index] = scale * alpha * delta;
      tangent[index + 1] = scale * beta * delta;
    }
  }
  return tangent;
}

function hermite(y0: number, y1: number, m0: number, m1: number, span: number, t: number): number {
  const t2 = t * t;
  const t3 = t2 * t;
  return (2 * t3 - 3 * t2 + 1) * y0 + (t3 - 2 * t2 + t) * span * m0 + (-2 * t3 + 3 * t2) * y1 + (t3 - t2) * span * m1;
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
