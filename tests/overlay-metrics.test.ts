import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { OVERLAY_HEIGHT, OVERLAY_WIDTH } from "../src/shared/constants";
import { OVERLAY_LOCK_HINT, OVERLAY_LOCK_SHORTCUT, overlayDragBounds, overlayIgnoresMouse, overlayOrigin, overlayStats, snapDip } from "../src/shared/overlay-metrics";
import { normalizeSettings } from "../src/shared/settings";

const root = path.resolve(__dirname, "../..");

test("the mini widget uses the main card's recovery and sleep percents", () => {
  const scored = overlayStats({ recovery: 78.4, sleepPerformance: 91.2 });
  assert.equal(scored.recovery, 78);
  assert.equal(scored.recoveryZone, "green");
  assert.equal(scored.sleep, 91);
  assert.deepEqual(
    [scored.showBpm, scored.showRecovery, scored.showSleep],
    [true, true, true],
  );
  assert.equal(overlayStats({ recovery: 50, sleepPerformance: null }).recoveryZone, "yellow");
  assert.equal(overlayStats({ recovery: 33, sleepPerformance: 10 }).recoveryZone, "red");
  assert.equal(overlayStats({ recovery: null, sleepPerformance: null }).recoveryZone, "unknown");
  const hidden = overlayStats({ recovery: 80, sleepPerformance: 70, showBpm: false, showSleep: false });
  assert.equal(hidden.showBpm, false);
  assert.equal(hidden.showRecovery, true);
  assert.equal(hidden.showSleep, false);
});

test("overlay part toggles default on and the tray names the mini widget", () => {
  const fresh = normalizeSettings({});
  assert.equal(fresh.overlayShowBpm, true);
  assert.equal(fresh.overlayShowRecovery, true);
  assert.equal(fresh.overlayShowSleep, true);
  const off = normalizeSettings({ overlayShowRecovery: false });
  assert.equal(off.overlayShowRecovery, false);
  assert.equal(off.overlayShowBpm, true);
  const tray = fs.readFileSync(path.join(root, "src/main/tray.ts"), "utf8");
  const css = fs.readFileSync(path.join(root, "src/renderer/overlay.css"), "utf8");
  assert.match(tray, /Show Mini widget/);
  assert.match(tray, /Show BPM pop-out/);
  assert.match(tray, /Show Strain pop-out/);
  assert.match(tray, /Show Steps pop-out/);
  assert.match(tray, /Pin BPM pop-out/);
  assert.match(tray, /Unpin Strain pop-out/);
  assert.match(tray, /Pin Steps pop-out/);
  assert.match(tray, /Unpin Steps pop-out/);
  assert.doesNotMatch(css, /\.card\s*\{[^}]*transform:\s*scale/s);
  assert.match(css, /\.bpm,\s*\.stat\s*\{[^}]*font-size:\s*20px/s);
  assert.doesNotMatch(css, /-webkit-app-region:\s*drag(?!-)/);
  assert.match(tray, /Unpin Mini widget/);
  assert.match(tray, /Pin Mini widget/);
  const overlayMain = fs.readFileSync(path.join(root, "src/main/bpm-overlay.ts"), "utf8");
  assert.match(overlayMain, /OVERLAY_LOCK_SHORTCUT/);
  assert.equal(OVERLAY_LOCK_SHORTCUT, "CommandOrControl+Shift+L");
  assert.equal(overlayIgnoresMouse(false, true), false);
  assert.equal(overlayIgnoresMouse(false, false), false);
  assert.equal(overlayIgnoresMouse(true, false), true);
  assert.equal(overlayIgnoresMouse(true, true), false);
  const work = { x: 0, y: 0, width: 1920, height: 1080 };
  assert.deepEqual(overlayOrigin(null, null, work, { width: OVERLAY_WIDTH, height: OVERLAY_HEIGHT }).x, 1920 - OVERLAY_WIDTH - 24);
  assert.deepEqual(overlayOrigin(5000, -40, work, { width: OVERLAY_WIDTH, height: OVERLAY_HEIGHT }), {
    x: 1920 - OVERLAY_WIDTH,
    y: 0,
  });
  assert.match(overlayMain, /resizable:\s*false/);
  const preload = fs.readFileSync(path.join(root, "src/main/overlay-preload.ts"), "utf8");
  assert.match(preload, /sendSync\(CHANNELS\.overlayDragStart/);
  assert.match(overlayMain, /event\.returnValue = null/);
  const overlayPage = fs.readFileSync(path.join(root, "src/renderer/overlay.ts"), "utf8");
  assert.match(overlayPage, /drag\(\{ phase: "start"/);
  assert.match(overlayMain, /getCursorScreenPoint/);
  assert.match(overlayMain, /setBounds\(bounds\)/);
  assert.doesNotMatch(overlayMain, /setPosition/);
  assert.match(overlayMain, /if \(!dragging\)/);
  const held = overlayDragBounds({ x: 100.4, y: 80.6 }, { x: 10, y: 10 }, { x: 50.2, y: -677 }, { width: OVERLAY_WIDTH, height: OVERLAY_HEIGHT }, work);
  assert.equal(held?.x, 141);
  assert.equal(held?.y, 0);
  assert.equal(held?.width, OVERLAY_WIDTH);
  assert.equal(held?.height, OVERLAY_HEIGHT);
  assert.equal(overlayDragBounds({ x: 10, y: 10 }, { x: Number.NaN, y: 0 }, { x: 1, y: 1 }, { width: OVERLAY_WIDTH, height: OVERLAY_HEIGHT }, work), null);
  assert.match(css, /\.card\s*\{[^}]*width:\s*340px/s);
  assert.match(css, /\.card\s*\{[^}]*height:\s*84px/s);
  assert.doesNotMatch(css, /\.card\s*\{[^}]*height:\s*100%/s);
  const overlayHtml = fs.readFileSync(path.join(root, "src/renderer/overlay.html"), "utf8");
  assert.equal(overlayHtml.includes("resize-handle"), false);
  assert.equal(overlayHtml.includes("type=\"range\""), false);
  assert.match(overlayHtml, /id="pinBtn"/);
  assert.equal(overlayHtml.includes("lockBtn"), false);
  assert.equal(overlayHtml.includes("unlockChip"), false);
  assert.equal(overlayHtml.includes("<input"), false);
  assert.equal(overlayHtml.includes("type=\"range\""), false);
  assert.ok(overlayHtml.includes(OVERLAY_LOCK_HINT));
  const settingsPage = fs.readFileSync(path.join(root, "src/renderer/index.html"), "utf8");
  assert.match(settingsPage, /Mini widget opacity/);
  assert.equal(snapDip(480, 1), 480);
  assert.equal(snapDip(480, 1.1), 480);
  assert.equal(Number.isInteger(snapDip(104, 1.1)), true);
  const page = fs.readFileSync(path.join(root, "src/renderer/index.html"), "utf8");
  assert.match(page, /id="healthBack"[\s\S]*Back/);
  assert.match(page, /id="sleepBack"[\s\S]*Back/);
  assert.match(page, /id="settingsBack"/);
});
