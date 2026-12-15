/**
 * Small always-on-top heart-rate window. It stays above borderless fullscreen
 * apps when the OS allows the screen-saver level. Exclusive fullscreen games
 * can still cover it.
 */
import { BrowserWindow, globalShortcut, ipcMain, screen, type IpcMainEvent } from "electron";
import path from "path";
import { CHANNELS } from "../shared/channels";
import { OVERLAY_HEIGHT, OVERLAY_MIN_HEIGHT, OVERLAY_MIN_WIDTH, OVERLAY_WIDTH } from "../shared/constants";
import type { LiveHeartRate, OverlayModel, ResizeGesture } from "../shared/bridge";
import { overlayStats } from "../shared/overlay-metrics";
import { isRecord } from "../shared/parse";
import { normalizeShortcut } from "../shared/settings";
import type { AppState } from "../shared/types";
import { isResizeEdge, resizeBounds, restoreWindowRect, type Rect, type ResizeEdge } from "../shared/window-placement";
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
let resizeDrag: { edge: ResizeEdge; startX: number; startY: number; bounds: Rect } | null = null;
let saveTimer: NodeJS.Timeout | null = null;

export function createBpmOverlay(host: Host): void {
  hostRef = host;
  const settings = host.controller.getSettings();
  const primary = screen.getPrimaryDisplay().workArea;
  const width = settings.overlayWidth ?? OVERLAY_WIDTH;
  const height = settings.overlayHeight ?? OVERLAY_HEIGHT;
  const rect = restoreWindowRect(
    {
      x: settings.overlayX ?? primary.x + primary.width - width - 24,
      y: settings.overlayY ?? primary.y + 24,
      width,
      height,
    },
    screen.getAllDisplays().map((display) => display.workArea),
    primary,
    { width: OVERLAY_WIDTH, height: OVERLAY_HEIGHT },
    { width: OVERLAY_MIN_WIDTH, height: OVERLAY_MIN_HEIGHT },
  );
  overlay = new BrowserWindow({
    width: rect.width,
    height: rect.height,
    x: rect.x,
    y: rect.y,
    minWidth: OVERLAY_MIN_WIDTH,
    minHeight: OVERLAY_MIN_HEIGHT,
    useContentSize: true,
    show: false,
    frame: false,
    transparent: true,
    backgroundColor: "#00000000",
    resizable: true,
    maximizable: false,
    fullscreenable: false,
    minimizable: false,
    skipTaskbar: true,
    focusable: false,
    alwaysOnTop: true,
    hasShadow: false,
    thickFrame: true,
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
  overlay.webContents.on("did-finish-load", () => {
    ready = true;
    pushOverlay();
  });
  overlay.on("close", (event) => {
    if (host.isQuitting()) return;
    event.preventDefault();
    host.controller.setOverlayEnabled(false);
  });
  const save = () => {
    if (host.screenshot || !overlay || overlay.isDestroyed()) return;
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      if (!overlay || overlay.isDestroyed()) return;
      const bounds = overlay.getContentBounds();
      host.controller.setOverlayFrame(bounds);
    }, 200);
  };
  overlay.on("moved", save);
  overlay.on("resized", save);
  void overlay.loadFile(path.join(__dirname, "../renderer/overlay.html"));
  ipcMain.on(CHANNELS.overlayResize, onResize);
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
    if (!overlay.isVisible()) overlay.showInactive();
  } else if (overlay.isVisible()) {
    overlay.hide();
  }
  const opacity = (state?.overlayOpacity ?? 100) / 100;
  overlay.setOpacity(Math.min(1, Math.max(0.2, opacity)));
  overlay.setIgnoreMouseEvents(state?.overlayClickThrough === true, { forward: true });
  pushOverlay();
}

export function registerOverlayShortcut(shortcut: string): boolean {
  if (!hostRef || hostRef.screenshot) return false;
  const next = normalizeShortcut(shortcut);
  if (registered) {
    try {
      globalShortcut.unregister(registered);
    } catch {
      /* The accelerator may already be gone. */
    }
    registered = "";
  }
  const ok = globalShortcut.register(next, () => {
    if (!hostRef) return;
    hostRef.controller.setOverlayEnabled(!hostRef.controller.getSettings().overlayEnabled);
  });
  if (!ok) return false;
  registered = next;
  return true;
}

export function unregisterOverlayShortcut(): void {
  if (!registered) return;
  try {
    globalShortcut.unregister(registered);
  } catch {
    /* Already unregistered during shutdown. */
  }
  registered = "";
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

function onResize(event: IpcMainEvent, payload: unknown): void {
  if (!overlay || event.sender !== overlay.webContents) return;
  const gesture = readGesture(payload);
  if (!gesture) return;
  if (gesture.phase === "end") {
    resizeDrag = null;
    const bounds = overlay.getContentBounds();
    hostRef?.controller.setOverlayFrame(bounds);
    return;
  }
  if (gesture.phase === "start") {
    resizeDrag = { edge: gesture.edge, startX: gesture.x, startY: gesture.y, bounds: overlay.getContentBounds() };
    return;
  }
  if (!resizeDrag || resizeDrag.edge !== gesture.edge) return;
  const [minWidth, minHeight] = overlay.getMinimumSize();
  overlay.setContentBounds(
    resizeBounds(resizeDrag.bounds, gesture.x - resizeDrag.startX, gesture.y - resizeDrag.startY, resizeDrag.edge, {
      width: minWidth,
      height: minHeight,
    }),
  );
}

function readGesture(payload: unknown): ResizeGesture | null {
  if (!isRecord(payload)) return null;
  if (payload.phase !== "start" && payload.phase !== "move" && payload.phase !== "end") return null;
  if (typeof payload.edge !== "string" || !isResizeEdge(payload.edge)) return null;
  if (typeof payload.x !== "number" || typeof payload.y !== "number") return null;
  if (!Number.isFinite(payload.x) || !Number.isFinite(payload.y)) return null;
  return { phase: payload.phase, edge: payload.edge, x: payload.x, y: payload.y };
}
