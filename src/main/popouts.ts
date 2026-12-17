/**
 * BPM pop-out and Strain pop-out. Each is its own fixed window.
 * Drag, pin, and opacity follow the Mini widget, with separate saved state.
 */
import { BrowserWindow, ipcMain, screen, type IpcMainEvent } from "electron";
import path from "path";
import { CHANNELS } from "../shared/channels";
import { BPM_POPOUT_NAME, POPOUT_HEIGHT, POPOUT_WIDTH, STEPS_POPOUT_NAME, STRAIN_POPOUT_NAME } from "../shared/constants";
import type { LiveHeartRate, PopoutId, PopoutModel } from "../shared/bridge";
import { floatingCloseShouldStayOpen } from "../shared/floating-close";
import { overlayDragBounds, overlayIgnoresMouse, overlayOrigin, snapDip } from "../shared/overlay-metrics";
import { formatSteps, formatStrain, strainPercent } from "../shared/format";
import { isRecord } from "../shared/parse";
import type { AppState } from "../shared/types";
import type { WidgetController } from "./controller";

interface Host {
  controller: WidgetController;
  screenshot: boolean;
  isQuitting: () => boolean;
  getState: () => AppState | null;
}

interface Drag {
  cursorX: number;
  cursorY: number;
  originX: number;
  originY: number;
}

const NAMES: Record<PopoutId, string> = { bpm: BPM_POPOUT_NAME, strain: STRAIN_POPOUT_NAME, steps: STEPS_POPOUT_NAME };
const NUDGE: Record<PopoutId, number> = { bpm: POPOUT_WIDTH + 16, strain: (POPOUT_WIDTH + 16) * 2, steps: (POPOUT_WIDTH + 16) * 3 };

class Popout {
  win: BrowserWindow | null = null;
  ready = false;
  dragging = false;
  drag: Drag | null = null;
  appliedOpacity = -1;
  appliedIgnore: boolean | null = null;
  pointerOverPin = false;

  constructor(readonly id: PopoutId) {}

  get name(): string {
    return NAMES[this.id];
  }
}

const popouts: Record<PopoutId, Popout> = { bpm: new Popout("bpm"), strain: new Popout("strain"), steps: new Popout("steps") };
let hostRef: Host | null = null;
let live: LiveHeartRate = { bpm: null, connected: false };
let ipcReady = false;

export function createPopouts(host: Host): void {
  hostRef = host;
  ensureIpc();
  createOne("bpm");
  createOne("strain");
  createOne("steps");
  syncPopouts(host.controller.getState());
}

export function popoutWindow(id: PopoutId): BrowserWindow | null {
  return popouts[id].win;
}

export function syncPopouts(state: AppState | null): void {
  syncOne(popouts.bpm, state);
  syncOne(popouts.strain, state);
  syncOne(popouts.steps, state);
}

