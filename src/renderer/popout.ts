import type { PopoutModel } from "../shared/bridge";

const RING_RADIUS = 44;
const RING_LENGTH = 2 * Math.PI * RING_RADIUS;

interface PopoutBridge {
  id: "bpm" | "strain" | "steps";
  onState(listener: (state: PopoutModel) => void): () => void;
  setPinned(value: boolean): void;
  setHover(over: boolean): void;
  drag(gesture: { phase: "start" | "move" | "end"; x: number; y: number }): void;
}

const api = (window as unknown as { popout?: PopoutBridge }).popout;
const card = document.getElementById("card");
const pinBtn = document.getElementById("pinBtn");
const heart = document.getElementById("heart");
const bpm = document.getElementById("bpm");
const label = document.getElementById("label");
const strain = document.getElementById("strain");
const strainArc = document.getElementById("strainArc");
const steps = document.getElementById("steps");
const lockHint = document.getElementById("lockHint");
const popoutNames = { bpm: "BPM pop-out", strain: "Strain pop-out", steps: "Steps pop-out" } as const;
const popoutKey = document.body.dataset.popout === "strain" || document.body.dataset.popout === "steps" ? document.body.dataset.popout : "bpm";
const name = popoutNames[popoutKey];
let pinned = false;

function paint(state: PopoutModel): void {
  pinned = state.pinned;
  if (card) card.classList.toggle("disconnected", document.body.dataset.popout === "bpm" && !state.connected);
  if (heart) heart.classList.toggle("pulse", state.connected);
  if (bpm) bpm.textContent = state.connected && state.bpm != null ? String(state.bpm) : "--";
  if (label) label.textContent = state.connected ? "Live" : "Not connected";
  if (strain) strain.textContent = state.strainText;
  if (steps) steps.textContent = state.stepsText;
  if (strainArc instanceof SVGCircleElement) {
    const amount = Math.max(0, Math.min(100, state.strainPercent)) / 100;
    strainArc.style.strokeDasharray = `${RING_LENGTH}`;
    strainArc.style.strokeDashoffset = `${RING_LENGTH * (1 - amount)}`;
  }
  if (pinBtn) {
    pinBtn.classList.toggle("pinned", pinned);
    pinBtn.setAttribute("aria-label", pinned ? `Unpin ${name}` : `Pin ${name}`);
    pinBtn.title = pinned ? `Unpin ${name}` : `Pin ${name}`;
    if (!pinned) pinBtn.classList.remove("show");
  }
  if (lockHint && state.hint) {
    lockHint.hidden = false;
    window.setTimeout(() => {
      lockHint.hidden = true;
    }, 6000);
  }
}

function overPin(event: MouseEvent): boolean {
  if (!pinBtn) return false;
  const box = pinBtn.getBoundingClientRect();
  return event.clientX >= box.left && event.clientX <= box.right && event.clientY >= box.top && event.clientY <= box.bottom;
}

if (api && card && pinBtn) {
  api.onState(paint);
  pinBtn.addEventListener("click", () => api.setPinned(!pinned));
  window.addEventListener("mousemove", (event) => {
    if (!pinned) return;
    const box = card.getBoundingClientRect();
    const overCard = event.clientX >= box.left && event.clientX <= box.right && event.clientY >= box.top && event.clientY <= box.bottom;
    pinBtn.classList.toggle("show", overCard);
    api.setHover(overPin(event));
  });
  window.addEventListener("mouseleave", () => {
    pinBtn.classList.remove("show");
    if (pinned) api.setHover(false);
  });
  card.addEventListener("pointerdown", (event: PointerEvent) => {
    if (event.button !== 0) return;
    const target = event.target;
    if (!(target instanceof Element) || target.closest("button, .pin-btn")) return;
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
