/**
 * Electron entry: frameless window, tray, and the local WHOOP sign-in server.
 * The page talks to this process only through the preload bridge.
 */
import { app, BrowserWindow, Menu, Tray, clipboard, ipcMain, nativeImage, powerMonitor, screen, session as electronSession, shell } from "electron";
import fs from "fs";
import path from "path";
import { CHANNELS } from "../shared/channels";
import { APP_USER_MODEL_ID, CALLBACK_PORT, DASHBOARD_HEIGHT, DASHBOARD_WIDTH, STORE_PROTOCOL, STORE_REDIRECT_URI, REDIRECT_URI, WINDOW_HEIGHT, WINDOW_MIN_HEIGHT, WINDOW_MIN_WIDTH, WINDOW_WIDTH } from "../shared/constants";
import { isRecord } from "../shared/parse";
import { presenceLevel } from "../shared/presence";
import { roundRecovery } from "../shared/recovery";
import { normalizeShortcut } from "../shared/settings";
import type { AppState } from "../shared/types";
import { isResizeEdge, resizeBounds, restoreWindowRect, type Rect, type ResizeEdge } from "../shared/window-placement";
import type { ResizeGesture } from "../shared/bridge";
import { startAppLog, appLog } from "./app-log";
import { bpmOverlayWindow, createBpmOverlay, registerOverlayShortcut, syncBpmOverlay, unregisterOverlayShortcut } from "./bpm-overlay";
import { listenForCallback } from "./callback-server";
import { CallbackError } from "../shared/errors";
import { parseOAuthRedirect } from "../shared/oauth";
import type { CallbackWait } from "./contracts";
import { WidgetController } from "./controller";
import { createWindowsProtector } from "./dpapi";
import { createSecureStores } from "./secure-store";
import { SettingsStore } from "./settings-store";
import { buildTrayMenu } from "./tray";
import { createSyncingTokenRepository, createWidgetShare, type WidgetShare } from "./widget-share-store";
import { WhoopClient } from "./whoop-client";
import { WhoopSession } from "./whoop-session";

const screenshotPath = readArg("--screenshot");
if (screenshotPath) {
  app.disableHardwareAcceleration();
  app.commandLine.appendSwitch("disable-gpu");
  app.commandLine.appendSwitch("no-sandbox");
}

app.setName("Strap Stats");
// Keep the existing data folder so a PC that already signed in does not lose its tokens.
app.setPath("userData", path.join(app.getPath("appData"), "WHOOP Widget"));
app.setAppUserModelId(APP_USER_MODEL_ID);

let win: BrowserWindow | null = null;
let tray: Tray | null = null;
let quitting = false;
let timer: NodeJS.Timeout | null = null;
let armedFor = 0;
let latestState: AppState | null = null;
let moveTimer: NodeJS.Timeout | null = null;
let syncShare: () => Promise<void> = async () => {};
let beforeRefresh: () => Promise<void> = async () => {};
let closeShareWatch: () => void = () => {};
let deliverProtocol: (url: string) => void = () => {};

function listenForProtocol(expectedState: string): Promise<CallbackWait> {
  const timeoutMs = 3 * 60 * 1000;
  let cancel = () => {};
  const result = new Promise<{ code: string }>((resolve, reject) => {
    const timer = setTimeout(() => {
      deliverProtocol = () => {};
      reject(new CallbackError("WHOOP sign-in timed out. Try Connect again."));
    }, timeoutMs);
    cancel = () => {
      clearTimeout(timer);
      deliverProtocol = () => {};
      reject(new CallbackError("WHOOP sign-in was cancelled."));
    };
    deliverProtocol = (url) => {
      clearTimeout(timer);
      deliverProtocol = () => {};
      try {
        resolve(parseOAuthRedirect(url, expectedState));
      } catch (error) {
        reject(error);
      }
    };
  });
  return Promise.resolve({ port: 0, result, cancel });
}

