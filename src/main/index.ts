/**
 * Electron entry: frameless window, tray, and the local WHOOP sign-in server.
 * The page talks to this process only through the preload bridge.
 */
import { app, BrowserWindow, Tray, clipboard, ipcMain, nativeImage, powerMonitor, screen, shell, type Rectangle } from "electron";
import fs from "fs";
import path from "path";
import { CHANNELS } from "../shared/channels";
import { CALLBACK_PORT, WINDOW_HEIGHT, WINDOW_WIDTH } from "../shared/constants";
import { isRecord } from "../shared/parse";
import { presenceLevel } from "../shared/presence";
import { roundRecovery } from "../shared/recovery";
import type { AppState } from "../shared/types";
import { defaultWindowPosition, positionIsVisible } from "../shared/window-placement";
import { listenForCallback } from "./callback-server";
import { WidgetController } from "./controller";
import { createSecureStores } from "./secure-store";
import { SettingsStore } from "./settings-store";
import { buildTrayMenu } from "./tray";
import { WhoopClient } from "./whoop-client";
import { WhoopSession } from "./whoop-session";

const screenshotPath = readArg("--screenshot");
if (screenshotPath) {
  app.disableHardwareAcceleration();
  app.commandLine.appendSwitch("disable-gpu");
  app.commandLine.appendSwitch("no-sandbox");
}

app.setName("WHOOP Widget");
app.setAppUserModelId("com.whoopwidget.desktop");

let win: BrowserWindow | null = null;
let tray: Tray | null = null;
let quitting = false;
let timer: NodeJS.Timeout | null = null;
let idleTimer: NodeJS.Timeout | null = null;
let armedFor = 0;
let latestState: AppState | null = null;
let moveTimer: NodeJS.Timeout | null = null;
let covering = false;
let suppressScreensaver = false;
let savedBounds: Rectangle | null = null;
const coverWindows: BrowserWindow[] = [];

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on("second-instance", () => {
    win?.show();
    win?.focus();
  });
  app.whenReady().then(() => {
    void start();
  });
}

