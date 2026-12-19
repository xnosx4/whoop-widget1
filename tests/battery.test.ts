import assert from "node:assert/strict";
import { test } from "node:test";
import { formatBatteryPercent, parseBatteryLevel } from "../src/shared/battery";

test("battery level is a single uint8 from 0 to 100", () => {
  assert.equal(parseBatteryLevel(Uint8Array.of(0)), 0);
  assert.equal(parseBatteryLevel(Uint8Array.of(64)), 64);
  assert.equal(parseBatteryLevel(Uint8Array.of(100)), 100);
  assert.equal(parseBatteryLevel(Uint8Array.of()), null);
  assert.equal(parseBatteryLevel(Uint8Array.of(101)), null);
  assert.equal(parseBatteryLevel(Uint8Array.of(255)), null);
});

test("battery display stays a dash unless a live reading exists", () => {
  assert.equal(formatBatteryPercent(64, true), "64%");
  assert.equal(formatBatteryPercent(0, true), "0%");
  assert.equal(formatBatteryPercent(null, true), "—");
  assert.equal(formatBatteryPercent(64, false), "—");
  assert.equal(formatBatteryPercent(0, false), "—");
  assert.equal(formatBatteryPercent(null, false), "—");
});