function enableAutostartOnce(userData: string): void {
  if (!app.isPackaged || process.platform !== "win32" || process.windowsStore) return;
  var renamed = path.join(userData, "login-item-strap-stats");
  if (fs.existsSync(renamed)) return;
  fs.mkdirSync(userData, { recursive: true });
  app.setLoginItemSettings({ openAtLogin: false, name: "WHOOP Widget" });
  app.setLoginItemSettings({ openAtLogin: true, name: "Strap Stats" });
  fs.writeFileSync(path.join(userData, "login-item-initialized"), "1\n");
  fs.writeFileSync(renamed, "1\n");
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on("second-instance", (_event, argv) => {
    const url = argv.find((arg) => arg.startsWith(`${STORE_PROTOCOL}:`));
    if (url) deliverProtocol(url);
    revealWindow();
  });
  app.whenReady().then(() => {
    void start();
  });
}

function installAppMenu(): void {
  Menu.setApplicationMenu(
    Menu.buildFromTemplate([
      {
        label: "File",
        submenu: [{ label: "Quit", accelerator: "CommandOrControl+Q", click: () => quitApp() }],
      },
    ]),
  );
}

async function start(): Promise<void> {
  installAppMenu();
  const userData = app.getPath("userData");
  startAppLog(userData);
  enableAutostartOnce(userData);
  const settingsStore = new SettingsStore(path.join(userData, "settings.json"));
  const secure = createSecureStores(path.join(userData, "secrets"));
  const share: WidgetShare | null =
    process.platform === "win32"
      ? createWidgetShare({ directory: userData, protector: createWindowsProtector() })
      : null;
  const tokens = share
    ? createSyncingTokenRepository({
        inner: secure.tokens,
        share,
        generationFile: path.join(userData, "secrets", "token-generation.json"),
      })
    : secure.tokens;
  const storeSignIn = process.platform === "win32" && process.windowsStore === true;
  const redirectUri = storeSignIn ? STORE_REDIRECT_URI : REDIRECT_URI;
  const session = new WhoopSession({
    tokens,
    redirectUri,
    exclusive: share ? (run) => share.exclusive(run) : undefined,
    credentials: async () => {
      const settings = settingsStore.load();
      const clientSecret = await secure.secrets.getClientSecret();
      if (!settings.clientId || !clientSecret) return null;
      return { clientId: settings.clientId, clientSecret };
    },
  });
  const controller = new WidgetController({
    store: settingsStore,
    secrets: secure.secrets,
    session,
    client: new WhoopClient(session),
    openBrowser: (url) => shell.openExternal(url),
    redirectUri,
    listenForCallback: (expectedState) =>
      storeSignIn
        ? listenForProtocol(expectedState)
        : listenForCallback({
            port: CALLBACK_PORT,
            expectedState,
            timeoutMs: 3 * 60 * 1000,
            bindIpv6: true,
          }),
  });

  await controller.init();
  if (share) {
    try {
      const snap = await share.read();
      controller.adoptExternalCache(snap?.cache ?? null);
    } catch {
      console.error("[whoop-widget] Couldn't read the lock screen share.");
    }
    closeShareWatch = share.watch(() => {
      void share
        .read()
        .then((doc) => controller.adoptExternalCache(doc?.cache ?? null))
        .catch(() => undefined);
    });
  }
  syncShare = async () => {
    if (!share) return;
    try {
      const settings = settingsStore.load();
      const clientSecret = (await secure.secrets.getClientSecret()) ?? "";
      await share.publishMetadata({
        clientId: settings.clientId,
        clientSecret,
        demoMode: settings.demoMode,
        refreshIntervalMinutes: settings.refreshIntervalMinutes,
        cache: settings.cache,
      });
    } catch {
      console.error("[whoop-widget] Couldn't update the lock screen share.");
    }
  };
  beforeRefresh = async () => {
    if (!share) return;
    try {
      const snap = await share.read();
      controller.adoptExternalCache(snap?.cache ?? null);
    } catch {
      console.error("[whoop-widget] Couldn't read the lock screen share.");
    }
  };
  controller.onChange = (state) => publish(state, controller);
  electronSession.defaultSession.setPermissionRequestHandler((_webContents, _permission, callback) => {
    callback(true);
  });
  createWindow(controller);
  createBpmOverlay({
    controller,
    screenshot: screenshotPath != null,
    isQuitting: () => quitting,
    getState: () => latestState,
  });
  attachBluetoothPicker();
  createTray(controller);
  publish(controller.getState(), controller);
  wireIpc(controller);
  watchPresence(controller);

  win?.once("ready-to-show", () => {
    win?.show();
  });

  await controller.refresh();

  if (screenshotPath && win) {
    await captureAndQuit(win, screenshotPath);
  }
}

