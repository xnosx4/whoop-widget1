import assert from "node:assert/strict";
import { test } from "node:test";
import { DEMO_METRICS } from "../src/shared/dashboard";
import {
  formatPercent,
  formatRespiratory,
  formatLocalWhen,
  formatSleepDuration,
  formatSteps,
  formatStrain,
  formatUpdated,
  formatWhole,
  kilojoulesToCalories,
  strainPercent,
} from "../src/shared/format";
import { recoveryZone, roundRecovery } from "../src/shared/recovery";
import { mapWhoopPayload, sleepDurationMs } from "../src/shared/map-metrics";

test("recovery colors follow the rounded score", () => {
  assert.equal(recoveryZone(null), "unknown");
  assert.equal(recoveryZone(Number.NaN), "unknown");
  assert.equal(recoveryZone(0), "red");
  assert.equal(recoveryZone(33), "red");
  assert.equal(recoveryZone(33.4), "red");
  assert.equal(roundRecovery(33.4), 33);
  assert.equal(recoveryZone(33.5), "yellow");
  assert.equal(recoveryZone(34), "yellow");
  assert.equal(recoveryZone(66), "yellow");
  assert.equal(recoveryZone(66.4), "yellow");
  assert.equal(recoveryZone(66.6), "green");
  assert.equal(roundRecovery(66.6), 67);
  assert.equal(recoveryZone(67), "green");
  assert.equal(recoveryZone(100), "green");
  assert.equal(recoveryZone(140), "green");
  assert.equal(recoveryZone(-4), "red");
});

test("strain, sleep, and calories format for the widget", () => {
  assert.equal(formatSteps(null), "—");
  assert.equal(formatSteps(Number.NaN), "—");
  assert.equal(formatSteps(0), "0");
  assert.equal(formatSteps(8432.2), "8432");
  assert.equal(formatStrain(null), "—");
  assert.equal(formatStrain(12.44), "12.4");
  assert.equal(formatStrain(21.4), "21.0");
  assert.equal(formatStrain(-3), "0.0");
  assert.equal(strainPercent(10.5), 50);
  assert.equal(formatSleepDuration(null), "—");
  assert.equal(formatSleepDuration(-1), "—");
  assert.equal(formatSleepDuration((7 * 60 + 42) * 60 * 1000), "7h 42m");
  assert.equal(formatLocalWhen(null), null);
  const local = new Date("2026-12-15T06:19:00.000Z");
  const when = formatLocalWhen("2026-12-15T06:19:00.000Z");
  const hours = local.getHours() % 12 || 12;
  const minutes = String(local.getMinutes()).padStart(2, "0");
  const ampm = local.getHours() >= 12 ? "PM" : "AM";
  assert.ok(when);
  assert.equal(when.text.includes("UTC"), false);
  assert.equal(when.text.includes("ended"), false);
  assert.ok(when.text.includes(`${hours}:${minutes} ${ampm}`));
  assert.equal(formatPercent(91.2), "91%");
  assert.equal(formatWhole(31.8), "32");
  assert.equal(formatRespiratory(14.84), "14.8");
  assert.equal(kilojoulesToCalories(4184), 1000);
  assert.equal(kilojoulesToCalories(null), null);
});

test("updated label stays relative without using the locale", () => {
  const now = Date.parse("2026-04-02T15:00:00.000Z");
  assert.equal(formatUpdated(null, now), "Not updated yet");
  assert.equal(formatUpdated("2026-04-02T15:00:00.000Z", now), "Updated just now");
  assert.equal(formatUpdated(new Date(now - 15_000).toISOString(), now), "Updated 15s ago");
  assert.equal(formatUpdated(new Date(now - 2 * 60_000).toISOString(), now), "Updated 2m ago");
  assert.equal(formatUpdated(new Date(now - 3 * 60 * 60_000).toISOString(), now), "Updated 3h ago");
  assert.equal(formatUpdated("2026-03-01T15:00:00.000Z", now), "Updated 2026-03-01");
});

