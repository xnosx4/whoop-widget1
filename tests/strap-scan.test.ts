import assert from "node:assert/strict";
import { test } from "node:test";
import { decideScan, pickSavedStrap, reconnectDelayMs, shouldRescan } from "../src/shared/strap-scan";
import { QUIET_STRAP_SCAN, runQuietStrapScan } from "../src/main/gesture-scan";
import { createBluetoothChooser } from "../src/main/bluetooth-chooser";

test("a saved strap is chosen by id, then by name", () => {
  const devices = [
    { id: "other", name: "Ob WHOOP" },
    { id: "stable", name: "Something else" },
  ];
  assert.equal(pickSavedStrap(devices, "stable", "Ob WHOOP")?.id, "stable");
  assert.equal(pickSavedStrap(devices, "missing", "ob whoop")?.id, "other");
  assert.equal(pickSavedStrap(devices, null, "  Ob   WHOOP ")?.id, "other");
  assert.equal(pickSavedStrap([], "stable", "Ob WHOOP"), null);
  assert.equal(pickSavedStrap(devices, null, ""), null);
});

test("an empty scan stays searching until the timeout, then says none", () => {
  const searching = decideScan({
    devices: [],
    savedId: "stable",
    savedName: "Ob WHOOP",
    autoSelect: true,
    elapsedMs: 1000,
    emptyAfterMs: 12_000,
  });
  assert.equal(searching.status, "searching");
  assert.equal(searching.select, null);
  const none = decideScan({
    devices: [],
    savedId: "stable",
    savedName: "Ob WHOOP",
    autoSelect: true,
    elapsedMs: 12_000,
    emptyAfterMs: 12_000,
  });
  assert.equal(none.status, "none");
  const listed = decideScan({
    devices: [{ id: "new", name: "Other strap" }],
    savedId: "stable",
    savedName: "Ob WHOOP",
    autoSelect: true,
    elapsedMs: 500,
  });
  assert.equal(listed.status, "list");
  assert.equal(listed.select, null);
});

test("retries back off and a stuck gatt link scans again", () => {
  assert.deepEqual([0, 1, 2, 3, 4, 9].map(reconnectDelayMs), [2000, 4000, 8000, 15000, 30000, 30000]);
  assert.equal(shouldRescan(1), false);
  assert.equal(shouldRescan(2), true);
});

test("the chooser keeps listening until the saved strap appears, then answers once", () => {
  const logs: string[] = [];
  const updates: string[] = [];
  let chosen = "";
  let calls = 0;
  const chooser = createBluetoothChooser({
    now: () => 1_000,
    emptyAfterMs: 12_000,
    log: (message) => logs.push(message),
    saved: () => ({ id: "stable", name: "Ob WHOOP" }),
    publish: (update) => updates.push(update.status),
    schedule: () => ({ cancel() {} }),
  });
  chooser.setQuiet(true);
  const callback = (id: string) => {
    calls += 1;
    chosen = id;
  };
  chooser.onDevices([], callback);
  assert.equal(calls, 0);
  assert.equal(updates.at(-1), "searching");
  chooser.onDevices([{ deviceId: "other", deviceName: "Phone" }], callback);
  assert.equal(calls, 0);
  assert.equal(updates.at(-1), "list");
  chooser.onDevices(
    [
      { deviceId: "other", deviceName: "Phone" },
      { deviceId: "stable", deviceName: "Ob WHOOP" },
    ],
    callback,
  );
  assert.equal(calls, 1);
  assert.equal(chosen, "stable");
  assert.ok(logs.some((line) => line === "ble seen Ob WHOOP"));
  assert.equal(logs.some((line) => line.includes("stable")), false);
});

test("a quiet scan is started with a user gesture before the chooser runs", async () => {
  const logs: string[] = [];
  let code = "";
  let gesture: boolean | undefined;
  await runQuietStrapScan(async (next, userGesture) => {
    code = next;
    gesture = userGesture;
  }, (message) => logs.push(message));
  assert.equal(code, QUIET_STRAP_SCAN);
  assert.equal(gesture, true);
  assert.deepEqual(logs, ["ble gesture scan start"]);
});
test("a quiet scan with no strap cancels once so the page can retry", () => {
  let cancelled = 0;
  const updates: string[] = [];
  const chooser = createBluetoothChooser({
    now: () => 5_000,
    emptyAfterMs: 12_000,
    log: () => undefined,
    saved: () => ({ id: null, name: "Ob WHOOP" }),
    publish: (update) => updates.push(`${update.quiet}:${update.status}`),
    schedule: () => ({ cancel() {} }),
  });
  chooser.setQuiet(true);
  chooser.onDevices([], () => {
    cancelled += 1;
  });
  assert.equal(cancelled, 0);
  chooser.onTimeout();
  assert.equal(cancelled, 1);
  assert.equal(updates.at(-1), "true:none");
  chooser.onTimeout();
  assert.equal(cancelled, 1);
});
