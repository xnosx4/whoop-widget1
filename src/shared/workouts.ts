/**
 * Recent workouts from /v2/activity/workout.
 * Kilojoules become calories only when the API sent a kilojoule value.
 * A missing zone time stays null.
 */
import { kilojoulesToCalories } from "./format";
import { asNumber, asString, isRecord } from "./parse";
import type { WorkoutItem, WorkoutReport, WorkoutZone } from "./types";

export type { WorkoutItem, WorkoutReport, WorkoutZone };

export const WORKOUT_RECONNECT = "Reconnect to allow workout access. Recovery, sleep, and strain stay available.";

const ZONE_FIELDS: { key: WorkoutZone["key"]; label: string; field: string }[] = [
  { key: "z0", label: "Zone 0", field: "zone_zero_milli" },
  { key: "z1", label: "Zone 1", field: "zone_one_milli" },
  { key: "z2", label: "Zone 2", field: "zone_two_milli" },
  { key: "z3", label: "Zone 3", field: "zone_three_milli" },
  { key: "z4", label: "Zone 4", field: "zone_four_milli" },
  { key: "z5", label: "Zone 5", field: "zone_five_milli" },
];

export function emptyWorkouts(): WorkoutReport {
  return { status: "empty", message: null, updatedAt: null, items: [] };
}

export function scopeAllowsWorkouts(scope: string): boolean {
  const granted = scope.trim();
  if (!granted) return true;
  return granted.split(/\s+/).includes("read:workout");
}

export function parseWorkouts(payload: unknown): WorkoutItem[] {
  const records = Array.isArray(payload)
    ? payload.filter(isRecord)
    : isRecord(payload) && Array.isArray(payload.records)
      ? payload.records.filter(isRecord)
      : [];
  const items = records.map(readWorkout).filter((item): item is WorkoutItem => item != null);
  items.sort((a, b) => (Date.parse(b.start ?? "") || 0) - (Date.parse(a.start ?? "") || 0));
  return items.slice(0, 25);
}

export function demoWorkouts(nowIso: string): WorkoutReport {
  const end = Date.parse(nowIso);
  const anchor = Number.isFinite(end) ? end : Date.parse("2026-12-17T18:00:00.000Z");
  const start = new Date(anchor - 46 * 60_000).toISOString();
  const finished = new Date(anchor - 40 * 60_000).toISOString();
  return {
    status: "ready",
    message: null,
    updatedAt: nowIso,
    items: parseWorkouts([
      {
        id: "demo-run",
        sport_name: "Running",
        start,
        end: finished,
        score_state: "SCORED",
        score: {
          strain: 12.4,
          average_heart_rate: 148,
          max_heart_rate: 171,
          kilojoule: 1840,
          zone_durations: {
            zone_zero_milli: 2 * 60_000,
            zone_one_milli: 6 * 60_000,
            zone_two_milli: 18 * 60_000,
            zone_three_milli: 12 * 60_000,
            zone_four_milli: 6 * 60_000,
            zone_five_milli: 2 * 60_000,
          },
        },
      },
      {
        id: "demo-pending",
        sport_name: "Cycling",
        start: new Date(anchor - 3 * 60 * 60_000).toISOString(),
        end: new Date(anchor - 2 * 60 * 60_000).toISOString(),
        score_state: "PENDING_SCORE",
        score: { strain: 8, kilojoule: 900, average_heart_rate: 130 },
      },
    ]),
  };
}

function readWorkout(record: Record<string, unknown>): WorkoutItem | null {
  const id = idText(record.id);
  if (!id) return null;
  const state = typeof record.score_state === "string" ? record.score_state : null;
  if (state === "UNSCORABLE") {
    return {
      id,
      sport: asString(record.sport_name),
      start: asString(record.start),
      durationMs: durationBetween(record.start, record.end),
      strain: null,
      averageHeartRate: null,
      maxHeartRate: null,
      calories: null,
      zones: zonesFrom(null),
      pending: false,
    };
  }
  const pending = state === "PENDING_SCORE";
  const score = !pending && isRecord(record.score) ? record.score : null;
  const zoneRecord = score && (isRecord(score.zone_durations) ? score.zone_durations : isRecord(score.zone_duration) ? score.zone_duration : null);
  return {
    id,
    sport: asString(record.sport_name),
    start: asString(record.start),
    durationMs: durationBetween(record.start, record.end),
    strain: score ? asNumber(score.strain) : null,
    averageHeartRate: score ? asNumber(score.average_heart_rate) : null,
    maxHeartRate: score ? asNumber(score.max_heart_rate) : null,
    calories: score ? kilojoulesToCalories(asNumber(score.kilojoule)) : null,
    zones: zonesFrom(zoneRecord),
    pending,
  };
}

function zonesFrom(record: Record<string, unknown> | null): WorkoutZone[] {
  return ZONE_FIELDS.map((zone) => ({
    key: zone.key,
    label: zone.label,
    durationMs: record ? asNumber(record[zone.field]) : null,
  }));
}

function durationBetween(start: unknown, end: unknown): number | null {
  const opened = typeof start === "string" ? Date.parse(start) : Number.NaN;
  const closed = typeof end === "string" ? Date.parse(end) : Number.NaN;
  if (!Number.isFinite(opened) || !Number.isFinite(closed)) return null;
  const span = closed - opened;
  if (span < 0 || span > 24 * 60 * 60 * 1000) return null;
  return span;
}

function idText(value: unknown): string | null {
  if (typeof value === "number" && Number.isFinite(value)) return String(Math.trunc(value));
  return asString(value);
}
