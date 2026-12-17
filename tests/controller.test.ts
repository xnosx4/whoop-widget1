import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { REDIRECT_URI, WHOOP_SCOPES } from "../src/shared/constants";
import type { HostedEndpoint } from "../src/shared/hosted";
import { DEMO_METRICS } from "../src/shared/dashboard";
import type { PersistedSettings } from "../src/shared/settings";
import { CallbackError, OfflineError } from "../src/shared/errors";
import type { Metrics } from "../src/shared/types";
import type { CallbackWait } from "../src/main/contracts";
import { WidgetController, type ControllerDeps } from "../src/main/controller";
import { MemorySecretStore } from "../src/main/memory-stores";
import { SettingsStore } from "../src/main/settings-store";

function harness(preset?: Partial<PersistedSettings>, options?: { hosted?: HostedEndpoint | null }) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "whoop-controller-"));
  const file = path.join(dir, "settings.json");
  const store = new SettingsStore(file);
  if (preset) store.save({ ...store.load(), ...preset });
  const secrets = new MemorySecretStore();
  const calls = { opened: "", cancelled: 0, loads: 0, code: "", fail: false };
  let connected = false;
  const deps: ControllerDeps = {
    store,
    secrets,
    now: () => Date.parse("2026-04-02T12:00:00.000Z"),
    createState: () => "state123",
    openBrowser: async (url) => {
      calls.opened = url;
    },
    listenForCallback: async () => {
      const wait: CallbackWait = {
        port: 8765,
        result: Promise.resolve({ code: "auth-code" }),
        cancel() {
          calls.cancelled += 1;
        },
      };
      return wait;
    },
    session: {
      async hasTokens() {
        return connected;
      },
      async exchangeAuthorizationCode(code: string) {
        calls.code = code;
        connected = true;
      },
      async disconnect() {
        connected = false;
        calls.code = "";
      },
    },
    client: {
      async loadMetrics(): Promise<Metrics> {
        calls.loads += 1;
        if (calls.fail) throw new OfflineError("Couldn't reach WHOOP. Check your connection.");
        return { ...DEMO_METRICS, recovery: 80, profileName: "John" };
      },
    },
    hosted: options?.hosted,
  };
  const controller = new WidgetController(deps);
  return {
    dir,
    file,
    store,
    secrets,
    calls,
    controller,
    deps,
    setConnected(value: boolean) {
      connected = value;
    },
  };
}

