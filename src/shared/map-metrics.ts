/**
 * Turns WHOOP API JSON into the numbers the widget shows.
 * Sleep duration is light + slow-wave + REM, which is time asleep.
 */
import { kilojoulesToCalories } from "./format";
import { asNumber, asString, isRecord } from "./parse";
import type { Metrics } from "./types";

export function sleepDurationMs(summary: unknown): number | null {
  if (!isRecord(summary)) return null;
  const light = asNumber(summary.total_light_sleep_time_milli);
  const slowWave = asNumber(summary.total_slow_wave_sleep_time_milli);
  const rem = asNumber(summary.total_rem_sleep_time_milli);
  if (light == null || slowWave == null || rem == null) return null;
  const total = light + slowWave + rem;
  return total >= 0 ? total : null;
}

export function pageRecords(payload: unknown): Record<string, unknown>[] {
  if (!isRecord(payload)) return [];
  if (Array.isArray(payload.records)) {
    return payload.records.filter(isRecord).slice(0, 25);
  }
  if (
    "score_state" in payload ||
    "cycle_id" in payload ||
    ("id" in payload && ("start" in payload || "end" in payload || "nap" in payload))
  ) {
    return [payload];
  }
  return [];
}

function firstRecord(payload: unknown): Record<string, unknown> | null {
  return pageRecords(payload)[0] ?? null;
}

function idText(value: unknown): string | null {
  if (typeof value === "number" && Number.isFinite(value)) return String(Math.trunc(value));
  return asString(value);
}

export function recoverySleepId(recovery: unknown): string | null {
  const record = firstRecord(recovery);
  return idText(record?.sleep_id);
}

/** Prefer the sleep behind today's recovery. Otherwise the newest scored night, skipping naps and unscorable rows. */
export function selectSleep(recovery: unknown, sleepPayload: unknown): Record<string, unknown> | null {
  const record = firstRecord(recovery);
  const wanted = asString(record?.sleep_id);
  const records = newestFirst(pageRecords(sleepPayload));
  if (wanted) {
    const match = records.find((item) => idText(item.id) === wanted);
    if (match) return match;
  }
  for (const item of records) {
    if (item.nap === true) continue;
    const state = item.score_state;
    if (state === "UNSCORABLE") continue;
    if (state === "PENDING_SCORE" || state === "SCORED") return item;
  }
  return null;
}

function newestFirst(records: Record<string, unknown>[]): Record<string, unknown>[] {
  return [...records].sort((left, right) => stamp(right) - stamp(left));
}

function stamp(record: Record<string, unknown>): number {
  const end = Date.parse(String(record.end ?? ""));
  if (Number.isFinite(end)) return end;
  const start = Date.parse(String(record.start ?? ""));
  return Number.isFinite(start) ? start : 0;
}

function scoreOf(record: Record<string, unknown> | null): Record<string, unknown> | null {
  if (!record || !isRecord(record.score)) return null;
  return record.score;
}

function isPending(record: Record<string, unknown> | null): boolean {
  return record?.score_state === "PENDING_SCORE";
}

function heartRate(value: unknown): number | null {
  const bpm = asNumber(value);
  if (bpm == null || bpm < 1 || bpm > 250) return null;
  return Math.round(bpm);
}

function wholeCount(value: unknown): number | null {
  const count = asNumber(value);
  if (count == null || count < 0 || count > 1_000_000) return null;
  return Math.round(count);
}

function cleanName(value: unknown): string | null {
  const name = asString(value);
  if (!name) return null;
  return name.slice(0, 40);
}

export function mapWhoopPayload(input: {
  cycle?: unknown;
  recovery?: unknown;
  sleep?: unknown;
  profile?: unknown;
}): Metrics {
  const cycle = firstRecord(input.cycle);
  const recovery = firstRecord(input.recovery);
  const sleep = selectSleep(input.recovery, input.sleep);
  const cycleScore = scoreOf(cycle);
  const recoveryScore = scoreOf(recovery);
  const sleepScore = scoreOf(sleep);
  const stageSummary = sleepScore && isRecord(sleepScore.stage_summary) ? sleepScore.stage_summary : null;

  return {
    profileName: isRecord(input.profile) ? cleanName(input.profile.first_name) : null,
    recovery: asNumber(recoveryScore?.recovery_score),
    strain: asNumber(cycleScore?.strain),
    sleepPerformance: asNumber(sleepScore?.sleep_performance_percentage),
    sleepDurationMs: sleepDurationMs(stageSummary),
    hrvMs: asNumber(recoveryScore?.hrv_rmssd_milli),
    restingHeartRate: asNumber(recoveryScore?.resting_heart_rate),
    respiratoryRate: asNumber(sleepScore?.respiratory_rate),
    calories: kilojoulesToCalories(asNumber(cycleScore?.kilojoule)),
    calibrating: recoveryScore?.user_calibrating === true,
    pending: isPending(cycle) || isPending(recovery) || isPending(sleep),
    steps: wholeCount(cycle?.step_count),
    sleepId: idText(sleep?.id),
    sleepStart: asString(sleep?.start),
    sleepEnd: asString(sleep?.end),
    averageHeartRate: heartRate(cycleScore?.average_heart_rate),
    maxHeartRate: heartRate(cycleScore?.max_heart_rate),
  };
}