test("demo metrics are a scored green day", () => {
  assert.ok((DEMO_METRICS.recovery ?? 0) >= 67);
  assert.ok((DEMO_METRICS.strain ?? -1) >= 0 && (DEMO_METRICS.strain ?? 99) <= 21);
  assert.equal(formatSleepDuration(DEMO_METRICS.sleepDurationMs), "7h 42m");
  assert.equal(DEMO_METRICS.respiratoryRate, 14.8);
});

test("sleep duration is light plus slow-wave plus REM", () => {
  const summary = {
    total_light_sleep_time_milli: 14_905_851,
    total_slow_wave_sleep_time_milli: 6_630_370,
    total_rem_sleep_time_milli: 5_879_573,
  };
  assert.equal(sleepDurationMs(summary), 14_905_851 + 6_630_370 + 5_879_573);
  assert.equal(sleepDurationMs({ total_light_sleep_time_milli: 1 }), null);
});

test("API records map onto today's metrics and skip naps", () => {
  const metrics = mapWhoopPayload({
    cycle: {
      records: [
        {
          id: 1,
          score_state: "SCORED",
          step_count: 8234,
          score: { strain: 10.5, kilojoule: 8288.297, average_heart_rate: 68, max_heart_rate: 141 },
        },
      ],
    },
    recovery: {
      records: [
        {
          cycle_id: 1,
          score_state: "SCORED",
          score: {
            user_calibrating: false,
            recovery_score: 44,
            resting_heart_rate: 64,
            hrv_rmssd_milli: 31.813562,
          },
        },
      ],
    },
    sleep: {
      records: [
        { id: "nap", nap: true, score_state: "SCORED", score: { sleep_performance_percentage: 10, respiratory_rate: 12 } },
        {
          id: "night",
          nap: false,
          score_state: "SCORED",
          score: {
            sleep_performance_percentage: 98,
            respiratory_rate: 16.11328125,
            stage_summary: {
              total_light_sleep_time_milli: 14_905_851,
              total_slow_wave_sleep_time_milli: 6_630_370,
              total_rem_sleep_time_milli: 5_879_573,
            },
          },
        },
      ],
    },
    profile: { user_id: 7, email: "person@example.com", first_name: "Jo\nhn", last_name: "Smith" },
  });

  assert.equal(metrics.recovery, 44);
  assert.equal(metrics.strain, 10.5);
  assert.equal(metrics.calories, Math.round(8288.297 / 4.184));
  assert.equal(metrics.hrvMs, 31.813562);
  assert.equal(metrics.restingHeartRate, 64);
  assert.equal(metrics.sleepPerformance, 98);
  assert.equal(metrics.respiratoryRate, 16.11328125);
  assert.equal(metrics.profileName, "Jo hn");
  assert.equal(metrics.calibrating, false);
  assert.equal(metrics.pending, false);
  assert.equal(metrics.steps, 8234);
  assert.equal(mapWhoopPayload({ cycle: { records: [{ id: 1, score_state: "SCORED", step_count: null, score: { strain: 1 } }] } }).steps, null);
  assert.equal(mapWhoopPayload({ cycle: { records: [{ id: 1, score_state: "SCORED", score: { strain: 1 } }] } }).steps, null);
  assert.equal(mapWhoopPayload({ cycle: { records: [{ id: 1, score_state: "SCORED", step_count: 0, score: { strain: 1 } }] } }).steps, 0);
  assert.equal(metrics.averageHeartRate, 68);
  assert.equal(metrics.maxHeartRate, 141);
  assert.equal("email" in metrics, false);
});

test("pending and unscorable activities do not invent scores", () => {
  const pending = mapWhoopPayload({
    cycle: { records: [{ id: 1, score_state: "PENDING_SCORE" }] },
    recovery: { records: [{ cycle_id: 1, score_state: "UNSCORABLE" }] },
    sleep: { records: [] },
    profile: {},
  });
  assert.equal(pending.recovery, null);
  assert.equal(pending.strain, null);
  assert.equal(pending.pending, true);
  assert.equal(pending.profileName, null);
  assert.equal(pending.steps, null);
});

