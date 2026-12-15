import { contextBridge, ipcRenderer, type IpcRendererEvent } from "electron";
import { CHANNELS } from "../shared/channels";
import type { OverlayBridge, OverlayModel, ResizeGesture } from "../shared/bridge";

const api: OverlayBridge = {
  onState: (listener) => {
    const wrapped = (_event: IpcRendererEvent, payload: OverlayModel) => listener(payload);
    ipcRenderer.on(CHANNELS.overlayState, wrapped);
    return () => ipcRenderer.removeListener(CHANNELS.overlayState, wrapped);
  },
  setOpacity: (percent) => ipcRenderer.send(CHANNELS.overlayOpacity, percent),
  setClickThrough: (value) => ipcRenderer.send(CHANNELS.overlayClickThrough, value),
  setUnlockHover: (over) => ipcRenderer.send(CHANNELS.overlayHit, over),
  resize: (gesture: ResizeGesture) => ipcRenderer.send(CHANNELS.overlayResize, gesture),
  drag: (gesture) => ipcRenderer.send(CHANNELS.overlayDrag, gesture),
};

contextBridge.exposeInMainWorld("overlay", api);