function createWindow(controller: WidgetController): void {
  const settings = controller.getSettings();
  const frame = initialFrame(settings);
  lastNormal = frame.rect;
  const workArea = screen.getPrimaryDisplay().workArea;
  win = new BrowserWindow({
    width: frame.rect.width,
    height: frame.rect.height,
    minWidth: Math.min(WINDOW_MIN_WIDTH, workArea.width),
    minHeight: Math.min(WINDOW_MIN_HEIGHT, workArea.height),
    x: frame.rect.x,
    y: frame.rect.y,
    useContentSize: true,
    show: false,
    transparent: true,
    frame: false,
    thickFrame: true,
    roundedCorners: true,
    resizable: true,
    maximizable: true,
    fullscreenable: false,
    minimizable: true,
    skipTaskbar: false,
    alwaysOnTop: settings.alwaysOnTop,
    backgroundColor: "#ff07080a",
    autoHideMenuBar: true,
    hasShadow: false,
    icon: path.join(__dirname, "../assets/icon.png"),
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
    },
  });

  win.setMenuBarVisibility(false);
  if (process.platform === "win32") {
    const icon = path.join(__dirname, "../assets/icon.ico");
    const command = app.isPackaged ? `"${process.execPath}"` : `"${process.execPath}" "${app.getAppPath()}"`;
    win.setAppDetails({
      appId: APP_USER_MODEL_ID,
      appIconPath: fs.existsSync(icon) ? icon : undefined,
      relaunchCommand: command,
      relaunchDisplayName: "Strap Stats",
    });
  }
  win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  win.webContents.on("will-navigate", (event) => event.preventDefault());

  const saveFrame = () => {
    if (moveTimer) clearTimeout(moveTimer);
    moveTimer = setTimeout(() => rememberWindow(controller), 200);
  };
  win.on("moved", saveFrame);
  win.on("resized", saveFrame);
  win.on("maximize", () => rememberWindow(controller));
  win.on("unmaximize", () => rememberWindow(controller));
  if (frame.maximized) win.maximize();

  win.on("close", (event) => {
    if (quitting || screenshotPath) return;
    event.preventDefault();
    win?.minimize();
  });

  win.on("show", () => {
    if (latestState) publish(latestState, controller);
  });
  win.on("hide", () => {
    if (latestState) publish(latestState, controller);
  });

  if (process.env.WHOOP_DEVTOOLS === "1" && !screenshotPath) {
    win.webContents.openDevTools({ mode: "detach" });
  }
  if (screenshotPath) {
    win.webContents.on("console-message", (event) => {
      console.error(`[renderer] ${event.message}`);
    });
  }

  void win.loadFile(path.join(__dirname, "../renderer/index.html"));
}

function initialFrame(settings: ReturnType<WidgetController["getSettings"]>): { rect: Rect; maximized: boolean } {
  const areas = screen.getAllDisplays().map((display) => display.workArea);
  const primary = screen.getPrimaryDisplay().workArea;
  return {
    rect: restoreWindowRect(
      {
        x: settings.windowX,
        y: settings.windowY,
        width: settings.windowWidth,
        height: settings.windowHeight,
      },
      areas,
      primary,
      { width: WINDOW_WIDTH, height: WINDOW_HEIGHT },
      { width: WINDOW_MIN_WIDTH, height: WINDOW_MIN_HEIGHT },
    ),
    maximized: settings.windowMaximized,
  };
}

let lastNormal: Rect = { x: 0, y: 0, width: WINDOW_WIDTH, height: WINDOW_HEIGHT };
let resizeDrag: { edge: ResizeEdge; startX: number; startY: number; bounds: Rect } | null = null;

