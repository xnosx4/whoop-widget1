import assert from "node:assert/strict";
import { test } from "node:test";
import { heartRateZone, isLiveBeat, parseHeartRateMeasurement } from "../src/shared/heart-rate";

test("heart rate measurement uses uint8 or uint16 from the flag bit", () => {
  assert.equal(parseHeartRateMeasurement(Uint8Array.of(0x00, 72)), 72);
  assert.equal(parseHeartRateMeasurement(Uint8Array.of(0x01, 0xb4, 0x00)), 180);
  assert.equal(parseHeartRateMeasurement(Uint8Array.of(0x01, 0x2c, 0x01)), 300);
  assert.equal(parseHeartRateMeasurement(Uint8Array.of(0x08, 72, 0x10, 0x00)), 72);
  assert.equal(parseHeartRateMeasurement(Uint8Array.of(0x19, 180, 0x00, 0x22, 0x01, 0x40, 0x01)), 180);
  assert.equal(parseHeartRateMeasurement(Uint8Array.of()), null);
  assert.equal(parseHeartRateMeasurement(Uint8Array.of(0x00)), null);
  assert.equal(parseHeartRateMeasurement(Uint8Array.of(0x01, 10)), null);
  assert.equal(parseHeartRateMeasurement(Uint8Array.of(0x00, 0)), null);
});

test("live is only a heart-rate notification from the last five seconds", () => {
  const now = 1_000_000;
  assert.equal(isLiveBeat(now - 1_000, now), true);
  assert.equal(isLiveBeat(now - 5_000, now), true);
  assert.equal(isLiveBeat(now - 5_001, now), false);
  assert.equal(isLiveBeat(null, now), false);
});

test("heart rate zones follow percent of max heart rate", () => {
  assert.equal(heartRateZone(100, 200), 1);
  assert.equal(heartRateZone(130, 200), 2);
  assert.equal(heartRateZone(150, 200), 3);
  assert.equal(heartRateZone(170, 200), 4);
  assert.equal(heartRateZone(190, 200), 5);
  assert.equal(heartRateZone(140, null), null);
  assert.equal(heartRateZone(null, 180), null);
});
