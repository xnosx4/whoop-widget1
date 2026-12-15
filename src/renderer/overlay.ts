import type { OverlayBridge, OverlayModel } from "../shared/bridge";
import { isResizeEdge } from "../shared/window-placement";

const RING_RADIUS = 12;
const RING_LENGTH = 2 * Math.PI * RING_RADIUS;

const api = (window as unknown as { overlay?: OverlayBridge }).overlay;
const card = document.getElementById("card");
const bpm = document.getElementById("bpm");
const label = document.getElementById("label");
const sub = document.getElementById("sub");
const heart = document.getElementById("heart");
const lockBtn = document.getElementById("lockBtn");
const opacity = document.getElementById("opacity") as HTMLInputElement | null;
const bpmMetric = document.getElementById("bpmMetric");
const recoveryMetric = document.getElementById("recoveryMetric");
const sleepMetric = document.getElementById("sleepMetric");
const recoveryValue = document.getElementById("recoveryValue");
const sleepValue = document.getElementById("sleepValue");
const recoveryArc = document.getElementById("recoveryArc");
const sleepArc = document.getElementById("sleepArc");
const unlockChip = document.getElementById("unlockChip");
const lockHint = document.getElementById("lockHint");

function whole(value: number | null): string {
  return value == null ? "—" : String(Math.round(value));
}

function percent(value: number | null): string {
  return value == null ? "—" : `${Math.round(value)}%`;
}

function paintArc(circle: HTMLElement | null, value: number | null): void {
  if (!(circle instanceof SVGCircleElement)) return;
  const amount = value == null ? 0 : Math.max(0, Math.min(100, value)) / 100;
  circle.style.strokeDasharray = `${RING_LENGTH}`;
  circle.style.strokeDashoffset = `${RING_LENGTH * (1 - amount)}`;
}

function paint(state: OverlayModel): void {
  if (!card || !bpm || !label || !sub || !heart) return;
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
  if (bpmMetric) bpmMetric.hidden = !state.showBpm;
  if (recoveryMetric) {
    recoveryMetric.hidden = !state.showRecovery;
    recoveryMetric.dataset.band = state.recoveryZone;
  }
  if (sleepMetric) sleepMetric.hidden = !state.showSleep;
  if (recoveryValue) recoveryValue.textContent = percent(state.recovery);
  if (sleepValue) sleepValue.textContent = percent(state.sleep);
  paintArc(recoveryArc, state.recovery);
  paintArc(sleepArc, state.sleep);
  if (unlockChip) unlockChip.hidden = !state.locked;
  if (lockHint && state.lockHint) {
    lockHint.hidden = false;
    window.setTimeout(() => {
      lockHint.hidden = true;
    }, 6000);
  }
}

function chipHovered(event: MouseEvent): boolean {
  if (!unlockChip || unlockChip.hidden) return false;
  const box = unlockChip.getBoundingClientRect();
  return event.clientX >= box.left && event.clientX <= box.right && event.clientY >= box.top && event.clientY <= box.bottom;
}

if (api && card && lockBtn && opacity) {
  api.onState(paint);
  lockBtn.addEventListener("click", () => api.setClickThrough(true));
  unlockChip?.addEventListener("click", () => api.setClickThrough(false));
  window.addEventListener("mousemove", (event) => {
    const over = chipHovered(event);
    unlockChip?.classList.toggle("show", over);
    api.setUnlockHover(over);
  });
  card.addEventListener("pointerdown", (event: PointerEvent) => {
    if (event.button !== 0) return;
    const target = event.target;
    if (!(target instanceof Element)) return;
    if (target.closest(".resize-handle, button, input, .tools, .unlock")) return;
    event.preventDefault();
    card.setPointerCapture(event.pointerId);
    api.drag({ phase: "start", x: event.screenX, y: event.screenY });
    const move = (ev: PointerEvent) => api.drag({ phase: "move", x: ev.screenX, y: ev.screenY });
    const up = (ev: PointerEvent) => {
      card.removeEventListener("pointermove", move);
      card.removeEventListener("pointerup", up);
      api.drag({ phase: "end", x: ev.screenX, y: ev.screenY });
    };
    card.addEventListener("pointermove", move);
    card.addEventListener("pointerup", up);
  });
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