function expandToDashboard(controller: WidgetController): void {
  if (!win || win.isDestroyed() || win.isMaximized()) return;
  const current = win.getContentBounds();
  const areas = screen.getAllDisplays().map((display) => display.workArea);
  const primary = screen.getPrimaryDisplay().workArea;
  const rect = restoreWindowRect(
    {
      x: current.x,
      y: current.y,
      width: Math.max(current.width, DASHBOARD_WIDTH),
      height: Math.max(current.height, DASHBOARD_HEIGHT),
    },
    areas,
    primary,
    { width: DASHBOARD_WIDTH, height: DASHBOARD_HEIGHT },
    { width: WINDOW_MIN_WIDTH, height: WINDOW_MIN_HEIGHT },
  );
  win.setContentBounds(rect);
  rememberWindow(controller);
}

function rememberWindow(controller: WidgetController): void {
  if (!win || win.isDestroyed() || screenshotPath) return;
  const maximized = win.isMaximized();
  if (!maximized) {
    const bounds = win.getContentBounds();
    lastNormal = { x: bounds.x, y: bounds.y, width: bounds.width, height: bounds.height };
  }
  controller.setWindowPosition(lastNormal.x, lastNormal.y, {
    width: lastNormal.width,
    height: lastNormal.height,
    maximized,
  });
}

function readResizeGesture(value: unknown): ResizeGesture | null {
  if (!isRecord(value)) return null;
  if (value.phase !== "start" && value.phase !== "move" && value.phase !== "end") return null;
  if (typeof value.edge !== "string" || !isResizeEdge(value.edge)) return null;
  if (typeof value.x !== "number" || typeof value.y !== "number") return null;
  if (!Number.isFinite(value.x) || !Number.isFinite(value.y)) return null;
  return { phase: value.phase, edge: value.edge, x: value.x, y: value.y };
}

function onResizeGesture(controller: WidgetController, gesture: ResizeGesture): void {
  if (!win || win.isDestroyed()) return;
  if (gesture.phase === "end") {
    resizeDrag = null;
    rememberWindow(controller);
    return;
  }
  if (gesture.phase === "start") {
    if (win.isMaximized()) win.unmaximize();
    const bounds = win.getContentBounds();
    resizeDrag = { edge: gesture.edge, startX: gesture.x, startY: gesture.y, bounds };
    return;
  }
  if (!resizeDrag || resizeDrag.edge !== gesture.edge) return;
  const [minWidth, minHeight] = win.getMinimumSize();
  const next = resizeBounds(
    resizeDrag.bounds,
    gesture.x - resizeDrag.startX,
    gesture.y - resizeDrag.startY,
    resizeDrag.edge,
    { width: minWidth, height: minHeight },
  );
  win.setContentBounds(next);
}

function createTray(controller: WidgetController): void {
  try {
    const image = nativeImage.createFromPath(path.join(__dirname, "../assets/tray.png"));
    if (image.isEmpty()) return;
    tray = new Tray(image.resize({ width: 32, height: 32 }));
    tray.setToolTip("Strap Stats");
    tray.on("click", () => {
      win?.show();
      win?.focus();
    });
    publish(controller.getState(), controller);
  } catch {
    console.error("[whoop-widget] Tray icon unavailable.");
  }
}

function applyPresence(state: AppState): void {
  if (!win || win.isDestroyed()) return;
  const level = presenceLevel(state);
  try {
    win.setAlwaysOnTop(level.onTop, level.level);
  } catch {
    win.setAlwaysOnTop(level.onTop);
  }
  try {
    win.setVisibleOnAllWorkspaces(state.everyDesktop, {
      visibleOnFullScreen: state.aboveFullscreen || state.showOnScreensaver,
    });
  } catch {
    /* Some window managers have no virtual desktops. */
  }
}

function watchPresence(controller: WidgetController): void {
  if (screenshotPath) return;
  const refreshAfter = (reason: string) => {
    appLog(`refresh on ${reason}`);
    void controller.refresh().catch((error: unknown) => {
      const message = error instanceof Error ? error.message : "unknown";
      appLog(`refresh on ${reason} failed ${message}`);
    });
  };
  powerMonitor.on("resume", () => refreshAfter("resume"));
  powerMonitor.on("unlock-screen", () => {
    refreshAfter("unlock-screen");
    const state = controller.getState();
    if (!state.showOnLockScreen || !win || win.isDestroyed()) return;
    win.show();
    win.focus();
  });
  powerMonitor.on("lock-screen", () => {
    const state = controller.getState();
    if (!state.showOnLockScreen || !win || win.isDestroyed()) return;
    try {
      win.setAlwaysOnTop(true, "screen-saver");
      win.showInactive();
    } catch {
      /* The secure desktop may reject the window. It is shown again on unlock. */
    }
  });
}

