/**
 * Small always-on-top heart-rate window. It stays above borderless fullscreen
 * apps when the OS allows the screen-saver level. Exclusive fullscreen games
 * can still cover it.
 */
import { BrowserWindow, globalShortcut, ipcMain, screen, type IpcMainEvent } from "electron";
import path from "path";
import { CHANNELS } from "../shared/channels";
import { floatingCloseShouldStayOpen } from "../shared/floating-close";
import { MINI_WIDGET_NAME, OVERLAY_HEIGHT, OVERLAY_WIDTH } from "../shared/constants";
import type { LiveHeartRate, OverlayModel } from "../shared/bridge";
import { OVERLAY_LOCK_SHORTCUT, overlayDragBounds, overlayIgnoresMouse, overlayOrigin, overlayStats, snapDip } from "../shared/overlay-metrics";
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
let dragging = false;
let drag: { cursorX: number; cursorY: number; originX: number; originY: number } | null = null;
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
    title: MINI_WIDGET_NAME,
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
    roundedCorners: false,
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
    try {
      overlay.setBounds(rect);
      overlay.setBackgroundColor("#00000000");
    } catch (error) {
      console.error("[whoop-widget] Mini widget bounds failed", error);
    }
    ready = true;
    pushOverlay();
    const state = host.controller.getState();
    if (host.screenshot || state.overlayEnabled) overlay.showInactive();
  });
  overlay.webContents.on("did-finish-load", () => {
    pushOverlay();
  });
  overlay.on("close", (event) => {
    if (!floatingCloseShouldStayOpen(host.isQuitting())) return;
    event.preventDefault();
  });
  void overlay.loadFile(path.join(__dirname, "../renderer/overlay.html"));
  onOverlaySync(CHANNELS.overlayDragStart, beginDrag);
  onOverlay(CHANNELS.overlayDrag, onDrag);
  onOverlay(CHANNELS.overlayHit, (event, value) => {
    if (!hostRef || event.sender !== overlay?.webContents) return;
    if (!hostRef.controller.getSettings().overlayClickThrough) {
      applyPointerPolicy(false);
      return;
    }
    pointerOverUnlock = value === true;
    applyPointerPolicy(true);
  });
  onOverlay(CHANNELS.overlayOpacity, (event, value) => {
    if (!hostRef || event.sender !== overlay?.webContents) return;
    hostRef.controller.setOverlayOpacity(typeof value === "number" ? value : Number(value));
  });
  onOverlay(CHANNELS.overlayClickThrough, (event, value) => {
    if (!hostRef || event.sender !== overlay?.webContents) return;
    hostRef.controller.setOverlayClickThrough(value === true);
  });
  onOverlay(CHANNELS.liveHeartRate, (_event, payload) => {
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
  if (!dragging) {
    const opacity = Math.min(1, Math.max(0.2, (state?.overlayOpacity ?? 100) / 100));
    if (opacity !== appliedOpacity) {
      overlay.setOpacity(opacity);
      appliedOpacity = opacity;
    }
    applyPointerPolicy(state?.overlayClickThrough === true);
  }
  pushOverlay();
}

function applyPointerPolicy(locked: boolean): void {
  if (dragging || !overlay || overlay.isDestroyed()) return;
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

function onOverlay(channel: string, handler: (event: IpcMainEvent, payload: unknown) => void): void {
  ipcMain.on(channel, (event, payload: unknown) => {
    try {
      handler(event, payload);
    } catch (error) {
      console.error(`[whoop-widget] ${channel} failed`, error);
    }
  });
}

/** Synchronous start. returnValue is set on every path so the renderer cannot hang. */
function onOverlaySync(channel: string, handler: (event: IpcMainEvent, payload: unknown) => void): void {
  ipcMain.on(channel, (event, payload: unknown) => {
    try {
      handler(event, payload);
    } catch (error) {
      console.error(`[whoop-widget] ${channel} failed`, error);
    } finally {
      event.returnValue = null;
    }
  });
}

function beginDrag(event: IpcMainEvent): void {
  if (!overlay || overlay.isDestroyed() || event.sender !== overlay.webContents) return;
  const cursor = screen.getCursorScreenPoint();
  const bounds = overlay.getBounds();
  if (!Number.isFinite(cursor.x) || !Number.isFinite(cursor.y) || !Number.isFinite(bounds.x) || !Number.isFinite(bounds.y)) return;
  drag = { cursorX: cursor.x, cursorY: cursor.y, originX: bounds.x, originY: bounds.y };
  dragging = true;
}

function fixedSize(scale: number): { width: number; height: number } {
  return { width: snapDip(OVERLAY_WIDTH, scale), height: snapDip(OVERLAY_HEIGHT, scale) };
}

function onDrag(event: IpcMainEvent, payload: unknown): void {
  if (!overlay || overlay.isDestroyed() || event.sender !== overlay.webContents || !isRecord(payload)) return;
  const phase = payload.phase;
  if (phase !== "move" && phase !== "end") return;
  if (phase === "end") {
    dragging = false;
    drag = null;
    saveClampedPosition();
    return;
  }
  if (!drag) return;
  const cursor = screen.getCursorScreenPoint();
  moveOverlay(cursor);
}

function moveOverlay(cursor: { x: number; y: number }): void {
  if (!overlay || overlay.isDestroyed() || !drag) return;
  if (!Number.isFinite(cursor.x) || !Number.isFinite(cursor.y)) return;
  const rawX = Math.round(drag.originX + (cursor.x - drag.cursorX));
  const rawY = Math.round(drag.originY + (cursor.y - drag.cursorY));
  if (!Number.isFinite(rawX) || !Number.isFinite(rawY)) return;
  const display = screen.getDisplayNearestPoint({ x: rawX, y: rawY });
  const size = fixedSize(display.scaleFactor || 1);
  const bounds = overlayDragBounds(
    { x: drag.originX, y: drag.originY },
    { x: drag.cursorX, y: drag.cursorY },
    cursor,
    size,
    display.workArea,
  );
  if (!bounds) return;
  overlay.setMinimumSize(bounds.width, bounds.height);
  overlay.setMaximumSize(bounds.width, bounds.height);
  overlay.setBounds(bounds);
}

function saveClampedPosition(): void {
  if (!overlay || overlay.isDestroyed() || !hostRef) return;
  const bounds = overlay.getBounds();
  if (!Number.isFinite(bounds.x) || !Number.isFinite(bounds.y) || !Number.isFinite(bounds.width) || !Number.isFinite(bounds.height)) return;
  const display = screen.getDisplayMatching(bounds);
  const point = overlayOrigin(bounds.x, bounds.y, display.workArea, { width: bounds.width, height: bounds.height });
  hostRef.controller.setOverlayPosition(point.x, point.y);
}
