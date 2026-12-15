/**
 * Detail for the same sleep the main card shows: the recovery's sleep_id.
 * Hours slept are time in bed minus awake. Sleep needed is
 * baseline + debt + strain − nap. Naps are not shown.
 */
import { asNumber, asString, isRecord } from "./parse";
import { selectSleep } from "./map-metrics";
import type { SleepDetail, SleepStage } from "./types";

const STAGE_FIELDS: { key: SleepStage["key"]; label: string; field: string }[] = [
  { key: "deep", label: "Deep", field: "total_slow_wave_sleep_time_milli" },
  { key: "rem", label: "REM", field: "total_rem_sleep_time_milli" },
  { key: "light", label: "Light", field: "total_light_sleep_time_milli" },
  { key: "awake", label: "Awake", field: "total_awake_time_milli" },
];

export function hoursSleptMs(summary: unknown): number | null {
  if (!isRecord(summary)) return null;
  const inBed = asNumber(summary.total_in_bed_time_milli);
  const awake = asNumber(summary.total_awake_time_milli);
  if (inBed == null || awake == null) return null;
  const slept = inBed - awake;
  return slept >= 0 ? slept : null;
}

/** baseline + debt + strain − nap. A missing nap counts as zero. Baseline is required. */
export function sleepNeededMs(needed: unknown): number | null {
  if (!isRecord(needed)) return null;
  const baseline = asNumber(needed.baseline_milli);
  if (baseline == null) return null;
  const debt = asNumber(needed.need_from_sleep_debt_milli) ?? 0;
  const strain = asNumber(needed.need_from_recent_strain_milli) ?? 0;
  const nap = asNumber(needed.need_from_recent_nap_milli) ?? 0;
  const total = baseline + debt + strain - nap;
  return total >= 0 ? total : null;
}

export function sleepStages(summary: unknown): SleepStage[] {
  const record = isRecord(summary) ? summary : null;
  const inBed = record ? asNumber(record.total_in_bed_time_milli) : null;
  const durations = STAGE_FIELDS.map((stage) => (record ? asNumber(record[stage.field]) : null));
  const known = durations.reduce<number>((sum, value) => (value == null ? sum : sum + value), 0);
  const basis = inBed != null && inBed > 0 ? inBed : known > 0 ? known : null;
  return STAGE_FIELDS.map((stage, index) => {
    const durationMs = durations[index] ?? null;
    const percent = basis != null && durationMs != null ? (durationMs / basis) * 100 : null;
    return { key: stage.key, label: stage.label, durationMs, percent };
  });
}

export function emptySleepDetail(): SleepDetail {
  return {
    available: false,
    pending: false,
    nap: false,
    performance: null,
    hoursSleptMs: null,
    sleepNeededMs: null,
    stages: sleepStages(null),
    efficiency: null,
    consistency: null,
    disturbances: null,
    cycles: null,
    inBedMs: null,
    bedtime: null,
    wake: null,
    restingHeartRate: null,
    hrvMs: null,
    respiratoryRate: null,
  };
}

/** The night behind the same recovery the main card uses. */
export function mapSleepDetail(input: { recovery?: unknown; sleep?: unknown }): SleepDetail {
  const recovery = firstRecovery(input.recovery);
  const sleep = selectSleep(input.recovery, input.sleep);
  return sleepDetailFrom(sleep, recovery);
}

export function sleepDetailFrom(sleep: Record<string, unknown> | null, recovery: Record<string, unknown> | null): SleepDetail {
  if (!sleep) return emptySleepDetail();
  if (sleep.nap === true) return { ...emptySleepDetail(), nap: true };
  const state = typeof sleep.score_state === "string" ? sleep.score_state : null;
  if (state === "UNSCORABLE") return emptySleepDetail();
  const pending = state === "PENDING_SCORE";
  const score = isRecord(sleep.score) ? sleep.score : null;
  const summary = score && isRecord(score.stage_summary) ? score.stage_summary : null;
  const needed = score && isRecord(score.sleep_needed) ? score.sleep_needed : null;
  const recoveryScore = recovery && isRecord(recovery.score) ? recovery.score : null;
  const base = emptySleepDetail();
  return {
    ...base,
    available: !pending,
    pending,
    performance: pending ? null : asNumber(score?.sleep_performance_percentage),
    hoursSleptMs: pending ? null : hoursSleptMs(summary),
    sleepNeededMs: pending ? null : sleepNeededMs(needed),
    stages: pending ? sleepStages(null) : sleepStages(summary),
    efficiency: pending ? null : asNumber(score?.sleep_efficiency_percentage),
    consistency: pending ? null : asNumber(score?.sleep_consistency_percentage),
    disturbances: pending ? null : whole(summary ? summary.disturbance_count : null),
    cycles: pending ? null : whole(summary ? summary.sleep_cycle_count : null),
    inBedMs: pending ? null : (summary ? asNumber(summary.total_in_bed_time_milli) : null),
    bedtime: asString(sleep.start),
    wake: asString(sleep.end),
    restingHeartRate: asNumber(recoveryScore?.resting_heart_rate),
    hrvMs: asNumber(recoveryScore?.hrv_rmssd_milli),
    respiratoryRate: pending ? null : asNumber(score?.respiratory_rate),
  };
}

export function demoSleepDetail(): SleepDetail {
  const slept = (7 * 60 + 42) * 60_000;
  const awake = 28 * 60_000;
  const inBed = slept + awake;
  const deep = (1 * 60 + 24) * 60_000;
  const rem = (1 * 60 + 38) * 60_000;
  const light = slept - deep - rem;
  const summary = {
    total_in_bed_time_milli: inBed,
    total_awake_time_milli: awake,
    total_slow_wave_sleep_time_milli: deep,
    total_rem_sleep_time_milli: rem,
    total_light_sleep_time_milli: light,
    disturbance_count: 8,
    sleep_cycle_count: 4,
  };
  const needed = {
    baseline_milli: (7 * 60 + 30) * 60_000,
    need_from_sleep_debt_milli: 20 * 60_000,
    need_from_recent_strain_milli: 15 * 60_000,
    need_from_recent_nap_milli: 12 * 60_000,
  };
  return sleepDetailFrom(
    {
      id: "demo-night",
      nap: false,
      start: "2026-12-14T23:12:00.000Z",
      end: "2026-12-15T07:22:00.000Z",
      score_state: "SCORED",
      score: {
        sleep_performance_percentage: 91,
        sleep_efficiency_percentage: 91,
        sleep_consistency_percentage: 78,
        respiratory_rate: 14.8,
        stage_summary: summary,
        sleep_needed: needed,
      },
    },
    { score_state: "SCORED", score: { resting_heart_rate: 49, hrv_rmssd_milli: 64 } },
  );
}

function firstRecovery(payload: unknown): Record<string, unknown> | null {
  if (!isRecord(payload)) return null;
  if (Array.isArray(payload.records)) {
    const first = payload.records.find(isRecord);
    return first ?? null;
  }
  if ("score_state" in payload || "cycle_id" in payload || "sleep_id" in payload) return payload;
  return null;
}

function whole(value: unknown): number | null {
  const count = asNumber(value);
  if (count == null || count < 0 || count > 200) return null;
  return Math.round(count);
}