function publish(state: AppState, controller: WidgetController): void {
  latestState = state;
  applyPresence(state);
  for (const window of BrowserWindow.getAllWindows()) {
    if (window.isDestroyed() || window === bpmOverlayWindow()) continue;
    window.webContents.send(CHANNELS.stateEvent, state);
  }
  syncBpmOverlay(state);
  arm(state.refreshIntervalMinutes, controller);
  void syncShare();
  if (!tray || !win) return;
  const recovery = roundRecovery(state.dashboard.recovery);
  tray.setToolTip(recovery == null ? "Strap Stats" : `Strap Stats · Recovery ${recovery}%`);
  tray.setContextMenu(
    buildTrayMenu({
      visible: win.isVisible(),
      alwaysOnTop: state.alwaysOnTop,
      opacity: state.opacity,
      aboveFullscreen: state.aboveFullscreen,
      showOnScreensaver: state.showOnScreensaver,
      showOnLockScreen: state.showOnLockScreen,
      everyDesktop: state.everyDesktop,
      demoMode: state.demoMode,
      overlayEnabled: state.overlayEnabled,
      overlayClickThrough: state.overlayClickThrough,
      onToggleVisible: () => revealWindow(),
      onAlwaysOnTop: (value) => {
        void controller.setAlwaysOnTop(value);
      },
      onOpacity: (percent) => {
        void controller.setOpacity(percent);
      },
      onPresence: (key, value) => {
        void controller.setPresence({ [key]: value });
      },
      onRefresh: () => {
        void controller.refresh();
      },
      onDemoMode: (value) => {
        void controller.setDemoMode(value);
      },
      onOverlay: (value) => {
        controller.setOverlayEnabled(value);
      },
      onOverlayClickThrough: (value) => {
        controller.setOverlayClickThrough(value);
      },
      onSettings: () => {
        revealWindow();
        win?.webContents.send(CHANNELS.openSettingsEvent);
      },
      onQuit: () => quitApp(),
    }),
  );
}

function arm(minutes: number, controller: WidgetController): void {
  if (timer && armedFor === minutes) return;
  if (timer) clearInterval(timer);
  armedFor = minutes;
  timer = setInterval(() => {
    void beforeRefresh().then(() => controller.refresh());
  }, minutes * 60_000);
}

function revealWindow(): void {
  if (!win || win.isDestroyed()) return;
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
}

function quitApp(): void {
  quitting = true;
  app.quit();
}

let bluetoothCallback: ((deviceId: string) => void) | null = null;

function attachBluetoothPicker(): void {
  if (!win) return;
  win.webContents.on("select-bluetooth-device", (event, devices, callback) => {
    event.preventDefault();
    bluetoothCallback = callback;
    const list = devices.map((device) => ({
      id: device.deviceId,
      name: device.deviceName || "Unknown strap",
    }));
    win?.webContents.send(CHANNELS.bluetoothDevices, list);
  });
}

function chooseBluetooth(id: string): void {
  const callback = bluetoothCallback;
  bluetoothCallback = null;
  callback?.(id);
}

function cancelBluetooth(): void {
  const callback = bluetoothCallback;
  bluetoothCallback = null;
  callback?.("");
}

