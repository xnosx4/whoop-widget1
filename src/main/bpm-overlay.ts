/**
 * Small always-on-top heart-rate window. It stays above borderless fullscreen
 * apps when the OS allows the screen-saver level. Exclusive fullscreen games
 * can still cover it.
 */
import { BrowserWindow, globalShortcut, ipcMain, screen, type IpcMainEvent } from "electron";
import path from "path";
import { CHANNELS } from "../shared/channels";
import { OVERLAY_HEIGHT, OVERLAY_WIDTH } from "../shared/constants";
import type { LiveHeartRate, OverlayModel } from "../shared/bridge";
import { OVERLAY_LOCK_SHORTCUT, overlayIgnoresMouse, overlayOrigin, overlayStats, snapDip } from "../shared/overlay-metrics";
import { isRecord } from "../shared/parse";
import { normalizeShortcut } from "../shared/settings";
import type { AppState } from "../shared/types";
import type { WidgetController } from "./controller";

interface Host {
  controller: WidgetController;
  screenshot: boolean;
  isQuitting: () => boolean;
  getState: () => AppState | null;
}

let overlay: BrowserWindow | null = null;
let ready = false;
let live: LiveHeartRate = { bpm: null, connected: false };
let registered = "";
let hostRef: Host | null = null;
let appliedOpacity = -1;
let appliedIgnore: boolean | null = null;
let pointerOverUnlock = false;
let windowDrag: { startX: number; startY: number; originX: number; originY: number } | null = null;
let registeredLock = "";

