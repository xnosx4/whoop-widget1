/**
 * Electron entry: frameless window, tray, and the local WHOOP sign-in server.
 * The page talks to this process only through the preload bridge.
 */
import { app, BrowserWindow, Tray, clipboard, ipcMain, nativeImage, powerMonitor, screen, shell } from "electron";
import fs from "fs";
import path from "path";
import { CHANNELS } from "../shared/channels";
import { CALLBACK_PORT, STORE_PROTOCOL, STORE_REDIRECT_URI, REDIRECT_URI, WINDOW_HEIGHT, WINDOW_WIDTH } from "../shared/constants";
import { isRecord } from "../shared/parse";
import { presenceLevel } from "../shared/presence";
import { roundRecovery } from "../shared/recovery";
import type { AppState } from "../shared/types";
import { defaultWindowPosition, positionIsVisible } from "../shared/window-placement";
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
app.setAppUserModelId("com.whoopwidget.desktop");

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
    win?.show();
    win?.focus();
  });
  app.whenReady().then(() => {
    void start();
  });
}

async function start(): Promise<void> {
  const userData = app.getPath("userData");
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
  win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  win.webContents.on("will-navigate", (event) => event.preventDefault());

  win.on("moved", () => {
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
  powerMonitor.on("unlock-screen", () => {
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
    if (!window.isDestroyed()) window.webContents.send(CHANNELS.stateEvent, state);
  }
  arm(state.refreshIntervalMinutes, controller);
  void syncShare();
  if (!tray || !win) return;
  const recovery = roundRecovery(state.dashboard.recovery);
  tray.setToolTip(recovery == null ? "Strap Stats" : `Strap Stats · Recovery ${recovery}%`);
  tray.setContextMenu(
    buildTrayMenu({
      visible: win.isVisible(),
      alwaysOnTop: state.alwaysOnTop,
      aboveFullscreen: state.aboveFullscreen,
      showOnScreensaver: state.showOnScreensaver,
      showOnLockScreen: state.showOnLockScreen,
      everyDesktop: state.everyDesktop,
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
    void beforeRefresh().then(() => controller.refresh());
  }, minutes * 60_000);
}

function showTrayHint(controller: WidgetController): void {
  if (process.platform !== "win32" || !tray) return;
  if (!controller.consumeTrayHint()) return;
  tray.displayBalloon({
    title: "Strap Stats",
    content: "The widget is still running in the system tray. Right-click the icon to quit.",
  });
}

function wireIpc(controller: WidgetController): void {
  ipcMain.handle(CHANNELS.getState, () => controller.getState());
  ipcMain.handle(CHANNELS.refresh, () => controller.refresh());
  ipcMain.handle(CHANNELS.alwaysOnTop, (_event, value: unknown) => controller.setAlwaysOnTop(value === true));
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
  closeShareWatch();
});

app.on("window-all-closed", () => {
  if (quitting || screenshotPath) app.quit();
});

app.on("activate", () => {
  win?.show();
});