function wireIpc(controller: WidgetController): void {
  ipcMain.handle(CHANNELS.getState, () => controller.getState());
  ipcMain.handle(CHANNELS.refresh, () => controller.refresh());
  ipcMain.handle(CHANNELS.alwaysOnTop, (_event, value: unknown) => controller.setAlwaysOnTop(value === true));
  ipcMain.handle(CHANNELS.opacity, (_event, value: unknown) =>
    controller.setOpacity(typeof value === "number" ? value : Number(value)),
  );
  ipcMain.handle(CHANNELS.presence, (_event, patch: unknown) => controller.setPresence(patch));
  ipcMain.handle(CHANNELS.demoMode, (_event, value: unknown) => controller.setDemoMode(value === true));
  ipcMain.handle(CHANNELS.interval, (_event, value: unknown) =>
    controller.setRefreshInterval(typeof value === "number" ? value : Number.NaN),
  );
  ipcMain.handle(CHANNELS.saveCredentials, (_event, payload: unknown) => {
    const clientId = isRecord(payload) && typeof payload.clientId === "string" ? payload.clientId : "";
    const clientSecret = isRecord(payload) && typeof payload.clientSecret === "string" ? payload.clientSecret : "";
    return controller.saveCredentials(clientId, clientSecret);
  });
  ipcMain.handle(CHANNELS.connect, () => controller.connect());
  ipcMain.handle(CHANNELS.disconnect, () => controller.disconnect());
  ipcMain.handle(CHANNELS.hide, () => {
    if (!win || win.isDestroyed() || win.isMinimized()) return;
    win.minimize();
  });
  ipcMain.handle(CHANNELS.expand, () => expandToDashboard(controller));
  ipcMain.on(CHANNELS.resize, (_event, payload: unknown) => {
    const gesture = readResizeGesture(payload);
    if (gesture) onResizeGesture(controller, gesture);
  });
  ipcMain.on(CHANNELS.maximize, () => {
    if (!win || win.isDestroyed()) return;
    if (win.isMaximized()) win.unmaximize();
    else win.maximize();
  });
  ipcMain.handle(CHANNELS.heartRateDevice, (_event, payload: unknown) => {
    const id = isRecord(payload) && (typeof payload.id === "string" || payload.id === null) ? payload.id : null;
    const name = isRecord(payload) && typeof payload.name === "string" ? payload.name : null;
    return controller.setHeartRateDevice(typeof id === "string" ? id : null, name);
  });
  ipcMain.handle(CHANNELS.overlayEnabled, (_event, value: unknown) => controller.setOverlayEnabled(value === true));
  ipcMain.handle(CHANNELS.overlayOpacity, (_event, value: unknown) =>
    controller.setOverlayOpacity(typeof value === "number" ? value : Number(value)),
  );
  ipcMain.handle(CHANNELS.overlayClickThrough, (_event, value: unknown) => controller.setOverlayClickThrough(value === true));
  ipcMain.handle(CHANNELS.overlayShortcut, (_event, value: unknown) => {
    const shortcut = normalizeShortcut(value);
    if (!registerOverlayShortcut(shortcut)) {
      return { ok: false, message: "That shortcut is already used or isn't valid.", state: controller.getState() };
    }
    return { ok: true, message: null, state: controller.setOverlayShortcut(shortcut) };
  });
  ipcMain.on(CHANNELS.bluetoothChoose, (_event, id: unknown) => {
    if (typeof id === "string") chooseBluetooth(id);
  });
  ipcMain.on(CHANNELS.bluetoothCancel, () => cancelBluetooth());
  ipcMain.handle(CHANNELS.copyText, (_event, value: unknown) => {
    if (typeof value === "string") clipboard.writeText(value.slice(0, 500));
  });
}

