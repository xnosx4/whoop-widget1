import type { OverlayBridge, OverlayModel } from "../shared/bridge";

const RING_RADIUS = 12;
const RING_LENGTH = 2 * Math.PI * RING_RADIUS;

const api = (window as unknown as { overlay?: OverlayBridge }).overlay;
const card = document.getElementById("card");
const bpm = document.getElementById("bpm");
const label = document.getElementById("label");
const heart = document.getElementById("heart");
const pinBtn = document.getElementById("pinBtn");
const bpmMetric = document.getElementById("bpmMetric");
const recoveryMetric = document.getElementById("recoveryMetric");
const sleepMetric = document.getElementById("sleepMetric");
const recoveryValue = document.getElementById("recoveryValue");
const sleepValue = document.getElementById("sleepValue");
const recoveryArc = document.getElementById("recoveryArc");
const sleepArc = document.getElementById("sleepArc");
const lockHint = document.getElementById("lockHint");
let locked = false;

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
  if (!card || !bpm || !label || !heart) return;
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
  const wasLocked = locked;
  locked = state.locked;
  card.classList.toggle("locked", locked);
  if (wasLocked && !locked) api?.setUnlockHover(false);
  if (pinBtn) {
    pinBtn.classList.toggle("pinned", locked);
    pinBtn.setAttribute("aria-label", locked ? "Unpin mini widget" : "Pin mini widget");
    pinBtn.title = locked
      ? "Unpin. Hover the widget and click the pin, or press Ctrl+Shift+L."
      : "Pin the mini widget so clicks pass through.";
    if (!locked) pinBtn.classList.remove("show");
  }
  if (lockHint && state.lockHint) {
    lockHint.hidden = false;
    window.setTimeout(() => {
      lockHint.hidden = true;
    }, 6000);
  }
}

function pinHovered(event: MouseEvent): boolean {
  if (!pinBtn) return false;
  const box = pinBtn.getBoundingClientRect();
  return event.clientX >= box.left && event.clientX <= box.right && event.clientY >= box.top && event.clientY <= box.bottom;
}

if (api && card && pinBtn) {
  api.onState(paint);
  pinBtn.addEventListener("click", () => api.setClickThrough(!locked));
  window.addEventListener("mousemove", (event) => {
    if (!locked) return;
    const box = card.getBoundingClientRect();
    const overCard = event.clientX >= box.left && event.clientX <= box.right && event.clientY >= box.top && event.clientY <= box.bottom;
    pinBtn.classList.toggle("show", overCard);
    api.setUnlockHover(pinHovered(event));
  });
  window.addEventListener("mouseleave", () => {
    pinBtn.classList.remove("show");
    if (locked) api.setUnlockHover(false);
  });
  card.addEventListener("pointerdown", (event: PointerEvent) => {
    if (event.button !== 0) return;
    const target = event.target;
    if (!(target instanceof Element)) return;
    if (target.closest("button, .pin-btn")) return;
    api.drag({ phase: "start", x: 0, y: 0 });
    event.preventDefault();
    try {
      card.setPointerCapture(event.pointerId);
    } catch {
      /* A synthetic pointer has no active id. A real press still captures. */
    }
    const move = () => api.drag({ phase: "move", x: 0, y: 0 });
    const up = () => {
      card.removeEventListener("pointermove", move);
      card.removeEventListener("pointerup", up);
      card.removeEventListener("pointercancel", up);
      api.drag({ phase: "end", x: 0, y: 0 });
    };
    card.addEventListener("pointermove", move);
    card.addEventListener("pointerup", up);
    card.addEventListener("pointercancel", up);
  });
}