function createOne(id: PopoutId): void {
  if (!hostRef) return;
  const pop = popouts[id];
  const settings = hostRef.controller.getSettings();
  const primary = screen.getPrimaryDisplay();
  const scale = primary.scaleFactor || 1;
  const width = snapDip(POPOUT_WIDTH, scale);
  const height = snapDip(POPOUT_HEIGHT, scale);
  const savedX = id === "bpm" ? settings.bpmPopoutX : id === "strain" ? settings.strainPopoutX : settings.stepsPopoutX;
  const savedY = id === "bpm" ? settings.bpmPopoutY : id === "strain" ? settings.strainPopoutY : settings.stepsPopoutY;
  const nearest = screen.getDisplayNearestPoint({
    x: Math.round(savedX ?? primary.workArea.x + primary.workArea.width - width),
    y: Math.round(savedY ?? primary.workArea.y + 24),
  }).workArea;
  let origin = overlayOrigin(savedX, savedY, nearest, { width, height });
  if (savedX == null) origin = overlayOrigin(origin.x - NUDGE[id], origin.y, nearest, { width, height });
  const rect = { x: snapDip(origin.x, scale), y: snapDip(origin.y, scale), width, height };
  const win = new BrowserWindow({
    width: rect.width,
    height: rect.height,
    x: rect.x,
    y: rect.y,
    minWidth: rect.width,
    minHeight: rect.height,
    maxWidth: rect.width,
    maxHeight: rect.height,
    title: pop.name,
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
    roundedCorners: false,
    webPreferences: {
      preload: path.join(__dirname, "popout-preload.js"),
      additionalArguments: [`--popout=${id}`],
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  pop.win = win;
  try {
    win.setAlwaysOnTop(true, "screen-saver");
  } catch {
    win.setAlwaysOnTop(true);
  }
  try {
    win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  } catch {
    /* Some desktops have no virtual workspaces. */
  }
  win.setMenuBarVisibility(false);
  win.once("ready-to-show", () => {
    if (pop.win !== win || win.isDestroyed()) return;
    try {
      win.setBounds(rect);
      win.setTitle(pop.name);
      win.setBackgroundColor("#00000000");
    } catch (error) {
      console.error(`[whoop-widget] ${pop.name} bounds failed`, error);
    }
    pop.ready = true;
    push(pop);
    const state = hostRef?.controller.getState() ?? null;
    if (hostRef?.screenshot || enabled(pop, state)) win.showInactive();
  });
  win.webContents.on("did-finish-load", () => {
    win.setTitle(pop.name);
    push(pop);
  });
  win.on("close", (event) => {
    if (!floatingCloseShouldStayOpen(hostRef?.isQuitting() === true)) return;
    event.preventDefault();
  });
  void win.loadFile(path.join(__dirname, `../renderer/${id}-popout.html`));
}

function enabled(pop: Popout, state: AppState | null): boolean {
  if (!state) return false;
  if (pop.id === "bpm") return state.bpmPopoutEnabled;
  if (pop.id === "strain") return state.strainPopoutEnabled;
  return state.stepsPopoutEnabled;
}

function opacityOf(pop: Popout, state: AppState | null): number {
  const percent = !state ? 100 : pop.id === "bpm" ? state.bpmPopoutOpacity : pop.id === "strain" ? state.strainPopoutOpacity : state.stepsPopoutOpacity;
  return Math.min(1, Math.max(0.2, percent / 100));
}

function pinned(pop: Popout, state: AppState | null): boolean {
  if (!state) return false;
  if (pop.id === "bpm") return state.bpmPopoutPinned;
  if (pop.id === "strain") return state.strainPopoutPinned;
  return state.stepsPopoutPinned;
}

function syncOne(pop: Popout, state: AppState | null): void {
  const win = pop.win;
  if (!win || win.isDestroyed() || !hostRef) return;
  const show = hostRef.screenshot || enabled(pop, state);
  if (show) {
    if (pop.ready && !win.isVisible()) win.showInactive();
  } else if (win.isVisible()) {
    win.hide();
  }
  if (!pop.dragging) {
    const opacity = opacityOf(pop, state);
    if (opacity !== pop.appliedOpacity) {
      win.setOpacity(opacity);
      pop.appliedOpacity = opacity;
    }
    applyPointer(pop, pinned(pop, state));
  }
  push(pop);
}

function applyPointer(pop: Popout, locked: boolean): void {
  const win = pop.win;
  if (pop.dragging || !win || win.isDestroyed()) return;
  if (!locked) pop.pointerOverPin = false;
  const ignore = overlayIgnoresMouse(locked, pop.pointerOverPin);
  if (ignore === pop.appliedIgnore) return;
  win.setIgnoreMouseEvents(ignore, ignore ? { forward: true } : undefined);
  pop.appliedIgnore = ignore;
}

function push(pop: Popout): void {
  const win = pop.win;
  if (!pop.ready || !win || win.isDestroyed() || !hostRef) return;
  const state = hostRef.getState();
  const showing = live.connected && live.bpm != null && live.synthetic !== true;
  const model: PopoutModel = {
    bpm: showing ? live.bpm : null,
    connected: showing,
    strainText: formatStrain(state?.dashboard.strain ?? null),
    strainPercent: strainPercent(state?.dashboard.strain ?? null),
    stepsText: formatSteps(state?.dashboard.steps ?? null),
    pinned: pinned(pop, state),
    hint: hostRef.controller.consumePopoutHint(pop.id),
  };
  win.webContents.send(CHANNELS.popoutState, model);
}

function owner(event: IpcMainEvent): Popout | null {
  for (const pop of Object.values(popouts)) {
    if (pop.win && !pop.win.isDestroyed() && event.sender === pop.win.webContents) return pop;
  }
  return null;
}

function ensureIpc(): void {
  if (ipcReady) return;
  ipcReady = true;
  ipcMain.on(CHANNELS.popoutDragStart, (event) => {
    try {
      beginDrag(event);
    } catch (error) {
      console.error("[whoop-widget] pop-out drag start failed", error);
    } finally {
      event.returnValue = null;
    }
  });
  ipcMain.on(CHANNELS.popoutDrag, (event, payload: unknown) => {
    try {
      onDrag(event, payload);
    } catch (error) {
      console.error("[whoop-widget] pop-out drag failed", error);
    }
  });
  ipcMain.on(CHANNELS.popoutHit, (event, payload: unknown) => {
    const pop = owner(event);
    if (!pop || !hostRef || !isRecord(payload)) return;
    const state = hostRef.controller.getState();
    if (!pinned(pop, state)) {
      applyPointer(pop, false);
      return;
    }
    pop.pointerOverPin = payload.over === true;
    applyPointer(pop, true);
  });
  ipcMain.on(CHANNELS.popoutPin, (event, payload: unknown) => {
    const pop = owner(event);
    if (!pop || !isRecord(payload)) return;
    hostRef?.controller.setPopoutPinned(pop.id, payload.value === true);
  });
  ipcMain.on(CHANNELS.liveHeartRate, (_event, payload: unknown) => {
    live = readLive(payload);
    push(popouts.bpm);
    push(popouts.strain);
    push(popouts.steps);
  });
}

function beginDrag(event: IpcMainEvent): void {
  const pop = owner(event);
  const win = pop?.win;
  if (!pop || !win || win.isDestroyed()) return;
  const cursor = screen.getCursorScreenPoint();
  const bounds = win.getBounds();
  if (!Number.isFinite(cursor.x) || !Number.isFinite(cursor.y) || !Number.isFinite(bounds.x) || !Number.isFinite(bounds.y)) return;
  pop.drag = { cursorX: cursor.x, cursorY: cursor.y, originX: bounds.x, originY: bounds.y };
  pop.dragging = true;
}

function onDrag(event: IpcMainEvent, payload: unknown): void {
  const pop = owner(event);
  const win = pop?.win;
  if (!pop || !win || win.isDestroyed() || !isRecord(payload)) return;
  const phase = payload.phase;
  if (phase !== "move" && phase !== "end") return;
  if (phase === "end") {
    pop.dragging = false;
    pop.drag = null;
    savePosition(pop);
    return;
  }
  if (!pop.drag) return;
  const cursor = screen.getCursorScreenPoint();
  move(pop, cursor);
}

function move(pop: Popout, cursor: { x: number; y: number }): void {
  const win = pop.win;
  if (!win || win.isDestroyed() || !pop.drag) return;
  if (!Number.isFinite(cursor.x) || !Number.isFinite(cursor.y)) return;
  const rawX = Math.round(pop.drag.originX + (cursor.x - pop.drag.cursorX));
  const rawY = Math.round(pop.drag.originY + (cursor.y - pop.drag.cursorY));
  if (!Number.isFinite(rawX) || !Number.isFinite(rawY)) return;
  const display = screen.getDisplayNearestPoint({ x: rawX, y: rawY });
  const size = { width: snapDip(POPOUT_WIDTH, display.scaleFactor || 1), height: snapDip(POPOUT_HEIGHT, display.scaleFactor || 1) };
  const bounds = overlayDragBounds(
    { x: pop.drag.originX, y: pop.drag.originY },
    { x: pop.drag.cursorX, y: pop.drag.cursorY },
    cursor,
    size,
    display.workArea,
  );
  if (!bounds) return;
  win.setMinimumSize(bounds.width, bounds.height);
  win.setMaximumSize(bounds.width, bounds.height);
  win.setBounds(bounds);
}

function savePosition(pop: Popout): void {
  const win = pop.win;
  if (!win || win.isDestroyed() || !hostRef) return;
  const bounds = win.getBounds();
  if (![bounds.x, bounds.y, bounds.width, bounds.height].every(Number.isFinite)) return;
  const display = screen.getDisplayMatching(bounds);
  const point = overlayOrigin(bounds.x, bounds.y, display.workArea, { width: bounds.width, height: bounds.height });
  hostRef.controller.setPopoutPosition(pop.id, point.x, point.y);
}

function readLive(payload: unknown): LiveHeartRate {
  if (!isRecord(payload)) return { bpm: null, connected: false, synthetic: false };
  const synthetic = payload.synthetic === true;
  const bpm = typeof payload.bpm === "number" && payload.bpm >= 1 && payload.bpm <= 300 ? Math.round(payload.bpm) : null;
  return { bpm, connected: payload.connected === true && bpm != null && !synthetic, synthetic };
}
