import { contextBridge, ipcRenderer, type IpcRendererEvent } from "electron";
import { CHANNELS } from "../shared/channels";
import type { PopoutId, PopoutModel } from "../shared/bridge";

const argument = process.argv.find((item) => item.startsWith("--popout="));
const id: PopoutId = argument?.endsWith("steps") ? "steps" : argument?.endsWith("strain") ? "strain" : "bpm";

const api = {
  id,
  onState: (listener: (state: PopoutModel) => void) => {
    const wrapped = (_event: IpcRendererEvent, payload: PopoutModel) => listener(payload);
    ipcRenderer.on(CHANNELS.popoutState, wrapped);
    return () => ipcRenderer.removeListener(CHANNELS.popoutState, wrapped);
  },
  setPinned: (value: boolean) => ipcRenderer.send(CHANNELS.popoutPin, { id, value }),
  setHover: (over: boolean) => ipcRenderer.send(CHANNELS.popoutHit, { id, over }),
  drag: (gesture: { phase: "start" | "move" | "end"; x: number; y: number }) => {
    if (gesture.phase === "start") {
      ipcRenderer.sendSync(CHANNELS.popoutDragStart, { id, ...gesture });
      return;
    }
    ipcRenderer.send(CHANNELS.popoutDrag, { id, ...gesture });
  },
};

contextBridge.exposeInMainWorld("popout", api);
