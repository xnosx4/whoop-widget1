/**
 * Electron entry: frameless window, tray, and the local WHOOP sign-in server.
 * The page talks to this process only through the preload bridge.
 */
import { app, BrowserWindow, Menu, Tray, clipboard, desktopCapturer, ipcMain, nativeImage, powerMonitor, screen, session as electronSession, shell } from "electron";
import { execFileSync } from "child_process";
import fs from "fs";
import path from "path";
import { CHANNELS } from "../shared/channels";
import { APP_USER_MODEL_ID, CALLBACK_PORT, STORE_PROTOCOL, STORE_REDIRECT_URI, REDIRECT_URI, WINDOW_HEIGHT, WINDOW_MIN_HEIGHT, WINDOW_MIN_WIDTH, WINDOW_WIDTH } from "../shared/constants";
import { readHostedConfig, shareAuthFields } from "../shared/hosted";
import { isRecord } from "../shared/parse";
import { presenceLevel } from "../shared/presence";
import { roundRecovery } from "../shared/recovery";
import { normalizeShortcut } from "../shared/settings";
import type { AppState } from "../shared/types";
import { isResizeEdge, resizeBounds, restoreWindowRect, type Rect, type ResizeEdge } from "../shared/window-placement";
import type { ResizeGesture } from "../shared/bridge";
import { startAppLog, appLog } from "./app-log";
import { createBluetoothChooser, type BluetoothChooser } from "./bluetooth-chooser";
import { rendererReloadDecision } from "./renderer-guard";
import { runQuietStrapScan } from "./gesture-scan";
import { bpmOverlayWindow, createBpmOverlay, registerOverlayShortcut, syncBpmOverlay, unregisterOverlayShortcut } from "./bpm-overlay";
import { createPopouts, popoutWindow, syncPopouts } from "./popouts";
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
const dragTestPath = readArg("--drag-test");
if (screenshotPath || dragTestPath) {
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
let trayMenu: Menu | null = null;
let widgetController: WidgetController | null = null;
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
  if (!app.isPackaged || process.platform !== "win32") return;
  if (process.windowsStore) {
    // The MSIX manifest declares StartupTask StrapStatsStartup, left off.
    // Electron maps setLoginItemSettings to that task. The person turns it on
    // under Settings, Apps, Startup. Do not force it on at first launch.
    return;
  }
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
      if (settings.authMode === "hosted") {
        const hosted = readHostedConfig();
        if (!hosted) return null;
        return { mode: "hosted" as const, clientId: hosted.clientId, workerUrl: hosted.workerUrl };
      }
      const clientSecret = await secure.secrets.getClientSecret();
      if (!settings.clientId || !clientSecret) return null;
      return { mode: "own" as const, clientId: settings.clientId, clientSecret };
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
      const auth = shareAuthFields({
        authMode: settings.authMode,
        ownClientId: settings.clientId,
        ownClientSecret: clientSecret,
        hosted: readHostedConfig(),
      });
      await share.publishMetadata({
        ...auth,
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
  electronSession.defaultSession.setPermissionCheckHandler((_webContents, permission) => {
    if (String(permission).toLowerCase().includes("bluetooth")) appLog("ble permission check");
    return true;
  });
  electronSession.defaultSession.setPermissionRequestHandler((_webContents, permission, callback) => {
    if (String(permission).toLowerCase().includes("bluetooth")) appLog("ble permission request");
    callback(true);
  });
  electronSession.defaultSession.setDevicePermissionHandler((details) => {
    const kind = String(details.deviceType);
    if (kind === "bluetooth") {
      appLog("ble device permission");
      return true;
    }
    return false;
  });
  try {
    electronSession.defaultSession.setBluetoothPairingHandler((details, callback) => {
      appLog(`ble pairing ${details.pairingKind}`);
      callback({ confirmed: details.pairingKind === "confirm" });
    });
  } catch {
    appLog("ble pairing handler unavailable");
  }
  createWindow(controller);
  widgetController = controller;
  const floatingHost = {
    controller,
    screenshot: screenshotPath != null || dragTestPath != null,
    isQuitting: () => quitting,
    getState: () => latestState,
  };
  createBpmOverlay(floatingHost);
  createPopouts(floatingHost);
  attachBluetoothPicker(controller);
  createTray(controller);
  publish(controller.getState(), controller);
  wireIpc(controller);
  watchPresence(controller);

  win?.once("ready-to-show", () => {
    win?.show();
  });

  await controller.refresh();

  if (dragTestPath) {
    await runAllDragTests(dragTestPath);
  }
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
    backgroundColor: "#00000000",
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
  win.webContents.on("will-navigate", (event, url) => {
    if (url.startsWith("file:") && url.includes("index.html")) return;
    event.preventDefault();
  });
  watchRenderer(win);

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
    if (quitting || screenshotPath || dragTestPath) return;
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

function watchRenderer(window: BrowserWindow): void {
  let reloads = 0;
  window.webContents.on("render-process-gone", (_event, details) => {
    appLog(`renderer gone ${details.reason} exit ${details.exitCode}`);
    bluetoothChooser?.abandon();
    if (rendererReloadDecision(details.reason, reloads) !== "reload") {
      appLog("renderer left down");
      return;
    }
    if (window.isDestroyed() || window.webContents.isDestroyed()) return;
    reloads += 1;
    appLog("renderer reload");
    try {
      window.webContents.reload();
    } catch (error) {
      const message = error instanceof Error ? error.message : "error";
      appLog(`renderer reload failed ${message}`);
    }
  });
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
    if (window.isDestroyed() || window === bpmOverlayWindow() || window === popoutWindow("bpm") || window === popoutWindow("strain")) continue;
    window.webContents.send(CHANNELS.stateEvent, state);
  }
  syncBpmOverlay(state);
  syncPopouts(state);
  arm(state.refreshIntervalMinutes, controller);
  void syncShare();
  if (!tray || !win) return;
  const recovery = roundRecovery(state.dashboard.recovery);
  tray.setToolTip(recovery == null ? "Strap Stats" : `Strap Stats · Recovery ${recovery}%`);
  trayMenu = buildTrayMenu({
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
      bpmPopoutEnabled: state.bpmPopoutEnabled,
      bpmPopoutPinned: state.bpmPopoutPinned,
      strainPopoutEnabled: state.strainPopoutEnabled,
      strainPopoutPinned: state.strainPopoutPinned,
      stepsPopoutEnabled: state.stepsPopoutEnabled,
      stepsPopoutPinned: state.stepsPopoutPinned,
      onBpmPopout: (value) => {
        controller.setPopoutEnabled("bpm", value);
      },
      onBpmPopoutPinned: (value) => {
        controller.setPopoutPinned("bpm", value);
      },
      onStrainPopout: (value) => {
        controller.setPopoutEnabled("strain", value);
      },
      onStrainPopoutPinned: (value) => {
        controller.setPopoutPinned("strain", value);
      },
      onStepsPopout: (value) => {
        controller.setPopoutEnabled("steps", value);
      },
      onStepsPopoutPinned: (value) => {
        controller.setPopoutPinned("steps", value);
      },
      onSettings: () => {
        revealWindow();
        win?.webContents.send(CHANNELS.openSettingsEvent);
      },
      onQuit: () => quitApp(),
    });
  tray.setContextMenu(trayMenu);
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

let bluetoothChooser: BluetoothChooser | null = null;

function attachBluetoothPicker(controller: WidgetController): void {
  if (!win) return;
  bluetoothChooser = createBluetoothChooser({
    log: appLog,
    saved: () => {
      const settings = controller.getSettings();
      return { id: settings.heartRateDeviceId, name: settings.heartRateDeviceName };
    },
    publish: (update) => {
      if (!win || win.isDestroyed()) return;
      win.webContents.send(CHANNELS.bluetoothDevices, update);
    },
    schedule: (run, ms) => {
      const timerId = setTimeout(run, ms);
      return { cancel: () => clearTimeout(timerId) };
    },
  });
  win.webContents.on("select-bluetooth-device", (event, devices, callback) => {
    event.preventDefault();
    bluetoothChooser?.onDevices(devices, callback);
  });
}

function popoutIdOf(value: unknown): "bpm" | "strain" | "steps" {
  if (value === "strain" || value === "steps") return value;
  return "bpm";
}

function wireIpc(controller: WidgetController): void {
  ipcMain.handle(CHANNELS.getState, () => controller.getState());
  ipcMain.handle(CHANNELS.refresh, () => controller.refresh(true));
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
  ipcMain.handle(CHANNELS.connect, (_event, mode: unknown) => controller.connect(mode === "hosted" ? "hosted" : "own"));
  ipcMain.handle(CHANNELS.disconnect, () => controller.disconnect());
  ipcMain.handle(CHANNELS.hide, () => {
    if (!win || win.isDestroyed() || win.isMinimized()) return;
    win.minimize();
  });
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
  ipcMain.handle(CHANNELS.overlayEnabled, (_event, value: unknown) => {
    if (quitting) return controller.getState();
    return controller.setOverlayEnabled(value === true);
  });
  ipcMain.handle(CHANNELS.overlayOpacity, (_event, value: unknown) =>
    controller.setOverlayOpacity(typeof value === "number" ? value : Number(value)),
  );
  ipcMain.handle(CHANNELS.overlayClickThrough, (_event, value: unknown) => controller.setOverlayClickThrough(value === true));
  ipcMain.handle(CHANNELS.overlayParts, (_event, value: unknown) => {
    const record = isRecord(value) ? value : {};
    return controller.setOverlayParts({
      showBpm: typeof record.showBpm === "boolean" ? record.showBpm : undefined,
      showRecovery: typeof record.showRecovery === "boolean" ? record.showRecovery : undefined,
      showSleep: typeof record.showSleep === "boolean" ? record.showSleep : undefined,
    });
  });
  ipcMain.handle(CHANNELS.popoutEnabled, (_event, value: unknown) => {
    if (quitting) return controller.getState();
    const record = isRecord(value) ? value : {};
    const id = popoutIdOf(record.id);
    return controller.setPopoutEnabled(id, record.value === true);
  });
  ipcMain.handle(CHANNELS.popoutOpacity, (_event, value: unknown) => {
    const record = isRecord(value) ? value : {};
    const id = popoutIdOf(record.id);
    return controller.setPopoutOpacity(id, typeof record.percent === "number" ? record.percent : Number(record.percent));
  });
  ipcMain.handle(CHANNELS.popoutPinned, (_event, value: unknown) => {
    const record = isRecord(value) ? value : {};
    const id = popoutIdOf(record.id);
    return controller.setPopoutPinned(id, record.value === true);
  });
  ipcMain.handle(CHANNELS.overlayShortcut, (_event, value: unknown) => {
    const shortcut = normalizeShortcut(value);
    if (!registerOverlayShortcut(shortcut)) {
      return { ok: false, message: "That shortcut is already used or isn't valid.", state: controller.getState() };
    }
    return { ok: true, message: null, state: controller.setOverlayShortcut(shortcut) };
  });
  ipcMain.on(CHANNELS.bluetoothChoose, (_event, id: unknown) => {
    if (typeof id === "string") bluetoothChooser?.choose(id);
  });
  ipcMain.on(CHANNELS.bluetoothCancel, () => bluetoothChooser?.cancel());
  ipcMain.on(CHANNELS.bluetoothMode, (_event, quiet: unknown) => {
    bluetoothChooser?.setQuiet(quiet === true);
  });
  ipcMain.handle(CHANNELS.bluetoothGesture, async () => {
    if (!win || win.isDestroyed()) return;
    try {
      await runQuietStrapScan(async (code, userGesture) => {
        bluetoothChooser?.setQuiet(true);
        if (!win || win.isDestroyed()) return;
        return win.webContents.executeJavaScript(code, userGesture);
      }, appLog);
    } catch (error) {
      const name = error instanceof Error ? error.name : "error";
      appLog(`ble gesture scan failed ${name}`);
    }
  });
  ipcMain.on(CHANNELS.bleLog, (_event, message: unknown) => {
    if (typeof message !== "string") return;
    const text = message.replace(/[\u0000-\u001F\u007F]/g, " ").replace(/\s+/g, " ").trim().slice(0, 180);
    if (text) appLog(`ble ${text}`);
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
    await window.webContents.executeJavaScript(`document.getElementById("trendsBtn")?.click()`);
    window.setContentSize(380, 680);
    await delay(200);
    const trendFit = await window.webContents.executeJavaScript(`
      (() => {
        const view = document.getElementById("trendsView");
        if (!view) return "missing";
        return view.scrollHeight + " " + view.clientHeight;
      })()
    `);
    console.error("[whoop-widget] trends fit", trendFit);
    fs.writeFileSync(path.join(path.dirname(dest), "whoop-widget-trends.png"), (await window.webContents.capturePage()).toPNG());
    await window.webContents.executeJavaScript(`
      (() => {
        document.getElementById("trendsBack")?.click();
        document.getElementById("workoutsBtn")?.click();
        return "ok";
      })()
    `);
    window.setContentSize(400, 860);
    await delay(200);
    fs.writeFileSync(path.join(path.dirname(dest), "whoop-widget-workouts.png"), (await window.webContents.capturePage()).toPNG());
    await window.webContents.executeJavaScript(`
      (() => {
        document.getElementById("workoutsBack")?.click();
        document.getElementById("healthBtn")?.click();
        return "ok";
      })()
    `);
    window.setContentSize(400, 980);
    await delay(200);
    fs.writeFileSync(path.join(path.dirname(dest), "whoop-widget-health.png"), (await window.webContents.capturePage()).toPNG());
    await window.webContents.executeJavaScript(`document.getElementById("healthBack")?.click()`);
    window.setContentSize(380, 680);
    await window.webContents.executeJavaScript(`
      (() => {
        const dashboard = document.getElementById("dashboard");
        if (dashboard) dashboard.scrollTop = dashboard.scrollHeight;
        return "ok";
      })()
    `);
    await delay(150);
    fs.writeFileSync(path.join(path.dirname(dest), "whoop-widget-dashboard-bottom.png"), (await window.webContents.capturePage()).toPNG());
    await window.webContents.executeJavaScript(`document.getElementById("stepsTile")?.scrollIntoView({ block: "center" })`);
    await delay(150);
    fs.writeFileSync(path.join(path.dirname(dest), "whoop-widget-steps.png"), (await window.webContents.capturePage()).toPNG());
    const stepsPop = popoutWindow("steps");
    if (stepsPop && !stepsPop.isDestroyed()) {
      stepsPop.showInactive();
      await delay(300);
      fs.writeFileSync(path.join(path.dirname(dest), "whoop-widget-steps-popout.png"), (await stepsPop.capturePage()).toPNG());
    }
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
    const shotDir = path.dirname(dest);
    const tag = process.env.WHOOP_SHOT_TAG ?? "";
    const overlay = bpmOverlayWindow();
    if (overlay && !overlay.isDestroyed()) {
      overlay.showInactive();
      overlay.setOpacity(1);
      await delay(400);
      const scale = await overlay.webContents.executeJavaScript("window.devicePixelRatio");
      const bounds = overlay.getContentBounds();
      console.error("[whoop-widget] overlay bounds", bounds, "dpr", scale);
      fs.writeFileSync(path.join(shotDir, `whoop-widget-overlay${tag}.png`), (await overlay.webContents.capturePage()).toPNG());
      await overlay.webContents.executeJavaScript(`document.getElementById("card")?.classList.add("show-tools")`);
      await delay(80);
      fs.writeFileSync(path.join(shotDir, `whoop-widget-overlay-hover${tag}.png`), (await overlay.webContents.capturePage()).toPNG());
      await overlay.webContents.executeJavaScript(`
        (() => {
          const card = document.getElementById("card");
          const pin = document.getElementById("pinBtn");
          card?.classList.remove("show-tools");
          card?.classList.add("locked");
          pin?.classList.add("pinned", "show");
          return "ok";
        })()
      `);
      await delay(80);
      fs.writeFileSync(path.join(shotDir, `whoop-widget-overlay-locked${tag}.png`), (await overlay.webContents.capturePage()).toPNG());
      for (const id of ["bpm", "strain"] as const) {
        const pop = popoutWindow(id);
        if (!pop || pop.isDestroyed()) continue;
        pop.showInactive();
        await delay(200);
        fs.writeFileSync(path.join(shotDir, `whoop-widget-${id}-popout${tag}.png`), (await pop.webContents.capturePage()).toPNG());
        await pop.webContents.executeJavaScript(`document.getElementById("card")?.classList.add("show-tools")`);
        await delay(80);
        fs.writeFileSync(path.join(shotDir, `whoop-widget-${id}-popout-hover${tag}.png`), (await pop.webContents.capturePage()).toPNG());
        console.error(`[whoop-widget] ${id} pop-out`, pop.getTitle(), pop.getBounds());
      }
    }
    await window.webContents.executeJavaScript(`
      (() => {
        const settings = document.getElementById("settings");
        const dashboard = document.getElementById("dashboard");
        const health = document.getElementById("health");
        const sleep = document.getElementById("sleepView");
        if (dashboard) dashboard.hidden = true;
        if (health) health.hidden = true;
        if (sleep) sleep.hidden = true;
        if (settings) settings.hidden = false;
        document.getElementById("overlayToggle")?.scrollIntoView({ block: "start" });
        return "ok";
      })()
    `);
    await delay(200);
    fs.writeFileSync(path.join(shotDir, `whoop-widget-popout-settings${tag}.png`), (await window.webContents.capturePage()).toPNG());
    try {
      trayMenu?.popup({ window, x: 240, y: 160 });
      await delay(700);
      const sources = await desktopCapturer.getSources({ types: ["screen"], thumbnailSize: { width: 1280, height: 800 } });
      const shot = sources[0]?.thumbnail;
      if (shot && !shot.isEmpty()) fs.writeFileSync(path.join(shotDir, `whoop-widget-tray${tag}.png`), shot.toPNG());
      else console.error("[whoop-widget] tray menu capture was empty");
    } catch (error) {
      console.error("[whoop-widget] tray menu capture failed", error);
    }
    await window.webContents.executeJavaScript(`
      (() => {
        document.getElementById("sleepGauge")?.click();
        return "ok";
      })()
    `);
    window.setContentSize(420, 820);
    await delay(200);
    fs.writeFileSync(path.join(path.dirname(dest), "whoop-widget-sleep-back.png"), (await window.webContents.capturePage()).toPNG());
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

function moveCursor(x: number, y: number): void {
  const scale = screen.getPrimaryDisplay().scaleFactor || 1;
  execFileSync("xdotool", ["mousemove", "--sync", String(Math.round(x * scale)), String(Math.round(y * scale))], {
    timeout: 2000,
  });
}

async function withTimeout<T>(work: Promise<T>, ms: number): Promise<T | "timeout"> {
  return Promise.race([work, delay(ms).then(() => "timeout" as const)]);
}

async function runOverlayDragTest(dest: string, target?: BrowserWindow | null): Promise<boolean> {
  const started = Date.now();
  let overlay: BrowserWindow | null = target ?? null;
  while (Date.now() - started < 8000) {
    if (!overlay) overlay = bpmOverlayWindow();
    if (overlay && !overlay.isDestroyed() && !overlay.webContents.isLoading() && overlay.isVisible()) break;
    await delay(50);
  }
  if (!overlay || overlay.isDestroyed()) {
    fs.writeFileSync(dest, JSON.stringify({ ok: false, reason: "no overlay" }));
    return false;
  }
  const before = overlay.getBounds();
  let thrown: string | null = null;
  const onError = (error: Error) => {
    thrown = error.stack ?? error.message;
  };
  process.on("uncaughtException", onError);
  const pointer = (type: "pointerdown" | "pointermove" | "pointerup") =>
    overlay!.webContents.executeJavaScript(`
      (() => {
        const card = document.getElementById("card");
        if (!card) return "no-card";
        card.dispatchEvent(new PointerEvent(${JSON.stringify(type)}, {
          bubbles: true,
          cancelable: true,
          button: 0,
          buttons: ${type === "pointerup" ? 0 : 1},
          pointerId: 1,
          pointerType: "mouse",
          clientX: 40,
          clientY: 24,
          isPrimary: true
        }));
        return "ok";
      })()
    `);
  try {
    moveCursor(500, 300);
  } catch (error) {
    thrown = error instanceof Error ? error.message : String(error);
  }
  const cursorStart = screen.getCursorScreenPoint();
  const down = await withTimeout(pointer("pointerdown"), 2000);
  if (down === "timeout") thrown = "pointerdown hung";
  moveCursor(cursorStart.x - 70, cursorStart.y + 36);
  const cursorEnd = screen.getCursorScreenPoint();
  const move = down === "timeout" ? "skipped" : await withTimeout(pointer("pointermove"), 2000);
  if (move === "timeout") thrown = "pointermove hung";
  await delay(120);
  const up = move === "timeout" ? "skipped" : await withTimeout(pointer("pointerup"), 2000);
  if (up === "timeout") thrown = "pointerup hung";
  await delay(80);
  const after = overlay.isDestroyed() ? before : overlay.getBounds();
  const expectedX = Math.round(before.x + (cursorEnd.x - cursorStart.x));
  const expectedY = Math.round(before.y + (cursorEnd.y - cursorStart.y));
  const report = {
    ok:
      thrown == null &&
      down === "ok" &&
      move === "ok" &&
      up === "ok" &&
      Math.abs(cursorEnd.x - cursorStart.x) > 20 &&
      Math.abs(after.x - expectedX) <= 2 &&
      Math.abs(after.y - expectedY) <= 2 &&
      Math.abs(after.width - before.width) <= 2 &&
      Math.abs(after.height - before.height) <= 2,
    thrown,
    down,
    move,
    up,
    before,
    after,
    cursorStart,
    cursorEnd,
    expectedX,
    expectedY,
    movedX: after.x - before.x,
    movedY: after.y - before.y,
  };
  fs.writeFileSync(dest, JSON.stringify(report, null, 2));
  console.error("[whoop-widget] drag test", JSON.stringify(report));
  process.off("uncaughtException", onError);
  return report.ok;
}

async function runAllDragTests(dest: string): Promise<void> {
  const names: Array<{ name: string; win: BrowserWindow | null }> = [
    { name: "Mini widget", win: bpmOverlayWindow() },
    { name: "BPM pop-out", win: popoutWindow("bpm") },
    { name: "Strain pop-out", win: popoutWindow("strain") },
    { name: "Steps pop-out", win: popoutWindow("steps") },
  ];
  const results = [];
  let ok = true;
  for (const item of names) {
    const reportPath = dest.replace(/\.json$/, "") + `-${item.name.replace(/\s+/g, "-").toLowerCase()}.json`;
    const passed = item.win ? await runOverlayDragTest(reportPath, item.win) : false;
    let pinned = false;
    if (item.win && !item.win.isDestroyed()) {
      await item.win.webContents.executeJavaScript(`document.getElementById("pinBtn")?.click()`);
      await delay(150);
      const settings = widgetController?.getSettings();
      pinned = item.name === "Mini widget"
        ? settings?.overlayClickThrough === true
        : item.name === "BPM pop-out"
          ? settings?.bpmPopoutPinned === true
          : item.name === "Strain pop-out"
            ? settings?.strainPopoutPinned === true
            : settings?.stepsPopoutPinned === true;
    }
    results.push({ name: item.name, passed, pinned });
    ok = ok && passed && pinned;
  }
  fs.writeFileSync(dest, JSON.stringify({ ok, results }, null, 2));
  console.error("[whoop-widget] drag tests", JSON.stringify({ ok, results }));
  app.exit(ok ? 0 : 1);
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
