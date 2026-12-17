import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { defaultSettings, normalizeSettings } from "../src/shared/settings";
import { SettingsStore } from "../src/main/settings-store";
import { WINDOW_MIN_HEIGHT, WINDOW_MIN_WIDTH } from "../src/shared/constants";
import { defaultWindowPosition, positionIsVisible, resizeBounds, restoreWindowRect, windowScale } from "../src/shared/window-placement";
import { present } from "../src/shared/present";
import { demoDashboard } from "../src/shared/dashboard";
import { emptyHealth } from "../src/shared/health";
import { emptySleepDetail } from "../src/shared/sleep-detail";
import { emptyWorkouts } from "../src/shared/workouts";
import type { AppState } from "../src/shared/types";

test("existing mini widget settings stay put when pop-outs are added", () => {
  const saved = normalizeSettings({
    overlayOpacity: 40,
    overlayX: 120,
    overlayY: 48,
    overlayEnabled: true,
    opacity: 70,
  });
  assert.equal(saved.overlayOpacity, 40);
  assert.equal(saved.overlayX, 120);
  assert.equal(saved.overlayY, 48);
  assert.equal(saved.overlayEnabled, true);
  assert.equal(saved.opacity, 70);
  assert.equal(saved.bpmPopoutEnabled, false);
  assert.equal(saved.bpmPopoutOpacity, 100);
  assert.equal(saved.bpmPopoutX, null);
  assert.equal(saved.strainPopoutOpacity, 100);
  assert.equal(saved.strainPopoutEnabled, false);
  assert.equal(saved.stepsPopoutEnabled, false);
  assert.equal(saved.stepsPopoutOpacity, 100);
  assert.equal(saved.stepsPopoutX, null);
  assert.notEqual(saved.bpmPopoutOpacity, saved.overlayOpacity);
  assert.notEqual(saved.opacity, saved.overlayOpacity);
});

test("settings drop secrets and repair bad values", () => {
  const settings = normalizeSettings({
    clientSecret: "nope",
    accessToken: "nope",
    refreshToken: "nope",
    demoMode: false,
    refreshIntervalMinutes: 7,
    alwaysOnTop: true,
    aboveFullscreen: true,
    showOnScreensaver: "yes",
    everyDesktop: true,
    clientId: "  app-id  ",
    windowX: 12.8,
    windowY: 1e20,
  });
  assert.equal("clientSecret" in settings, false);
  assert.equal("accessToken" in settings, false);
  assert.equal(settings.demoMode, false);
  assert.equal(settings.refreshIntervalMinutes, defaultSettings().refreshIntervalMinutes);
  assert.equal(settings.alwaysOnTop, true);
  assert.equal(settings.aboveFullscreen, true);
  assert.equal(settings.showOnScreensaver, false);
  assert.equal(settings.showOnLockScreen, false);
  assert.equal(settings.everyDesktop, true);
  assert.equal(settings.clientId, "app-id");
  assert.equal(settings.authMode, "own");
  assert.equal(normalizeSettings({}).authMode, "hosted");
  assert.equal(normalizeSettings({ authMode: "hosted", clientId: "app-id" }).authMode, "hosted");
  assert.equal(defaultSettings().authMode, "hosted");
  assert.equal(settings.windowX, 13);
  assert.equal(settings.windowY, null);
  assert.equal(settings.opacity, 100);
  assert.equal(normalizeSettings({ opacity: 5 }).opacity, 20);
  assert.equal(normalizeSettings({ opacity: 240 }).opacity, 100);
  assert.equal(normalizeSettings({ opacity: 55.4 }).opacity, 55);
  assert.deepEqual(normalizeSettings("{"), defaultSettings());
});

test("saved trend history keeps the newest days", () => {
  const trends = Array.from({ length: 50 }, (_, index) => ({
    at: new Date(Date.parse("2026-01-01T00:00:00.000Z") + index * 24 * 60 * 60 * 1000).toISOString(),
    recovery: index,
    hrvMs: null,
    restingHeartRate: null,
    sleepPerformance: null,
    sleepHoursMs: null,
  }));
  const history = normalizeSettings({
    history: {
      updatedAt: "2026-12-17T00:00:00.000Z",
      trends,
      workouts: { status: "ready", message: null, updatedAt: "2026-12-17T00:00:00.000Z", items: [] },
    },
  }).history;
  assert.equal(history?.trends.length, 45);
  assert.equal(history?.trends[0]?.recovery, 5);
  assert.equal(history?.trends.at(-1)?.recovery, 49);
});