test("a naps-first page keeps the newest scored night", () => {
  const metrics = mapWhoopPayload({
    recovery: { records: [] },
    sleep: {
      records: [
        {
          id: "nap-new",
          nap: true,
          end: "2026-12-15T09:00:00.000Z",
          score_state: "SCORED",
          score: { sleep_performance_percentage: 1 },
        },
        {
          id: "old-night",
          nap: false,
          end: "2026-12-13T06:00:00.000Z",
          score_state: "SCORED",
          score: { sleep_performance_percentage: 70 },
        },
        {
          id: "night",
          nap: false,
          end: "2026-12-14T06:40:00.000Z",
          score_state: "SCORED",
          score: { sleep_performance_percentage: 91 },
        },
      ],
    },
  });
  assert.equal(metrics.sleepId, "night");
  assert.equal(metrics.sleepStart, null);
  assert.equal(metrics.sleepEnd, "2026-12-14T06:40:00.000Z");
  assert.equal(metrics.sleepPerformance, 91);
  assert.equal(metrics.pending, false);
});

test("a pending-first page shows the pending sleep and skips unscorable rows", () => {
  const metrics = mapWhoopPayload({
    recovery: null,
    sleep: {
      records: [
        {
          id: "unscorable",
          nap: false,
          end: "2026-12-15T08:00:00.000Z",
          score_state: "UNSCORABLE",
          score: { sleep_performance_percentage: 1 },
        },
        { id: "today", nap: false, end: "2026-12-15T07:00:00.000Z", score_state: "PENDING_SCORE" },
        {
          id: "yesterday",
          nap: false,
          end: "2026-12-14T06:00:00.000Z",
          score_state: "SCORED",
          score: { sleep_performance_percentage: 88 },
        },
      ],
    },
  });
  assert.equal(metrics.sleepId, "today");
  assert.equal(metrics.sleepEnd, "2026-12-15T07:00:00.000Z");
  assert.equal(metrics.pending, true);
  assert.equal(metrics.sleepPerformance, null);
});

test("the recovery sleep_id is the sleep behind today's recovery", () => {
  const metrics = mapWhoopPayload({
    recovery: {
      records: [{ sleep_id: "night", score_state: "SCORED", score: { recovery_score: 18 } }],
    },
    sleep: {
      records: [
        {
          id: "nap",
          nap: true,
          end: "2026-12-15T10:00:00.000Z",
          score_state: "SCORED",
          score: { sleep_performance_percentage: 1 },
        },
        {
          id: "night",
          nap: false,
          start: "2026-12-14T23:00:00.000Z",
          end: "2026-12-15T06:19:00.000Z",
          score_state: "SCORED",
          score: { sleep_performance_percentage: 64, respiratory_rate: 15 },
        },
      ],
    },
  });
  assert.equal(metrics.recovery, 18);
  assert.equal(metrics.sleepId, "night");
  assert.equal(metrics.sleepStart, "2026-12-14T23:00:00.000Z");
  assert.equal(metrics.sleepEnd, "2026-12-15T06:19:00.000Z");
  assert.equal(metrics.sleepPerformance, 64);
  assert.equal(metrics.pending, false);

  const fetched = mapWhoopPayload({
    recovery: {
      records: [{ sleep_id: "night", score_state: "SCORED", score: { recovery_score: 18 } }],
    },
    sleep: {
      id: "night",
      nap: false,
      start: "2026-12-14T23:00:00.000Z",
      end: "2026-12-15T06:19:00.000Z",
      score_state: "SCORED",
      score: { sleep_performance_percentage: 64 },
    },
  });
  assert.equal(fetched.sleepId, "night");
  assert.equal(fetched.sleepPerformance, 64);
});