export function createBpmOverlay(host: Host): void {
  hostRef = host;
  const settings = host.controller.getSettings();
  const primary = screen.getPrimaryDisplay();
  const scale = primary.scaleFactor || 1;
  const width = snapDip(OVERLAY_WIDTH, scale);
  const height = snapDip(OVERLAY_HEIGHT, scale);
  const origin = overlayOrigin(settings.overlayX, settings.overlayY, primary.workArea, { width, height });
  const rect = { x: snapDip(origin.x, scale), y: snapDip(origin.y, scale), width, height };
  overlay = new BrowserWindow({
    width: rect.width,
    height: rect.height,
    x: rect.x,
    y: rect.y,
    minWidth: rect.width,
    minHeight: rect.height,
    maxWidth: rect.width,
    maxHeight: rect.height,
    useContentSize: true,
    show: false,
    frame: false,
    transparent: true,
    backgroundColor: "#00000000",
    resizable: false,
    maximizable: false,
    fullscreenable: false,
    minimizable: false,
    skipTaskbar: true,
    focusable: false,
    alwaysOnTop: true,
    hasShadow: false,
    thickFrame: false,
    roundedCorners: true,
    webPreferences: {
      preload: path.join(__dirname, "overlay-preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  try {
    overlay.setAlwaysOnTop(true, "screen-saver");
  } catch {
    overlay.setAlwaysOnTop(true);
  }
  try {
    overlay.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  } catch {
    /* Some desktops have no virtual workspaces. */
  }
  overlay.setMenuBarVisibility(false);
  overlay.once("ready-to-show", () => {
    if (!overlay || overlay.isDestroyed()) return;
    overlay.setContentBounds(rect);
    ready = true;
    pushOverlay();
    const state = host.controller.getState();
    if (host.screenshot || state.overlayEnabled) overlay.showInactive();
  });
  overlay.webContents.on("did-finish-load", () => {
    pushOverlay();
  });
  overlay.on("close", (event) => {
    if (host.isQuitting()) return;
    event.preventDefault();
    host.controller.setOverlayEnabled(false);
  });
  void overlay.loadFile(path.join(__dirname, "../renderer/overlay.html"));
  ipcMain.on(CHANNELS.overlayDrag, onDrag);
  ipcMain.on(CHANNELS.overlayHit, (event, value: unknown) => {
    if (!hostRef || event.sender !== overlay?.webContents) return;
    if (!hostRef.controller.getSettings().overlayClickThrough) {
      applyPointerPolicy(false);
      return;
    }
    pointerOverUnlock = value === true;
    applyPointerPolicy(true);
  });
  ipcMain.on(CHANNELS.overlayOpacity, (event, value: unknown) => {
    if (!hostRef || event.sender !== overlay?.webContents) return;
    hostRef.controller.setOverlayOpacity(typeof value === "number" ? value : Number(value));
  });
  ipcMain.on(CHANNELS.overlayClickThrough, (event, value: unknown) => {
    if (!hostRef || event.sender !== overlay?.webContents) return;
    hostRef.controller.setOverlayClickThrough(value === true);
  });
  ipcMain.on(CHANNELS.liveHeartRate, (_event, payload: unknown) => {
    live = readLive(payload);
    pushOverlay();
  });
  if (!host.screenshot) registerOverlayShortcut(settings.overlayShortcut);
  syncBpmOverlay(host.controller.getState());
}

export function bpmOverlayWindow(): BrowserWindow | null {
  return overlay;
}

export function syncBpmOverlay(state: AppState | null): void {
  if (!overlay || overlay.isDestroyed() || !hostRef) return;
  const show = hostRef.screenshot || state?.overlayEnabled === true;
  if (show) {
    if (ready && !overlay.isVisible()) overlay.showInactive();
  } else if (overlay.isVisible()) {
    overlay.hide();
  }
  const opacity = Math.min(1, Math.max(0.2, (state?.overlayOpacity ?? 100) / 100));
  if (opacity !== appliedOpacity) {
    overlay.setOpacity(opacity);
    appliedOpacity = opacity;
  }
  applyPointerPolicy(state?.overlayClickThrough === true);
  pushOverlay();
}

function applyPointerPolicy(locked: boolean): void {
  if (!overlay || overlay.isDestroyed()) return;
  if (!locked) pointerOverUnlock = false;
  const ignore = overlayIgnoresMouse(locked, pointerOverUnlock);
  if (ignore === appliedIgnore) return;
  overlay.setIgnoreMouseEvents(ignore, ignore ? { forward: true } : undefined);
  appliedIgnore = ignore;
}

export function registerOverlayShortcut(shortcut: string): boolean {
  if (!hostRef || hostRef.screenshot) return false;
  const next = normalizeShortcut(shortcut);
  unregisterOverlayShortcut();
  const ok = globalShortcut.register(next, () => {
    if (!hostRef) return;
    hostRef.controller.setOverlayEnabled(!hostRef.controller.getSettings().overlayEnabled);
  });
  if (!ok) return false;
  registered = next;
  const lockOk = globalShortcut.register(OVERLAY_LOCK_SHORTCUT, () => {
    if (!hostRef) return;
    const locked = hostRef.controller.getSettings().overlayClickThrough;
    hostRef.controller.setOverlayClickThrough(!locked);
  });
  if (lockOk) registeredLock = OVERLAY_LOCK_SHORTCUT;
  return true;
}

export function unregisterOverlayShortcut(): void {
  for (const shortcut of [registered, registeredLock]) {
    if (!shortcut) continue;
    try {
      globalShortcut.unregister(shortcut);
    } catch {
      /* Already unregistered during shutdown. */
    }
  }
  registered = "";
  registeredLock = "";
}

function pushOverlay(): void {
  if (!ready || !overlay || overlay.isDestroyed() || !hostRef) return;
  const state = hostRef.getState();
  const showing = live.connected && live.bpm != null;
  const stats = overlayStats({
    recovery: state?.dashboard.recovery ?? null,
    sleepPerformance: state?.dashboard.sleepPerformance ?? null,
    showBpm: state?.overlayShowBpm,
    showRecovery: state?.overlayShowRecovery,
    showSleep: state?.overlayShowSleep,
  });
  const model: OverlayModel = {
    bpm: showing ? live.bpm : null,
    live: showing,
    connected: live.connected,
    resting: state?.dashboard.restingHeartRate ?? null,
    average: state?.dashboard.averageHeartRate ?? null,
    max: state?.dashboard.maxHeartRate ?? null,
    demo: state?.demoMode === true,
    locked: state?.overlayClickThrough === true,
    lockHint: hostRef.controller.consumeOverlayLockHint(),
    recovery: stats.recovery,
    recoveryZone: stats.recoveryZone,
    sleep: stats.sleep,
    showBpm: stats.showBpm,
    showRecovery: stats.showRecovery,
    showSleep: stats.showSleep,
  };
  overlay.webContents.send(CHANNELS.overlayState, model);
}

function readLive(payload: unknown): LiveHeartRate {
  if (!isRecord(payload)) return { bpm: null, connected: false };
  const bpm = typeof payload.bpm === "number" && payload.bpm >= 1 && payload.bpm <= 300 ? Math.round(payload.bpm) : null;
  return { bpm, connected: payload.connected === true && bpm != null };
}

function onDrag(event: IpcMainEvent, payload: unknown): void {
  if (!overlay || event.sender !== overlay.webContents || !isRecord(payload)) return;
  const phase = payload.phase;
  const x = payload.x;
  const y = payload.y;
  if ((phase !== "start" && phase !== "move" && phase !== "end") || typeof x !== "number" || typeof y !== "number") return;
  if (phase === "end") {
    windowDrag = null;
    const [left, top] = overlay.getPosition();
    hostRef?.controller.setOverlayPosition(left, top);
    return;
  }
  if (phase === "start") {
    const origin = overlay.getPosition();
    windowDrag = { startX: x, startY: y, originX: origin[0], originY: origin[1] };
    return;
  }
  if (!windowDrag) return;
  overlay.setPosition(Math.round(windowDrag.originX + x - windowDrag.startX), Math.round(windowDrag.originY + y - windowDrag.startY));
}
