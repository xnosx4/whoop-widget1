import { contextBridge, ipcRenderer, type IpcRendererEvent } from "electron";
import { CHANNELS } from "../shared/channels";
import type { OverlayBridge, OverlayModel } from "../shared/bridge";

const api: OverlayBridge = {
  onState: (listener) => {
    const wrapped = (_event: IpcRendererEvent, payload: OverlayModel) => listener(payload);
    ipcRenderer.on(CHANNELS.overlayState, wrapped);
    return () => ipcRenderer.removeListener(CHANNELS.overlayState, wrapped);
  },
  setOpacity: (percent) => ipcRenderer.send(CHANNELS.overlayOpacity, percent),
  setClickThrough: (value) => ipcRenderer.send(CHANNELS.overlayClickThrough, value),
  setUnlockHover: (over) => ipcRenderer.send(CHANNELS.overlayHit, over),
  drag: (gesture) => {
    if (gesture.phase === "start") {
      ipcRenderer.sendSync(CHANNELS.overlayDragStart, gesture);
      return;
    }
    ipcRenderer.send(CHANNELS.overlayDrag, gesture);
  },
};

contextBridge.exposeInMainWorld("overlay", api);
