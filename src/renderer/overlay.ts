import type { OverlayBridge, OverlayModel } from "../shared/bridge";
import { heartRateZone } from "../shared/heart-rate";
import { isResizeEdge } from "../shared/window-placement";

const api = (window as unknown as { overlay?: OverlayBridge }).overlay;
const card = document.getElementById("card");
const bpm = document.getElementById("bpm");
const label = document.getElementById("label");
const sub = document.getElementById("sub");
const heart = document.getElementById("heart");
const lockBtn = document.getElementById("lockBtn");
const opacity = document.getElementById("opacity") as HTMLInputElement | null;

function whole(value: number | null): string {
  return value == null ? "—" : String(Math.round(value));
}

function paint(state: OverlayModel): void {
  if (!card || !bpm || !label || !sub || !heart) return;
  const zone = state.live ? heartRateZone(state.bpm, state.max) : null;
  card.dataset.zone = zone == null ? "" : String(zone);
  card.classList.toggle("disconnected", !state.live);
  heart.classList.toggle("pulse", state.live);
  if (state.live && state.bpm != null) {
    bpm.textContent = String(state.bpm);
    label.textContent = state.demo ? "Live · demo" : "Live";
  } else if (state.resting != null) {
    bpm.textContent = whole(state.resting);
    label.textContent = "Resting";
  } else if (state.average != null) {
    bpm.textContent = whole(state.average);
    label.textContent = "Today avg";
  } else {
    bpm.textContent = "--";
    label.textContent = state.connected ? "No signal" : "Disconnected";
  }
  const parts: string[] = [];
  if (state.average != null) parts.push(`today avg ${whole(state.average)}`);
  if (state.max != null) parts.push(`max ${whole(state.max)}`);
  sub.textContent = parts.join(" · ");
}

if (api && card && lockBtn && opacity) {
  api.onState(paint);
  lockBtn.addEventListener("click", () => api.setClickThrough(true));
  opacity.addEventListener("input", () => api.setOpacity(Number(opacity.value)));
  for (const handle of Array.from(card.querySelectorAll<HTMLElement>(".resize-handle"))) {
    handle.addEventListener("pointerdown", (event: PointerEvent) => {
      if (event.button !== 0) return;
      const edge = handle.dataset.edge ?? "";
      if (!isResizeEdge(edge)) return;
      event.preventDefault();
      handle.setPointerCapture(event.pointerId);
      api.resize({ phase: "start", edge, x: event.screenX, y: event.screenY });
      const move = (ev: PointerEvent) => api.resize({ phase: "move", edge, x: ev.screenX, y: ev.screenY });
      const up = (ev: PointerEvent) => {
        handle.removeEventListener("pointermove", move);
        handle.removeEventListener("pointerup", up);
        api.resize({ phase: "end", edge, x: ev.screenX, y: ev.screenY });
      };
      handle.addEventListener("pointermove", move);
      handle.addEventListener("pointerup", up);
    });
  }
}