test("demo mode is the default and does not call WHOOP", async () => {
  const { dir, controller, calls } = harness();
  try {
    const initial = await controller.init();
    assert.equal(initial.demoMode, true);
    assert.equal(initial.dashboard.source, "demo");
    assert.equal(initial.dashboard.recovery, 78);
    assert.equal(initial.redirectUri, REDIRECT_URI);
    const refreshed = await controller.refresh();
    assert.equal(calls.loads, 0);
    assert.equal(refreshed.dashboard.source, "demo");
    assert.equal(refreshed.dashboard.updatedAt, "2026-04-02T12:00:00.000Z");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("credentials stay out of the settings file and connect loads live data", async () => {
  const { dir, file, controller, calls, store, secrets } = harness();
  try {
    await controller.init();
    await controller.saveCredentials("client-id", "super-secret-value");
    await controller.saveCredentials("client-id", "   ");
    assert.equal(await secrets.getClientSecret(), "super-secret-value");
    const text = fs.readFileSync(file, "utf8");
    assert.equal(text.includes("super-secret-value"), false);
    assert.equal(text.includes("client-id"), true);

    const state = await controller.connect();
    const url = new URL(calls.opened);
    assert.equal(url.searchParams.get("client_id"), "client-id");
    assert.equal(url.searchParams.get("redirect_uri"), REDIRECT_URI);
    assert.equal(url.searchParams.get("state"), "state123");
    const scope = url.searchParams.get("scope") ?? "";
    for (const item of WHOOP_SCOPES) assert.ok(scope.split(" ").includes(item));
    assert.equal(calls.code, "auth-code");
    assert.equal(calls.cancelled, 0);
    assert.equal(state.connected, true);
    assert.equal(state.demoMode, false);
    assert.equal(state.dashboard.source, "live");
    assert.equal(state.dashboard.recovery, 80);
    assert.equal(state.dashboard.profileName, "John");
    assert.equal(state.authMode, "own");
    assert.equal(store.load().authMode, "own");
    assert.equal(store.load().cache?.metrics.recovery, 80);

    calls.fail = true;
    const offline = await controller.refresh();
    assert.equal(offline.dashboard.source, "cache");
    assert.equal(offline.dashboard.status, "offline");
    assert.equal(offline.dashboard.recovery, 80);
    assert.match(offline.dashboard.errorMessage ?? "", /offline/i);

    const disconnected = await controller.disconnect();
    assert.equal(disconnected.connected, false);
    assert.equal(disconnected.demoMode, true);
    assert.equal(disconnected.dashboard.source, "demo");
    assert.equal(store.load().cache, null);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("preferences persist and failed sign-in stays in demo mode", async () => {
  const { dir, controller, store, deps, calls } = harness();
  try {
    await controller.init();
    const badInterval = await controller.setRefreshInterval(7);
    assert.match(badInterval.connectionError ?? "", /interval/i);
    assert.equal(badInterval.refreshIntervalMinutes, 15);
    const interval = await controller.setRefreshInterval(30);
    assert.equal(interval.refreshIntervalMinutes, 30);
    assert.equal(interval.connectionError, null);
    const pinned = await controller.setAlwaysOnTop(true);
    assert.equal(pinned.alwaysOnTop, true);
    controller.setWindowPosition(120.4, 80.6);
    controller.setWindowPosition(Number.NaN, 10);
    assert.equal(store.load().windowX, 120);
    assert.equal(store.load().windowY, 81);
    assert.equal(store.load().alwaysOnTop, true);
    assert.equal(store.load().refreshIntervalMinutes, 30);
    const shown = await controller.setPresence({
      aboveFullscreen: true,
      showOnScreensaver: true,
      showOnLockScreen: true,
      everyDesktop: true,
    });
    assert.equal(shown.aboveFullscreen, true);
    assert.equal(shown.showOnScreensaver, true);
    assert.equal(shown.showOnLockScreen, true);
    assert.equal(shown.everyDesktop, true);
    assert.equal(shown.connectionError, null);
    assert.equal(store.load().showOnScreensaver, true);

    const needsDemo = await controller.setDemoMode(false);
    assert.equal(needsDemo.demoMode, false);
    assert.match(needsDemo.dashboard.errorMessage ?? "", /Demo Mode/);
    assert.equal(calls.loads, 0);

    deps.openBrowser = async () => {
      throw new Error("browser missing");
    };
    deps.listenForCallback = async () => ({
      port: 8765,
      result: new Promise<{ code: string }>(() => undefined),
      cancel() {
        calls.cancelled += 1;
      },
    });
    await controller.saveCredentials("client-id", "super-secret-value");
    await controller.setDemoMode(true);
    const failed = await controller.connect();
    assert.match(failed.connectionError ?? "", /browser/i);
    assert.equal(failed.demoMode, true);
    assert.equal(calls.cancelled, 1);

    deps.listenForCallback = async () => {
      throw new CallbackError("Port 8765 is already in use. Close the other program using it, then try Connect WHOOP again.");
    };
    const busy = await controller.connect();
    assert.match(busy.connectionError ?? "", /8765/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("hosted connect uses the shipped client id and a missing helper stays disconnected", async () => {
  const ready = harness(undefined, { hosted: { clientId: "public-client-id", workerUrl: "https://oauth.example.test" } });
  try {
    await ready.controller.init();
    assert.equal(ready.controller.getState().hostedReady, true);
    assert.equal(ready.controller.getState().authMode, "hosted");
    const state = await ready.controller.connect("hosted");
    const url = new URL(ready.calls.opened);
    assert.equal(url.searchParams.get("client_id"), "public-client-id");
    assert.equal(url.searchParams.get("redirect_uri"), REDIRECT_URI);
    assert.equal(state.connected, true);
    assert.equal(state.authMode, "hosted");
    assert.equal(ready.store.load().authMode, "hosted");
    assert.equal(await ready.secrets.getClientSecret(), null);
  } finally {
    fs.rmSync(ready.dir, { recursive: true, force: true });
  }

  const shipped = harness();
  try {
    await shipped.controller.init();
    assert.equal(shipped.controller.getState().hostedReady, true);
    const state = await shipped.controller.connect("hosted");
    const url = new URL(shipped.calls.opened);
    assert.equal(url.searchParams.get("client_id"), "85253aa8-cddd-4010-ae62-ef4ea4640492");
    assert.equal(state.connected, true);
    assert.equal(state.authMode, "hosted");
  } finally {
    fs.rmSync(shipped.dir, { recursive: true, force: true });
  }

  const missing = harness(undefined, { hosted: null });
  try {
    await missing.controller.init();
    const state = await missing.controller.connect("hosted");
    assert.equal(missing.calls.opened, "");
    assert.match(state.connectionError ?? "", /not set up/i);
    assert.equal(state.connected, false);
    assert.equal(state.authMode, "hosted");
  } finally {
    fs.rmSync(missing.dir, { recursive: true, force: true });
  }
});

test("a failed hosted sign-in keeps an existing own-app connection mode", async () => {
  const { dir, controller, store, deps } = harness(
    { authMode: "own", clientId: "legacy-client" },
    { hosted: { clientId: "public-client-id", workerUrl: "https://oauth.example.test" } },
  );
  try {
    await controller.init();
    deps.openBrowser = async () => {
      throw new Error("browser missing");
    };
    const failed = await controller.connect("hosted");
    assert.match(failed.connectionError ?? "", /browser/i);
    assert.equal(failed.authMode, "own");
    assert.equal(store.load().authMode, "own");
    assert.equal(store.load().clientId, "legacy-client");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("a newer lock screen cache replaces the saved day", async () => {
  const older = "2026-04-02T10:00:00.000Z";
  const newer = "2026-04-02T11:00:00.000Z";
  const { dir, controller, setConnected } = harness({
    demoMode: false,
    cache: { updatedAt: older, metrics: { ...DEMO_METRICS, recovery: 40 } },
  });
  try {
    setConnected(true);
    const initial = await controller.init();
    assert.equal(initial.dashboard.recovery, 40);
    controller.adoptExternalCache({ updatedAt: newer, metrics: { ...DEMO_METRICS, recovery: 90 } });
    assert.equal(controller.getState().dashboard.recovery, 90);
    assert.equal(controller.getState().dashboard.source, "cache");
    controller.adoptExternalCache({ updatedAt: older, metrics: { ...DEMO_METRICS, recovery: 10 } });
    assert.equal(controller.getState().dashboard.recovery, 90);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