async function captureAndQuit(window: BrowserWindow, destArg: string): Promise<void> {
  try {
    window.show();
    await window.webContents.executeJavaScript(`
      new Promise((resolve, reject) => {
        const start = Date.now();
        const tick = () => {
          if (document.body && document.body.dataset.ready === "1") {
            const fonts = document.fonts;
            if (fonts && fonts.ready) fonts.ready.then(() => resolve(true)).catch(() => resolve(true));
            else resolve(true);
            return;
          }
          if (Date.now() - start > 8000) reject(new Error("Widget did not render."));
          else setTimeout(tick, 50);
        };
        tick();
      })
    `);
    await delay(250);
    const dest = path.resolve(destArg);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    await window.webContents.executeJavaScript(`
      (() => {
        for (const id of ["settings", "health", "sleepView"]) {
          const node = document.getElementById(id);
          if (node) node.hidden = true;
        }
        const dashboard = document.getElementById("dashboard");
        const launch = document.getElementById("healthBtn");
        if (dashboard) dashboard.hidden = false;
        if (launch) launch.hidden = false;
        return "ok";
      })()
    `);
    const shotDir = path.dirname(dest);
    const shoot = async (name: string, width: number, height: number, alpha = 1) => {
      await window.webContents.executeJavaScript(`document.documentElement.style.setProperty("--card-alpha", ${JSON.stringify(String(alpha))})`);
      window.setContentSize(width, height);
      await delay(240);
      const layout = await window.webContents.executeJavaScript(`
        (() => {
          if (document.body.dataset.density !== "widget") return JSON.stringify([{ skip: true }]);
          const header = document.querySelector("header");
          const controls = document.querySelector(".controls");
          if (!header || !controls) return JSON.stringify({ error: "missing header" });
          const h = header.getBoundingClientRect();
          const c = controls.getBoundingClientRect();
          const headerShown = h.height >= 16 && Number(getComputedStyle(header).opacity) > 0.9;
          const headerFits = c.right <= window.innerWidth - 1 && c.left >= 0;
          const rows = [];
          for (const id of ["recovery", "strainGauge", "sleepGauge"]) {
            const root = document.getElementById(id);
            const disc = root && root.querySelector(".disc, .gauge-face");
            const label = root && root.querySelector(".ring-caption, .label");
            const score = root && root.querySelector(".ring-score, .gauge-value");
            const icon = root && root.querySelector(".ring-icon");
            if (!disc || !label || !score || !icon) return JSON.stringify({ error: "missing " + id });
            const d = disc.getBoundingClientRect();
            const l = label.getBoundingClientRect();
            const s = score.getBoundingClientRect();
            const i = icon.getBoundingClientRect();
            rows.push({
              id,
              labelClears: l.height > 0 && l.top >= d.bottom - 0.5,
              scoreInside: s.top >= d.top && s.bottom <= d.bottom + 0.5,
              iconInside: i.height > 0 && i.top >= d.top && i.bottom <= d.bottom + 0.5,
              headerClears: headerShown && d.top >= h.bottom - 0.5,
              headerFits,
              scoreLabelGap: Math.round(l.top - s.bottom),
            });
          }
          return JSON.stringify(rows);
        })()
      `);
      console.error("[whoop-widget] compact layout", width, height, layout);
      const parsed = JSON.parse(String(layout)) as { error?: string; skip?: boolean; labelClears?: boolean; scoreInside?: boolean; iconInside?: boolean; headerClears?: boolean; headerFits?: boolean }[];
      if (!Array.isArray(parsed) || parsed.some((row) => !row.skip && (row.error || !row.labelClears || !row.scoreInside || !row.iconInside || !row.headerClears || !row.headerFits))) {
        throw new Error(`Compact labels overlap at ${width}x${height}: ${layout}`);
      }
      fs.writeFileSync(path.join(shotDir, name), (await window.webContents.capturePage()).toPNG());
    };
    await shoot("whoop-widget-min.png", WINDOW_MIN_WIDTH, WINDOW_MIN_HEIGHT);
    await shoot("whoop-widget-mid.png", 332, 420);
    await shoot("whoop-widget-min-faded.png", WINDOW_MIN_WIDTH, WINDOW_MIN_HEIGHT, 0.2);
    await window.webContents.executeJavaScript(`document.documentElement.style.setProperty("--card-alpha", "1")`);
    await shoot("whoop-widget-medium.png", 460, 720);
    await shoot("whoop-widget-large.png", 680, 980);
    await window.webContents.executeJavaScript(`
      (() => {
        const settings = document.getElementById("settings");
        const dashboard = document.getElementById("dashboard");
        if (settings) settings.hidden = true;
        if (dashboard) dashboard.hidden = false;
        return "ok";
      })()
    `);
    window.setContentSize(380, 680);
    await delay(150);
    const scrollInfo = await window.webContents.executeJavaScript(`
      (() => {
        const dashboard = document.getElementById("dashboard");
        const launch = document.getElementById("healthBtn");
        const health = document.getElementById("health");
        if (launch) launch.hidden = false;
        if (health) health.hidden = true;
        if (dashboard) dashboard.scrollTop = 0;
        return dashboard ? dashboard.scrollHeight + " " + dashboard.clientHeight : "missing";
      })()
    `);
    console.error("[whoop-widget] dashboard scroll", scrollInfo);
    fs.writeFileSync(dest, (await window.webContents.capturePage()).toPNG());
    await window.webContents.executeJavaScript(`
      (() => {
        document.getElementById("sleepGauge")?.click();
        const view = document.getElementById("sleepView");
        if (view) view.scrollTop = 0;
        return "ok";
      })()
    `);
    window.setContentSize(400, 980);
    await delay(250);
    fs.writeFileSync(path.join(path.dirname(dest), "whoop-widget-sleep.png"), (await window.webContents.capturePage()).toPNG());
    window.setContentSize(380, 680);
    await window.webContents.executeJavaScript(`
      (() => {
        document.getElementById("sleepBack")?.click();
        return "ok";
      })()
    `);
    await window.webContents.executeJavaScript(`
      (() => {
        const dashboard = document.getElementById("dashboard");
        if (dashboard) dashboard.scrollTop = dashboard.scrollHeight;
        return "ok";
      })()
    `);
    await delay(150);
    fs.writeFileSync(path.join(path.dirname(dest), "whoop-widget-dashboard-bottom.png"), (await window.webContents.capturePage()).toPNG());
    await window.webContents.executeJavaScript(`
      (() => {
        const dashboard = document.getElementById("dashboard");
        if (dashboard) dashboard.scrollTop = 0;
        return "ok";
      })()
    `);
    await window.webContents.executeJavaScript(`
      const slider = document.getElementById("opacitySlider");
      if (slider instanceof HTMLInputElement) {
        slider.value = "50";
        slider.dispatchEvent(new Event("input", { bubbles: true }));
      }
      "ok"
    `);
    await delay(400);
    const fadedDest = path.join(path.dirname(dest), "whoop-widget-50.png");
    fs.writeFileSync(fadedDest, (await window.webContents.capturePage()).toPNG());
    await window.webContents.executeJavaScript(`
      (() => {
        const settings = document.getElementById("settings");
        const dashboard = document.getElementById("dashboard");
        if (dashboard) dashboard.hidden = true;
        if (settings) settings.hidden = false;
        const slider = document.getElementById("opacitySlider");
        if (slider) slider.scrollIntoView();
        return "ok";
      })()
    `);
    await delay(150);
    const settingsDest = path.join(path.dirname(dest), "whoop-widget-settings.png");
    fs.writeFileSync(settingsDest, (await window.webContents.capturePage()).toPNG());
    await window.webContents.executeJavaScript(`
      (() => {
        const settings = document.getElementById("settings");
        const dashboard = document.getElementById("dashboard");
        const health = document.getElementById("health");
        const launch = document.getElementById("healthBtn");
        if (settings) settings.hidden = true;
        if (dashboard) dashboard.hidden = true;
        if (launch) launch.hidden = true;
        if (health) health.hidden = false;
        return "ok";
      })()
    `);
    window.setContentSize(420, 980);
    await delay(250);
    const healthDest = path.join(path.dirname(dest), "whoop-widget-health.png");
    fs.writeFileSync(healthDest, (await window.webContents.capturePage()).toPNG());
    const overlay = bpmOverlayWindow();
    if (overlay && !overlay.isDestroyed()) {
      overlay.showInactive();
      await delay(400);
      const overlayDest = path.join(path.dirname(dest), "whoop-widget-overlay.png");
      fs.writeFileSync(overlayDest, (await overlay.webContents.capturePage()).toPNG());
    }
    quitting = true;
    app.exit(0);
  } catch (error) {
    console.error("[whoop-widget] Screenshot failed.", error);
    quitting = true;
    app.exit(1);
  }
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function readArg(flag: string): string | null {
  const prefix = `${flag}=`;
  const match = process.argv.find((arg) => arg.startsWith(prefix));
  return match ? match.slice(prefix.length) : null;
}

app.on("before-quit", () => {
  quitting = true;
  unregisterOverlayShortcut();
  if (timer) clearInterval(timer);
  closeShareWatch();
});

app.on("window-all-closed", () => {
  if (quitting || screenshotPath) app.quit();
});

app.on("activate", () => {
  revealWindow();
});
