import type { PresencePatch } from "./presence";
import type { ResizeEdge } from "./window-placement";
import type { AppState } from "./types";

export interface ResizeGesture {
  phase: "start" | "move" | "end";
  edge: ResizeEdge;
  x: number;
  y: number;
}

export interface LiveHeartRate {
  bpm: number | null;
  connected: boolean;
  /** True when the reading is the demo preview, not a strap broadcast. */
  synthetic?: boolean;
}

export type PopoutId = "bpm" | "strain" | "steps";

export interface PopoutModel {
  bpm: number | null;
  connected: boolean;
  strainText: string;
  strainPercent: number;
  stepsText: string;
  pinned: boolean;
  hint: boolean;
}

export interface OverlayModel {
  bpm: number | null;
  live: boolean;
  connected: boolean;
  resting: number | null;
  average: number | null;
  max: number | null;
  demo: boolean;
  recovery: number | null;
  recoveryZone: "green" | "yellow" | "red" | "unknown";
  sleep: number | null;
  showBpm: boolean;
  showRecovery: boolean;
  showSleep: boolean;
  locked: boolean;
  lockHint: boolean;
}

export interface BluetoothChoice {
  id: string;
  name: string;
}

export interface BluetoothScanUpdate {
  devices: BluetoothChoice[];
  /** searching: still listening. list: show the devices. none: nothing advertised yet. selected: the scan was answered. */
  status: "searching" | "list" | "none" | "selected";
  quiet: boolean;
}

export interface OverlayBridge {
  onState(listener: (state: OverlayModel) => void): () => void;
  setOpacity(percent: number): void;
  setClickThrough(value: boolean): void;
  /** True while the pointer is over the unlock chip, so a locked overlay can be clicked there. */
  setUnlockHover(over: boolean): void;
  /** Start, move, and end only. The main process reads the cursor itself. */
  drag(gesture: { phase: "start" | "move" | "end"; x: number; y: number }): void;
}

export interface WhoopBridge {
  getState(): Promise<AppState>;
  refresh(): Promise<AppState>;
  setAlwaysOnTop(value: boolean): Promise<AppState>;
  setOpacity(percent: number): Promise<AppState>;
  setPresence(patch: PresencePatch): Promise<AppState>;
  setDemoMode(value: boolean): Promise<AppState>;
  setRefreshInterval(minutes: number): Promise<AppState>;
  saveCredentials(clientId: string, clientSecret: string): Promise<AppState>;
  connect(mode?: "hosted" | "own"): Promise<AppState>;
  disconnect(): Promise<AppState>;
  hideWindow(): Promise<void>;
  resizeWindow(gesture: ResizeGesture): void;
  toggleMaximize(): void;
  saveHeartRateDevice(id: string | null, name: string | null): Promise<AppState>;
  setLiveHeartRate(reading: LiveHeartRate): void;
  setOverlayEnabled(value: boolean): Promise<AppState>;
  setOverlayOpacity(percent: number): Promise<AppState>;
  setOverlayClickThrough(value: boolean): Promise<AppState>;
  setOverlayShortcut(shortcut: string): Promise<{ ok: boolean; message: string | null; state: AppState }>;
  setOverlayParts(parts: { showBpm?: boolean; showRecovery?: boolean; showSleep?: boolean }): Promise<AppState>;
  setPopoutEnabled(id: PopoutId, value: boolean): Promise<AppState>;
  setPopoutOpacity(id: PopoutId, percent: number): Promise<AppState>;
  setPopoutPinned(id: PopoutId, value: boolean): Promise<AppState>;
  chooseBluetoothDevice(id: string): void;
  cancelBluetooth(): void;
  /** Quiet scans retry a saved strap without leaving the picker open. */
  setBluetoothQuiet(quiet: boolean): void;
  /** Main process runs the quiet scan with a user gesture so startup is allowed to call requestDevice. */
  requestGestureScan(): Promise<void>;
  logBle(message: string): void;
  onBluetoothDevices(listener: (update: BluetoothScanUpdate) => void): () => void;
  copyText(value: string): Promise<void>;
  onState(listener: (state: AppState) => void): () => void;
  onOpenSettings(listener: () => void): () => void;
}
