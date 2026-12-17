import { contextBridge, ipcRenderer, type IpcRendererEvent } from "electron";
import { CHANNELS } from "../shared/channels";
import type { BluetoothScanUpdate, WhoopBridge } from "../shared/bridge";
import type { AppState } from "../shared/types";

function subscribe<T>(channel: string, listener: (payload: T) => void): () => void {
  const wrapped = (event: IpcRendererEvent, payload: T) => {
    void event;
    listener(payload);
  };
  ipcRenderer.on(channel, wrapped);
  return () => {
    ipcRenderer.removeListener(channel, wrapped);
  };
}

const api: WhoopBridge = {
  getState: () => ipcRenderer.invoke(CHANNELS.getState) as Promise<AppState>,
  refresh: () => ipcRenderer.invoke(CHANNELS.refresh) as Promise<AppState>,
  setAlwaysOnTop: (value) => ipcRenderer.invoke(CHANNELS.alwaysOnTop, value) as Promise<AppState>,
  setOpacity: (percent) => ipcRenderer.invoke(CHANNELS.opacity, percent) as Promise<AppState>,
  setPresence: (patch) => ipcRenderer.invoke(CHANNELS.presence, patch) as Promise<AppState>,
  setDemoMode: (value) => ipcRenderer.invoke(CHANNELS.demoMode, value) as Promise<AppState>,
  setRefreshInterval: (minutes) => ipcRenderer.invoke(CHANNELS.interval, minutes) as Promise<AppState>,
  saveCredentials: (clientId, clientSecret) =>
    ipcRenderer.invoke(CHANNELS.saveCredentials, { clientId, clientSecret }) as Promise<AppState>,
  connect: (mode) => ipcRenderer.invoke(CHANNELS.connect, mode) as Promise<AppState>,
  disconnect: () => ipcRenderer.invoke(CHANNELS.disconnect) as Promise<AppState>,
  hideWindow: () => ipcRenderer.invoke(CHANNELS.hide) as Promise<void>,
  resizeWindow: (gesture) => ipcRenderer.send(CHANNELS.resize, gesture),
  toggleMaximize: () => ipcRenderer.send(CHANNELS.maximize),
  saveHeartRateDevice: (id, name) => ipcRenderer.invoke(CHANNELS.heartRateDevice, { id, name }) as Promise<AppState>,
  setLiveHeartRate: (reading) => ipcRenderer.send(CHANNELS.liveHeartRate, reading),
  setOverlayEnabled: (value) => ipcRenderer.invoke(CHANNELS.overlayEnabled, value) as Promise<AppState>,
  setOverlayOpacity: (percent) => ipcRenderer.invoke(CHANNELS.overlayOpacity, percent) as Promise<AppState>,
  setOverlayClickThrough: (value) => ipcRenderer.invoke(CHANNELS.overlayClickThrough, value) as Promise<AppState>,
  setOverlayShortcut: (shortcut) =>
    ipcRenderer.invoke(CHANNELS.overlayShortcut, shortcut) as Promise<{ ok: boolean; message: string | null; state: AppState }>,
  setOverlayParts: (parts) => ipcRenderer.invoke(CHANNELS.overlayParts, parts) as Promise<AppState>,
  setPopoutEnabled: (id, value) => ipcRenderer.invoke(CHANNELS.popoutEnabled, { id, value }) as Promise<AppState>,
  setPopoutOpacity: (id, percent) => ipcRenderer.invoke(CHANNELS.popoutOpacity, { id, percent }) as Promise<AppState>,
  setPopoutPinned: (id, value) => ipcRenderer.invoke(CHANNELS.popoutPinned, { id, value }) as Promise<AppState>,
  chooseBluetoothDevice: (id) => ipcRenderer.send(CHANNELS.bluetoothChoose, id),
  cancelBluetooth: () => ipcRenderer.send(CHANNELS.bluetoothCancel),
  setBluetoothQuiet: (quiet) => ipcRenderer.sendSync(CHANNELS.bluetoothMode, quiet),
  requestGestureScan: () => ipcRenderer.invoke(CHANNELS.bluetoothGesture) as Promise<void>,
  logBle: (message) => ipcRenderer.send(CHANNELS.bleLog, message),
  onBluetoothDevices: (listener) => subscribe<BluetoothScanUpdate>(CHANNELS.bluetoothDevices, listener),
  copyText: (value) => ipcRenderer.invoke(CHANNELS.copyText, value) as Promise<void>,
  onState: (listener) => subscribe<AppState>(CHANNELS.stateEvent, listener),
  onOpenSettings: (listener) => subscribe<unknown>(CHANNELS.openSettingsEvent, () => listener()),
};

contextBridge.exposeInMainWorld("whoop", api);
