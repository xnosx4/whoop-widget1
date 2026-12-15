import assert from "node:assert/strict";
import { test } from "node:test";
import { hoursSleptMs, mapSleepDetail, sleepNeededMs, sleepStages } from "../src/shared/sleep-detail";

const MIN = 60_000;

test("hours slept are time in bed minus awake", () => {
  assert.equal(hoursSleptMs({ total_in_bed_time_milli: 8 * 60 * MIN, total_awake_time_milli: 28 * MIN }), (8 * 60 - 28) * MIN);
  assert.equal(hoursSleptMs({ total_in_bed_time_milli: 1000 }), null);
  assert.equal(hoursSleptMs({ total_in_bed_time_milli: 10, total_awake_time_milli: 40 }), null);
});

test("sleep needed is baseline plus debt plus strain minus nap", () => {
  assert.equal(
    sleepNeededMs({
      baseline_milli: 100,
      need_from_sleep_debt_milli: 20,
      need_from_recent_strain_milli: 15,
      need_from_recent_nap_milli: 12,
    }),
    123,
  );
  assert.equal(
    sleepNeededMs({ baseline_milli: 100, need_from_sleep_debt_milli: 5, need_from_recent_strain_milli: 0 }),
    105,
  );
  assert.equal(sleepNeededMs({ need_from_sleep_debt_milli: 5 }), null);
});

test("stage percents use time in bed, and a nap is excluded", () => {
  const stages = sleepStages({
    total_in_bed_time_milli: 1000,
    total_slow_wave_sleep_time_milli: 200,
    total_rem_sleep_time_milli: 250,
    total_light_sleep_time_milli: 400,
    total_awake_time_milli: 150,
  });
  assert.deepEqual(
    stages.map((stage) => stage.percent),
    [20, 25, 40, 15],
  );
  const night = {
    id: "night",
    nap: false,
    start: "2026-12-14T23:00:00.000Z",
    end: "2026-12-15T07:00:00.000Z",
    score_state: "SCORED",
    score: {
      sleep_performance_percentage: 51,
      respiratory_rate: 13.2,
      stage_summary: {
        total_in_bed_time_milli: 8 * 60 * MIN,
        total_awake_time_milli: 46 * MIN,
        total_slow_wave_sleep_time_milli: 70 * MIN,
        total_rem_sleep_time_milli: 90 * MIN,
        total_light_sleep_time_milli: 274 * MIN,
        disturbance_count: 6,
        sleep_cycle_count: 5,
      },
      sleep_needed: {
        baseline_milli: 450 * MIN,
        need_from_sleep_debt_milli: 10 * MIN,
        need_from_recent_strain_milli: 8 * MIN,
        need_from_recent_nap_milli: 4 * MIN,
      },
    },
  };
  const recovery = {
    records: [{ sleep_id: "night", cycle_id: 3, score_state: "SCORED", score: { resting_heart_rate: 81, hrv_rmssd_milli: 15.7 } }],
  };
  const detail = mapSleepDetail({
    recovery,
    sleep: {
      records: [
        { id: "nap", nap: true, end: "2026-12-15T12:00:00.000Z", score_state: "SCORED", score: { respiratory_rate: 20, sleep_performance_percentage: 10 } },
        night,
      ],
    },
  });
  assert.equal(detail.nap, false);
  assert.equal(detail.performance, 51);
  assert.equal(detail.hoursSleptMs, (8 * 60 - 46) * MIN);
  assert.equal(detail.sleepNeededMs, (450 + 10 + 8 - 4) * MIN);
  assert.equal(detail.restingHeartRate, 81);
  assert.equal(detail.hrvMs, 15.7);
  assert.equal(detail.respiratoryRate, 13.2);
  assert.equal(detail.disturbances, 6);
  assert.equal(detail.cycles, 5);
  assert.equal(mapSleepDetail({ recovery, sleep: { records: [{ ...night, nap: true }] } }).nap, true);
  assert.equal(mapSleepDetail({ recovery, sleep: { records: [{ ...night, score_state: "PENDING_SCORE" }] } }).pending, true);
  assert.equal(mapSleepDetail({ recovery, sleep: { records: [{ ...night, score_state: "UNSCORABLE" }] } }).available, false);
});
