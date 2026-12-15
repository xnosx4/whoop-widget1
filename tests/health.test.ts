import assert from "node:assert/strict";
import { test } from "node:test";
import { WHOOP_SCOPES } from "../src/shared/constants";
import { buildHealthReport, isInsideRange, rangeFromSamples, rangeMarker } from "../src/shared/health";

test("a personal range is the mean plus or minus one sample standard deviation", () => {
  const range = rangeFromSamples([10, 12, 14, 16]);
  assert.ok(range);
  assert.equal(range.mean, 13);
  const sd = Math.sqrt(20 / 3);
  assert.ok(Math.abs(range.low - (13 - sd)) < 1e-9);
  assert.ok(Math.abs(range.high - (13 + sd)) < 1e-9);
  assert.equal(isInsideRange(13, range), true);
  assert.equal(isInsideRange(range.low, range), true);
  assert.equal(isInsideRange(range.high + 0.01, range), false);
  assert.equal(rangeFromSamples([10, 12, 14]), null);
});

test("the range bar keeps the normal band in the middle of the track", () => {
  const marker = rangeMarker(13, 10, 16);
  assert.ok(marker.bandLeft > 20 && marker.bandLeft < 40);
  assert.ok(marker.marker > marker.bandLeft && marker.marker < marker.bandLeft + marker.bandWidth);
});

test("the recovery sleep_id supplies respiratory rate, not a newer nap", () => {
  const report = buildHealthReport({
    recoveries: [
      scored("2026-12-15T08:00:00.000Z", "night", { resting_heart_rate: 49, hrv_rmssd_milli: 61, spo2_percentage: 97, skin_temp_celsius: 33.2 }),
      scored("2026-12-14T08:00:00.000Z", "older-1", { resting_heart_rate: 48, hrv_rmssd_milli: 60, spo2_percentage: 96, skin_temp_celsius: 34.1 }),
      scored("2026-12-13T08:00:00.000Z", "older-2", { resting_heart_rate: 50, hrv_rmssd_milli: 62, spo2_percentage: 96.5, skin_temp_celsius: 34.2 }),
      scored("2026-12-12T08:00:00.000Z", "older-3", { resting_heart_rate: 47, hrv_rmssd_milli: 58, spo2_percentage: 97.2, skin_temp_celsius: 34.0 }),
      scored("2026-12-11T08:00:00.000Z", "older-4", { resting_heart_rate: 49, hrv_rmssd_milli: 63, spo2_percentage: 96.8, skin_temp_celsius: 34.3 }),
    ],
    sleeps: [
      { id: "nap", nap: true, end: "2026-12-15T12:00:00.000Z", score_state: "SCORED", score: { respiratory_rate: 20 } },
      { id: "night", nap: false, end: "2026-12-15T07:00:00.000Z", score_state: "SCORED", score: { respiratory_rate: 14.8 } },
      { id: "older-1", nap: false, end: "2026-12-14T07:00:00.000Z", score_state: "SCORED", score: { respiratory_rate: 15 } },
      { id: "older-2", nap: false, end: "2026-12-13T07:00:00.000Z", score_state: "SCORED", score: { respiratory_rate: 15.2 } },
      { id: "older-3", nap: false, end: "2026-12-12T07:00:00.000Z", score_state: "SCORED", score: { respiratory_rate: 14.6 } },
      { id: "older-4", nap: false, end: "2026-12-11T07:00:00.000Z", score_state: "SCORED", score: { respiratory_rate: 15.1 } },
    ],
  });
  const respiratory = reading(report, "respiratory");
  const temp = reading(report, "skinTemp");
  assert.equal(respiratory.value, 14.8);
  assert.equal(respiratory.status, "in-range");
  assert.equal(temp.value, 33.2);
  assert.equal(temp.status, "out-of-range");
  assert.equal(report.judged, 5);
  assert.equal(report.inRange, 4);
  assert.equal(report.asOf, "2026-12-15T08:00:00.000Z");
  assert.equal(report.pending, false);
});

test("a missing SpO2 is not counted, and a pending recovery keeps the last scored day", () => {
  const report = buildHealthReport({
    recoveries: [
      { created_at: "2026-12-15T09:00:00.000Z", sleep_id: "today", score_state: "PENDING_SCORE" },
      scored("2026-12-14T08:00:00.000Z", "night", { resting_heart_rate: 49, hrv_rmssd_milli: 64, skin_temp_celsius: 34.1 }),
      scored("2026-12-13T08:00:00.000Z", "a", { resting_heart_rate: 48, hrv_rmssd_milli: 60, spo2_percentage: 96, skin_temp_celsius: 34.1 }),
      scored("2026-12-12T08:00:00.000Z", "b", { resting_heart_rate: 50, hrv_rmssd_milli: 62, spo2_percentage: 96.5, skin_temp_celsius: 34.2 }),
      scored("2026-12-11T08:00:00.000Z", "c", { resting_heart_rate: 47, hrv_rmssd_milli: 58, spo2_percentage: 97.2, skin_temp_celsius: 34.0 }),
      scored("2026-12-10T08:00:00.000Z", "d", { resting_heart_rate: 49, hrv_rmssd_milli: 63, spo2_percentage: 96.8, skin_temp_celsius: 34.3 }),
    ],
    sleeps: [
      { id: "today", nap: false, end: "2026-12-15T07:00:00.000Z", score_state: "PENDING_SCORE" },
      { id: "night", nap: false, end: "2026-12-14T07:00:00.000Z", score_state: "SCORED", score: { respiratory_rate: 15 } },
      { id: "a", nap: false, end: "2026-12-13T07:00:00.000Z", score_state: "SCORED", score: { respiratory_rate: 15 } },
      { id: "b", nap: false, end: "2026-12-12T07:00:00.000Z", score_state: "SCORED", score: { respiratory_rate: 15.2 } },
      { id: "c", nap: false, end: "2026-12-11T07:00:00.000Z", score_state: "SCORED", score: { respiratory_rate: 14.6 } },
      { id: "d", nap: false, end: "2026-12-10T07:00:00.000Z", score_state: "SCORED", score: { respiratory_rate: 15.1 } },
    ],
  });
  assert.equal(report.pending, true);
  assert.equal(report.asOf, "2026-12-14T08:00:00.000Z");
  assert.equal(reading(report, "spo2").value, null);
  assert.equal(reading(report, "spo2").status, "unavailable");
  assert.equal(reading(report, "rhr").value, 49);
  assert.equal(reading(report, "respiratory").value, 15);
  assert.ok(report.judged < 5);
  assert.equal(report.judged, report.readings.filter((item) => item.status === "in-range" || item.status === "out-of-range").length);
});

test("sign-in asks for recovery, sleep, and cycles", () => {
  assert.ok(WHOOP_SCOPES.includes("read:recovery"));
  assert.ok(WHOOP_SCOPES.includes("read:sleep"));
  assert.ok(WHOOP_SCOPES.includes("read:cycles"));
});

function scored(at: string, sleepId: string, score: Record<string, number>) {
  return { created_at: at, sleep_id: sleepId, score_state: "SCORED", score };
}

function reading(report: ReturnType<typeof buildHealthReport>, key: string) {
  const found = report.readings.find((item) => item.key === key);
  assert.ok(found);
  return found;
}