test("settings file round-trips and survives a corrupt file", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "whoop-settings-"));
  const file = path.join(dir, "settings.json");
  try {
    fs.writeFileSync(file, "{");
    const broken = new SettingsStore(file);
    assert.equal(broken.load().demoMode, true);

    broken.save({
      ...broken.load(),
      demoMode: false,
      refreshIntervalMinutes: 5,
      clientId: "abc",
      alwaysOnTop: true,
      windowX: 10,
      windowY: 20,
      cache: {
        updatedAt: "2026-04-02T12:00:00.000Z",
        metrics: {
          profileName: "John",
          recovery: 80,
          strain: 11,
          sleepPerformance: 90,
          sleepDurationMs: 1000,
          hrvMs: 50,
          restingHeartRate: 48,
          respiratoryRate: null,
          calories: 1900,
          calibrating: false,
          pending: false,
          steps: null,
          sleepId: null,
          sleepStart: null,
          sleepEnd: null,
          averageHeartRate: null,
          maxHeartRate: null,
        },
      },
    });
    const text = fs.readFileSync(file, "utf8");
    assert.equal(text.includes("secret"), false);
    const again = new SettingsStore(file);
    assert.equal(again.load().clientId, "abc");
    assert.equal(again.load().refreshIntervalMinutes, 5);
    assert.equal(again.load().cache?.metrics.recovery, 80);
    assert.equal(again.load().cache?.metrics.calories, 1900);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("the widget prefers the bottom-right of the work area", () => {
  const area = { x: 0, y: 0, width: 1920, height: 1080 };
  const pos = defaultWindowPosition(area, { width: 380, height: 568 }, 24);
  assert.equal(pos.x, 1920 - 380 - 24);
  assert.equal(pos.y, 1080 - 568 - 24);
  assert.equal(positionIsVisible(pos.x, pos.y, [area]), true);
  assert.equal(positionIsVisible(-5000, 10, [area]), false);
  assert.equal(positionIsVisible(1900, 1000, [area]), false);
});

test("the window scale tracks the smaller side and stays readable", () => {
  assert.equal(windowScale(380, 550), 1);
  assert.ok(windowScale(760, 1200) > 1.9);
  assert.equal(windowScale(100, 100), 0.72);
});

test("a saved window is clamped onto the visible display", () => {
  const primary = { x: 0, y: 0, width: 1920, height: 1080 };
  const min = { width: WINDOW_MIN_WIDTH, height: WINDOW_MIN_HEIGHT };
  const kept = restoreWindowRect(
    { x: 100, y: 80, width: 420, height: 640 },
    [primary],
    primary,
    { width: 380, height: 680 },
    min,
  );
  assert.deepEqual(kept, { x: 100, y: 80, width: 420, height: 640 });
  const pulled = restoreWindowRect(
    { x: 1800, y: 900, width: 900, height: 900 },
    [primary],
    primary,
    { width: 380, height: 680 },
    min,
  );
  assert.ok(pulled.x >= 0 && pulled.x + pulled.width <= primary.width);
  assert.ok(pulled.y >= 0 && pulled.y + pulled.height <= primary.height);
  const offscreen = restoreWindowRect(
    { x: -5000, y: 10, width: null, height: null },
    [primary],
    primary,
    { width: 380, height: 680 },
    min,
  );
  assert.equal(offscreen.x, 1920 - 380 - 24);
  assert.equal(offscreen.y, 1080 - 680 - 24);
});

test("each edge and corner resizes without crossing the minimum size", () => {
  const start = { x: 100, y: 100, width: 400, height: 600 };
  const min = { width: 320, height: 520 };
  assert.deepEqual(resizeBounds(start, 40, 0, "e", min), { x: 100, y: 100, width: 440, height: 600 });
  const corner = resizeBounds(start, -30, 10, "sw", min);
  assert.equal(corner.x, 70);
  assert.equal(corner.width, 430);
  assert.equal(corner.height, 610);
  const limited = resizeBounds(start, 200, 0, "w", min);
  assert.equal(limited.width, 320);
  assert.equal(limited.x, 180);
  const north = resizeBounds(start, 0, 200, "n", min);
  assert.equal(north.height, 520);
  assert.equal(north.y, 180);
});

test("presentation falls back to calories and surfaces connection errors", () => {
  const now = Date.parse("2026-04-02T12:00:00.000Z");
  const dashboard = demoDashboard(new Date(now).toISOString());
  dashboard.respiratoryRate = null;
  dashboard.calories = 1800;
  const state: AppState = {
    dashboard,
    health: emptyHealth(),
    sleep: emptySleepDetail(),
    trends: [],
    trendsNote: null,
    workouts: emptyWorkouts(),
    heartRateDeviceId: null,
    heartRateDeviceName: null,
    overlayEnabled: false,
    overlayOpacity: 100,
    overlayClickThrough: false,
    overlayShortcut: "CommandOrControl+Shift+H",
    overlayShowBpm: true,
    overlayShowRecovery: true,
    overlayShowSleep: true,
    bpmPopoutEnabled: false,
    bpmPopoutOpacity: 100,
    bpmPopoutPinned: false,
    strainPopoutEnabled: false,
    strainPopoutOpacity: 100,
    strainPopoutPinned: false,
    stepsPopoutEnabled: false,
    stepsPopoutOpacity: 100,
    stepsPopoutPinned: false,
    alwaysOnTop: false,
    aboveFullscreen: false,
    showOnScreensaver: false,
    showOnLockScreen: false,
    everyDesktop: false,
    demoMode: true,
    refreshIntervalMinutes: 15,
    connected: false,
    secretSaved: false,
    authMode: "hosted",
    hostedReady: false,
    clientId: "",
    opacity: 100,
    redirectUri: "http://localhost:8765/callback",
    connectionError: "Enter a Client ID.",
    busy: false,
  };
  const view = present(state, now);
  assert.equal(view.thirdLabel, "Calories");
  assert.equal(view.thirdText, "1800");
  assert.equal(view.thirdUnit, "kcal");
  assert.equal(view.respiratoryText, "—");
  assert.equal(view.caloriesText, "1800");
  assert.equal(view.stepsText, "8432");
  dashboard.steps = null;
  assert.equal(present(state, now).stepsText, "—");
  dashboard.steps = 0;
  assert.equal(present(state, now).stepsText, "0");
  assert.equal(view.sleepRingPercent, 91);
  assert.equal(view.banner, "Enter a Client ID.");
  assert.equal(view.zone, "green");
  assert.equal(view.recoveryText, "78");
  assert.equal(view.updatedLabel, "Updated just now");

  state.connectionError = null;
  state.busy = true;
  assert.equal(present(state, now).updatedLabel, "Updating…");
});
