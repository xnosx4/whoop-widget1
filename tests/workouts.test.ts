import assert from "node:assert/strict";
import { test } from "node:test";
import { parseWorkouts, scopeAllowsWorkouts } from "../src/shared/workouts";

test("a workout keeps nulls for missing strain, calories, and zone times", () => {
  const items = parseWorkouts({
    records: [
      {
        id: "run",
        sport_name: "Running",
        start: "2026-12-17T15:00:00.000Z",
        end: "2026-12-17T15:40:00.000Z",
        score_state: "SCORED",
        score: {
          strain: 9.5,
          average_heart_rate: 142,
          kilojoule: 418.4,
          zone_durations: { zone_two_milli: 10 * 60_000 },
        },
      },
      {
        id: "later",
        sport_name: null,
        start: "2026-12-17T18:00:00.000Z",
        end: "2026-12-17T18:20:00.000Z",
        score_state: "PENDING_SCORE",
        score: { strain: 4, kilojoule: 100, max_heart_rate: 160 },
      },
    ],
  });
  const pending = items.find((item) => item.id === "later");
  const partial = items.find((item) => item.id === "run");
  assert.equal(items[0]?.id, "later");
  assert.equal(pending?.sport, null);
  assert.equal(pending?.pending, true);
  assert.equal(pending?.strain, null);
  assert.equal(pending?.calories, null);
  assert.equal(pending?.maxHeartRate, null);
  assert.equal(pending?.durationMs, 20 * 60_000);
  assert.ok(pending?.zones.every((zone) => zone.durationMs == null));

  assert.equal(partial?.sport, "Running");
  assert.equal(partial?.strain, 9.5);
  assert.equal(partial?.calories, 100);
  assert.equal(partial?.maxHeartRate, null);
  assert.equal(partial?.zones.find((zone) => zone.key === "z2")?.durationMs, 10 * 60_000);
  assert.equal(partial?.zones.find((zone) => zone.key === "z0")?.durationMs, null);
  assert.equal(parseWorkouts({ records: [{ score_state: "SCORED", score: { strain: 1 } }] }).length, 0);
});

test("an existing token without read:workout needs a reconnect", () => {
  assert.equal(scopeAllowsWorkouts("read:recovery read:cycles read:sleep offline"), false);
  assert.equal(scopeAllowsWorkouts("read:recovery read:workout offline"), true);
  assert.equal(scopeAllowsWorkouts(""), true);
});
