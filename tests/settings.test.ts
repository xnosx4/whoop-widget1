import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { defaultSettings, normalizeSettings } from "../src/shared/settings";
import { SettingsStore } from "../src/main/settings-store";
import { defaultWindowPosition, positionIsVisible } from "../src/shared/window-placement";
import { present } from "../src/shared/present";
import { demoDashboard } from "../src/shared/dashboard";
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
    screensaverMinutes: 7,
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
  assert.equal(settings.everyScreen, false);
  assert.equal(settings.screensaverMinutes, 0);
  assert.equal(settings.clientId, "app-id");
  assert.equal(settings.windowX, 13);
  assert.equal(settings.windowY, null);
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

test("presentation falls back to calories and surfaces connection errors", () => {
  const now = Date.parse("2026-04-02T12:00:00.000Z");
  const dashboard = demoDashboard(new Date(now).toISOString());
  dashboard.respiratoryRate = null;
  dashboard.calories = 1800;
  const state: AppState = {
    dashboard,
    alwaysOnTop: false,
    aboveFullscreen: false,
    showOnScreensaver: false,
    showOnLockScreen: false,
    everyDesktop: false,
    everyScreen: false,
    screensaverMinutes: 0,
    screensaverActive: false,
    demoMode: true,
    refreshIntervalMinutes: 15,
    connected: false,
    secretSaved: false,
    clientId: "",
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
