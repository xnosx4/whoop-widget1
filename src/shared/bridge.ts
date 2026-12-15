import type { PresencePatch } from "./presence";
import type { ResizeEdge } from "./window-placement";
import type { AppState } from "./types";

export interface ResizeGesture {
  phase: "start" | "move" | "end";
  edge: ResizeEdge;
  x: number;
  y: number;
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
  connect(): Promise<AppState>;
  disconnect(): Promise<AppState>;
  hideWindow(): Promise<void>;
  resizeWindow(gesture: ResizeGesture): void;
  toggleMaximize(): void;
  copyText(value: string): Promise<void>;
  onState(listener: (state: AppState) => void): () => void;
  onOpenSettings(listener: () => void): () => void;
}
