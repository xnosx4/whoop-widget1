import assert from "node:assert/strict";
import { test } from "node:test";
import { TREND_INSET, TREND_VIEW, buildTrendPoints, chartModel, historyIsFresh, monotoneSamples, placeTrendTip, trendDraw, withinDays } from "../src/shared/trends";
import { nextPagePath, pageOlderThan } from "../src/shared/whoop-pages";

test("a missing recovery or sleep score stays null and is not drawn as zero", () => {
  const points = buildTrendPoints({
    cycles: [{ id: 7, start: "2026-12-15T06:00:00.000Z", score_state: "SCORED" }],
    recoveries: [
      {
        cycle_id: 7,
        sleep_id: "night",
        created_at: "2026-12-15T07:00:00.000Z",
        score_state: "SCORED",
        score: { recovery_score: 72, hrv_rmssd_milli: 61 },
      },
      {
        cycle_id: 8,
        sleep_id: "nap",
        created_at: "2026-12-16T07:00:00.000Z",
        score_state: "PENDING_SCORE",
        score: { recovery_score: 10, resting_heart_rate: 40 },
      },
    ],
    sleeps: [
      {
        id: "night",
        nap: false,
        end: "2026-12-15T07:10:00.000Z",
        score_state: "SCORED",
        score: {
          sleep_performance_percentage: 88,
          stage_summary: {
            total_in_bed_time_milli: 8 * 60 * 60_000,
            total_awake_time_milli: 30 * 60_000,
            total_light_sleep_time_milli: 4 * 60 * 60_000,
            total_slow_wave_sleep_time_milli: 90 * 60_000,
            total_rem_sleep_time_milli: 2 * 60 * 60_000,
          },
        },
      },
      {
        id: "bare",
        nap: false,
        end: "2026-12-14T07:00:00.000Z",
        score_state: "SCORED",
        score: { sleep_performance_percentage: 70 },
      },
    ],
  });
  const scored = points.find((point) => point.recovery === 72);
  assert.ok(scored);
  assert.equal(scored.hrvMs, 61);
  assert.equal(scored.restingHeartRate, null);
  assert.equal(scored.sleepPerformance, 88);
  assert.equal(scored.sleepHoursMs, (8 * 60 - 30) * 60_000);
  const pending = points.find((point) => point.at === "2026-12-16T07:00:00.000Z");
  assert.equal(pending, undefined);
  const bare = points.find((point) => point.sleepPerformance === 70);
  assert.ok(bare);
  assert.equal(bare.sleepHoursMs, null);
  assert.equal(bare.recovery, null);

  const chart = chartModel([72, null, 60]);
  assert.equal(chart.spots[1], null);
  assert.equal(chart.min, 60);
  assert.equal(chart.max, 72);
  assert.notEqual(chart.spots[0]?.y, chart.spots[2]?.y);
  assert.deepEqual(chartModel([null, null]), { min: null, max: null, spots: [null, null] });
});

test("the 7-day window drops older days and a fresh cache is reused", () => {
  const now = Date.parse("2026-12-17T12:00:00.000Z");
  const points = [
    { at: "2026-12-01T08:00:00.000Z", recovery: 40, hrvMs: null, restingHeartRate: null, sleepPerformance: null, sleepHoursMs: null },
    { at: "2026-12-16T08:00:00.000Z", recovery: 80, hrvMs: null, restingHeartRate: null, sleepPerformance: null, sleepHoursMs: null },
  ];
  assert.deepEqual(withinDays(points, now, 7).map((point) => point.recovery), [80]);
  assert.equal(withinDays(points, now, 30).length, 2);
  assert.equal(historyIsFresh("2026-12-17T08:00:00.000Z", now), true);
  assert.equal(historyIsFresh("2026-12-16T08:00:00.000Z", now), false);
  assert.equal(historyIsFresh(null, now), false);
});

test("a trend curve breaks on a missing day and does not overshoot", () => {
  const broken = trendDraw([
    { at: "2026-12-10T12:00:00.000Z", value: 40 },
    { at: "2026-12-11T12:00:00.000Z", value: null },
    { at: "2026-12-12T12:00:00.000Z", value: 70 },
    { at: "2026-12-13T12:00:00.000Z", value: 80 },
  ]);
  assert.ok((broken.dots[0]?.x ?? 0) >= TREND_INSET);
  assert.ok((broken.dots.at(-1)?.x ?? TREND_VIEW.width) <= TREND_VIEW.width - TREND_INSET);
  assert.equal(broken.lines.length, 1);
  assert.equal(broken.dots.length, 3);
  assert.equal(broken.dots[1]?.value, 70);
  assert.equal(broken.latest, 80);
  assert.equal(broken.average, (40 + 70 + 80) / 3);
  assert.equal(trendDraw([{ at: "2026-12-16T12:00:00.000Z", value: 25 }]).enough, false);
  assert.equal(trendDraw([{ at: "2026-12-16T12:00:00.000Z", value: null }]).latest, null);
  const wave = monotoneSamples([0, 10, 10, 0]);
  for (const sample of wave) assert.ok(sample >= -1e-9 && sample <= 10 + 1e-9, String(sample));
  const climb = monotoneSamples([1, 2, 3, 8]);
  for (const sample of climb) assert.ok(sample >= 1 - 1e-9 && sample <= 8 + 1e-9, String(sample));
});

test("a trend tooltip stays inside its card and does not cover the date labels", () => {
  const shared = {
    tipWidth: 120,
    tipHeight: 32,
    viewLeft: 0,
    viewRight: 480,
    cardLeft: 19,
    cardRight: 200,
    headerBottom: 24,
    datesTop: 180,
  };
  const start = placeTrendTip({ ...shared, spotCenter: 30, spotLeft: 22, spotRight: 38, spotTop: 80, spotBottom: 92 });
  assert.equal(start.left, 19 + 6);
  assert.equal(start.beside, false);
  assert.ok(start.top + 32 <= 180 - 6);
  const end = placeTrendTip({ ...shared, spotCenter: 190, spotLeft: 182, spotRight: 198, spotTop: 80, spotBottom: 92 });
  assert.equal(end.left + 120, 200 - 6);
  const beside = placeTrendTip({ ...shared, spotCenter: 110, spotLeft: 102, spotRight: 118, spotTop: 30, spotBottom: 42 });
  assert.equal(beside.beside, true);
  assert.ok(beside.top + 32 <= 180 - 6);
  assert.ok(beside.left >= 19 + 6);
});

test("history pages follow one next token and stop once the page is old", () => {
  assert.equal(nextPagePath("/v2/recovery?limit=25&start=t", "abc"), "/v2/recovery?limit=25&start=t&nextToken=abc");
  assert.equal(nextPagePath("/v2/recovery?limit=25&nextToken=old", "new"), "/v2/recovery?limit=25&nextToken=new");
  assert.equal(nextPagePath("/v2/cycle", null), null);
  assert.equal(pageOlderThan([{ created_at: "2026-11-01T00:00:00.000Z" }], Date.parse("2026-12-01T00:00:00.000Z")), true);
  assert.equal(pageOlderThan([{ created_at: "2026-12-10T00:00:00.000Z" }], Date.parse("2026-12-01T00:00:00.000Z")), false);
});
