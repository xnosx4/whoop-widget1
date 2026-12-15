import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { defaultSettings, normalizeSettings } from "../src/shared/settings";
import { SettingsStore } from "../src/main/settings-store";
import { DASHBOARD_HEIGHT, DASHBOARD_WIDTH, WINDOW_HEIGHT, WINDOW_MIN_HEIGHT, WINDOW_MIN_WIDTH, WINDOW_WIDTH } from "../src/shared/constants";
import { defaultWindowPosition, isLegacyDefaultWindow, positionIsVisible, resizeBounds, restoreWindowRect, windowDensity, windowScale } from "../src/shared/window-placement";
import { present } from "../src/shared/present";
import { demoDashboard } from "../src/shared/dashboard";
import { emptyHealth } from "../src/shared/health";
import { emptySleepDetail } from "../src/shared/sleep-detail";
import type { AppState } from "../src/shared/types";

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
  assert.equal(settings.windowX, 13);
  assert.equal(settings.windowY, null);
  assert.equal(settings.opacity, 100);
  assert.equal(normalizeSettings({ opacity: 5 }).opacity, 20);
  assert.equal(normalizeSettings({ opacity: 240 }).opacity, 100);
  assert.equal(normalizeSettings({ opacity: 55.4 }).opacity, 55);
  assert.deepEqual(normalizeSettings("{"), defaultSettings());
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
  assert.equal(windowDensity(WINDOW_MIN_WIDTH, WINDOW_MIN_HEIGHT), "widget");
  assert.equal(windowDensity(DASHBOARD_WIDTH, DASHBOARD_HEIGHT), "dashboard");
  assert.equal(windowScale(WINDOW_MIN_WIDTH, WINDOW_MIN_HEIGHT), 1);
  assert.equal(windowScale(DASHBOARD_WIDTH, DASHBOARD_HEIGHT), 1);
  assert.ok(windowScale(DASHBOARD_WIDTH * 2, DASHBOARD_HEIGHT * 2) > 1.9);
  assert.equal(windowScale(100, 100), 1);
});

test("an old default window size opens at the lock-screen card", () => {
  assert.equal(WINDOW_WIDTH, 300);
  assert.equal(WINDOW_HEIGHT, 304);
  assert.equal(isLegacyDefaultWindow(380, 680), true);
  assert.equal(isLegacyDefaultWindow(380, 800), true);
  assert.equal(isLegacyDefaultWindow(500, 800), false);
  const legacy = normalizeSettings({ windowWidth: 380, windowHeight: 680, windowX: 12, windowY: 20 });
  assert.equal(legacy.windowWidth, null);
  assert.equal(legacy.windowHeight, null);
  assert.equal(legacy.windowX, 12);
  const custom = normalizeSettings({ windowWidth: 500, windowHeight: 800 });
  assert.equal(custom.windowWidth, 500);
  assert.equal(custom.windowHeight, 800);
  const primary = { x: 0, y: 0, width: 1920, height: 1080 };
  const opened = restoreWindowRect(
    { x: 40, y: 40, width: null, height: null },
    [primary],
    primary,
    { width: WINDOW_WIDTH, height: WINDOW_HEIGHT },
    { width: WINDOW_MIN_WIDTH, height: WINDOW_MIN_HEIGHT },
  );
  assert.equal(opened.width, 300);
  assert.equal(opened.height, 304);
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
    { width: WINDOW_WIDTH, height: WINDOW_HEIGHT },
    min,
  );
  assert.equal(offscreen.x, 1920 - WINDOW_WIDTH - 24);
  assert.equal(offscreen.y, 1080 - WINDOW_HEIGHT - 24);
});

test("each edge and corner resizes without crossing the minimum size", () => {
  const start = { x: 100, y: 100, width: 400, height: 600 };
  const min = { width: WINDOW_MIN_WIDTH, height: WINDOW_MIN_HEIGHT };
  assert.deepEqual(resizeBounds(start, 40, 0, "e", min), { x: 100, y: 100, width: 440, height: 600 });
  const corner = resizeBounds(start, -30, 10, "sw", min);
  assert.equal(corner.x, 70);
  assert.equal(corner.width, 430);
  assert.equal(corner.height, 610);
  const limited = resizeBounds(start, 200, 0, "w", min);
  assert.equal(limited.width, WINDOW_MIN_WIDTH);
  assert.equal(limited.x, 100 + 400 - WINDOW_MIN_WIDTH);
  const north = resizeBounds(start, 0, 400, "n", min);
  assert.equal(north.height, WINDOW_MIN_HEIGHT);
  assert.equal(north.y, 100 + 600 - WINDOW_MIN_HEIGHT);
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
    heartRateDeviceId: null,
    heartRateDeviceName: null,
    overlayEnabled: false,
    overlayOpacity: 100,
    overlayClickThrough: false,
    overlayShortcut: "CommandOrControl+Shift+H",
    alwaysOnTop: false,
    aboveFullscreen: false,
    showOnScreensaver: false,
    showOnLockScreen: false,
    everyDesktop: false,
    demoMode: true,
    refreshIntervalMinutes: 15,
    connected: false,
    secretSaved: false,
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
  assert.equal(view.sleepRingPercent, 91);
  assert.equal(view.banner, "Enter a Client ID.");
  assert.equal(view.zone, "green");
  assert.equal(view.recoveryText, "78");
  assert.equal(view.updatedLabel, "Updated just now");

  state.connectionError = null;
  state.busy = true;
  assert.equal(present(state, now).updatedLabel, "Updating…");
});