async function start(): Promise<void> {
  const userData = app.getPath("userData");
  const settingsStore = new SettingsStore(path.join(userData, "settings.json"));
  const secure = createSecureStores(path.join(userData, "secrets"));
  const session = new WhoopSession({
    tokens: secure.tokens,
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
    listenForCallback: (expectedState) =>
      listenForCallback({
        port: CALLBACK_PORT,
        expectedState,
        timeoutMs: 3 * 60 * 1000,
        bindIpv6: true,
      }),
  });

  await controller.init();
  controller.onChange = (state) => publish(state, controller);
  createWindow(controller);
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
  const position = initialPosition(settings.windowX, settings.windowY);
  win = new BrowserWindow({
    width: WINDOW_WIDTH,
    height: WINDOW_HEIGHT,
    minWidth: WINDOW_WIDTH,
    maxWidth: WINDOW_WIDTH,
    minHeight: WINDOW_HEIGHT,
    maxHeight: WINDOW_HEIGHT,
    x: position.x,
    y: position.y,
    useContentSize: true,
    show: false,
    frame: false,
    thickFrame: false,
    roundedCorners: true,
    resizable: false,
    maximizable: false,
    fullscreenable: false,
    minimizable: false,
    skipTaskbar: true,
    alwaysOnTop: settings.alwaysOnTop,
    backgroundColor: "#07080a",
    autoHideMenuBar: true,
    hasShadow: true,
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
  win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  win.webContents.on("will-navigate", (event) => event.preventDefault());

  win.on("moved", () => {
    if (covering) return;
    if (moveTimer) clearTimeout(moveTimer);
    moveTimer = setTimeout(() => {
      if (!win) return;
      const [x, y] = win.getPosition();
      controller.setWindowPosition(x, y);
    }, 250);
  });

  win.on("close", (event) => {
    if (quitting || screenshotPath || !tray) return;
    event.preventDefault();
    win?.hide();
    showTrayHint(controller);
    publish(controller.getState(), controller);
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

  void win.loadFile(path.join(__dirname, "../renderer/index.html"));
}

function initialPosition(x: number | null, y: number | null): { x: number; y: number } {
  const size = { width: WINDOW_WIDTH, height: WINDOW_HEIGHT };
  const areas = screen.getAllDisplays().map((display) => display.workArea);
  if (x != null && y != null && positionIsVisible(x, y, areas)) return { x, y };
  return defaultWindowPosition(screen.getPrimaryDisplay().workArea, size);
}

function createTray(controller: WidgetController): void {
  try {
    const image = nativeImage.createFromPath(path.join(__dirname, "../assets/tray.png"));
    if (image.isEmpty()) return;
    tray = new Tray(image.resize({ width: 32, height: 32 }));
    tray.setToolTip("WHOOP Widget");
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
  if (covering) {
    raiseWindow(win);
    for (const cover of coverWindows) {
      if (!cover.isDestroyed()) raiseWindow(cover);
    }
    return;
  }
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

function raiseWindow(target: BrowserWindow): void {
  try {
    target.setAlwaysOnTop(true, "screen-saver");
  } catch {
    target.setAlwaysOnTop(true);
  }
}

function placeOver(target: BrowserWindow, bounds: Rectangle): void {
  target.setMinimumSize(bounds.width, bounds.height);
  target.setMaximumSize(bounds.width, bounds.height);
  target.setBounds(bounds);
  target.setHasShadow(false);
  raiseWindow(target);
}

function createCover(bounds: Rectangle): BrowserWindow {
  const cover = new BrowserWindow({
    x: bounds.x,
    y: bounds.y,
    width: bounds.width,
    height: bounds.height,
    frame: false,
    thickFrame: false,
    roundedCorners: false,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    show: false,
    backgroundColor: "#07080a",
    alwaysOnTop: true,
    hasShadow: false,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
    },
  });
  cover.setMenuBarVisibility(false);
  cover.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  cover.webContents.on("will-navigate", (event) => event.preventDefault());
  placeOver(cover, bounds);
  void cover.loadFile(path.join(__dirname, "../renderer/index.html"), { query: { cover: "1" } });
  cover.once("ready-to-show", () => {
    if (!covering) {
      cover.destroy();
      return;
    }
    cover.show();
  });
  return cover;
}

function enterScreensaver(controller: WidgetController): void {
  if (!win || win.isDestroyed() || covering || screenshotPath) return;
  covering = true;
  savedBounds = win.getBounds();
  const current = screen.getDisplayMatching(savedBounds);
  const state = controller.getState();
  const displays = state.everyScreen ? screen.getAllDisplays() : [current];
  placeOver(win, current.bounds);
  win.show();
  for (const display of displays) {
    if (display.id === current.id) continue;
    coverWindows.push(createCover(display.bounds));
  }
  controller.setScreensaverActive(true);
}

function exitScreensaver(controller: WidgetController, fromUser: boolean): void {
  if (!covering || !win || win.isDestroyed()) return;
  if (fromUser) suppressScreensaver = true;
  for (const cover of coverWindows) {
    if (!cover.isDestroyed()) cover.destroy();
  }
  coverWindows.length = 0;
  win.setHasShadow(true);
  win.setMinimumSize(WINDOW_WIDTH, WINDOW_HEIGHT);
  win.setMaximumSize(WINDOW_WIDTH, WINDOW_HEIGHT);
  if (savedBounds) win.setBounds(savedBounds);
  savedBounds = null;
  covering = false;
  applyPresence(controller.getState());
  controller.setScreensaverActive(false);
}

function watchPresence(controller: WidgetController): void {
  if (screenshotPath) return;
  powerMonitor.on("unlock-screen", () => {
    const state = controller.getState();
    if (!state.showOnLockScreen || !win || win.isDestroyed()) return;
    win.show();
    win.focus();
  });
  powerMonitor.on("lock-screen", () => {
    const state = controller.getState();
    if (!state.showOnLockScreen || !win || win.isDestroyed() || covering) return;
    try {
      raiseWindow(win);
      win.showInactive();
    } catch {
      /* The secure desktop may reject the window. It is shown again on unlock. */
    }
  });
  idleTimer = setInterval(() => {
    if (!win || win.isDestroyed()) return;
    let idle = 0;
    try {
      idle = powerMonitor.getSystemIdleTime();
    } catch {
      return;
    }
    if (idle < 3) suppressScreensaver = false;
    const state = controller.getState();
    const enabled = state.showOnScreensaver && state.screensaverMinutes > 0;
    if (!enabled) {
      if (covering) exitScreensaver(controller, false);
      return;
    }
    if (covering) {
      if (idle < 3) exitScreensaver(controller, false);
      return;
    }
    if (!suppressScreensaver && idle >= state.screensaverMinutes * 60) enterScreensaver(controller);
  }, 1000);
}

function publish(state: AppState, controller: WidgetController): void {
  latestState = state;
  applyPresence(state);
  for (const window of BrowserWindow.getAllWindows()) {
    if (!window.isDestroyed()) window.webContents.send(CHANNELS.stateEvent, state);
  }
  arm(state.refreshIntervalMinutes, controller);
  if (!tray || !win) return;
  const recovery = roundRecovery(state.dashboard.recovery);
  tray.setToolTip(recovery == null ? "WHOOP Widget" : `WHOOP Widget · Recovery ${recovery}%`);
  tray.setContextMenu(
    buildTrayMenu({
      visible: win.isVisible(),
      alwaysOnTop: state.alwaysOnTop,
      aboveFullscreen: state.aboveFullscreen,
      showOnScreensaver: state.showOnScreensaver,
      showOnLockScreen: state.showOnLockScreen,
      everyDesktop: state.everyDesktop,
      everyScreen: state.everyScreen,
      demoMode: state.demoMode,
      onToggleVisible: () => {
        if (!win) return;
        if (win.isVisible()) win.hide();
        else {
          win.show();
          win.focus();
        }
      },
      onAlwaysOnTop: (value) => {
        void controller.setAlwaysOnTop(value);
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
      onSettings: () => {
        win?.show();
        win?.focus();
        win?.webContents.send(CHANNELS.openSettingsEvent);
      },
      onQuit: () => {
        quitting = true;
        app.quit();
      },
    }),
  );
}

function arm(minutes: number, controller: WidgetController): void {
  if (timer && armedFor === minutes) return;
  if (timer) clearInterval(timer);
  armedFor = minutes;
  timer = setInterval(() => {
    void controller.refresh();
  }, minutes * 60_000);
}

function showTrayHint(controller: WidgetController): void {
  if (process.platform !== "win32" || !tray) return;
  if (!controller.consumeTrayHint()) return;
  tray.displayBalloon({
    title: "WHOOP Widget",
    content: "The widget is still running in the system tray. Right-click the icon to quit.",
  });
}

function wireIpc(controller: WidgetController): void {
  ipcMain.handle(CHANNELS.getState, () => controller.getState());
  ipcMain.handle(CHANNELS.refresh, () => controller.refresh());
  ipcMain.handle(CHANNELS.alwaysOnTop, (_event, value: unknown) => controller.setAlwaysOnTop(value === true));
  ipcMain.handle(CHANNELS.presence, (_event, patch: unknown) => controller.setPresence(patch));
  ipcMain.handle(CHANNELS.dismissScreensaver, () => {
    exitScreensaver(controller, true);
  });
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
    win?.hide();
    showTrayHint(controller);
  });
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
    fs.writeFileSync(dest, (await window.webContents.capturePage()).toPNG());
    await window.webContents.executeJavaScript(`document.getElementById("settingsBtn")?.click()`);
    await delay(150);
    const settingsDest = path.join(path.dirname(dest), "whoop-widget-settings.png");
    fs.writeFileSync(settingsDest, (await window.webContents.capturePage()).toPNG());
    quitting = true;
    app.exit(0);
  } catch {
    console.error("[whoop-widget] Screenshot failed.");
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
  if (timer) clearInterval(timer);
  if (idleTimer) clearInterval(idleTimer);
});

app.on("window-all-closed", () => {
  if (quitting || screenshotPath) app.quit();
});

app.on("activate", () => {
  win?.show();
});
