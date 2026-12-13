import { present } from "../shared/present";
import type { AppState } from "../shared/types";

const RECOVERY_RADIUS = 52;
const MINI_RADIUS = 36;
const LAYOUT_KEY = "whoop-widget-layout";

const refreshBtn = byId<HTMLButtonElement>("refreshBtn");
const settingsBtn = byId<HTMLButtonElement>("settingsBtn");
const pinBtn = byId<HTMLButtonElement>("pinBtn");
const compactBtn = byId<HTMLButtonElement>("compactBtn");
const minimizeBtn = byId<HTMLButtonElement>("minimizeBtn");
const closeBtn = byId<HTMLButtonElement>("closeBtn");
const dashboard = byId<HTMLElement>("dashboard");
const settings = byId<HTMLElement>("settings");
const banner = byId<HTMLElement>("banner");
const ringScore = byId<HTMLElement>("ringScore");
const percentSign = byId<HTMLElement>("percentSign");
const ringCaption = byId<HTMLElement>("ringCaption");
const ringNote = byId<HTMLElement>("ringNote");
const ringValue = byId<SVGCircleElement>("ringValue");
const recovery = byId<HTMLElement>("recovery");
const strainGauge = byId<HTMLElement>("strainGauge");
const strainRing = byId<SVGCircleElement>("strainRing");
const strainValue = byId<HTMLElement>("strainValue");
const sleepGauge = byId<HTMLElement>("sleepGauge");
const sleepRing = byId<SVGCircleElement>("sleepRing");
const sleepPerformance = byId<HTMLElement>("sleepPerformance");
const sleepDuration = byId<HTMLElement>("sleepDuration");
const hrvValue = byId<HTMLElement>("hrvValue");
const hrvUnit = byId<HTMLElement>("hrvUnit");
const rhrValue = byId<HTMLElement>("rhrValue");
const rhrUnit = byId<HTMLElement>("rhrUnit");
const respValue = byId<HTMLElement>("respValue");
const respUnit = byId<HTMLElement>("respUnit");
const calValue = byId<HTMLElement>("calValue");
const calUnit = byId<HTMLElement>("calUnit");
const updatedLabel = byId<HTMLElement>("updatedLabel");
const sourcePill = byId<HTMLElement>("sourcePill");
const brandSub = byId<HTMLElement>("brandSub");
const clientId = byId<HTMLInputElement>("clientId");
const clientSecret = byId<HTMLInputElement>("clientSecret");
const redirectUri = byId<HTMLInputElement>("redirectUri");
const copyRedirect = byId<HTMLButtonElement>("copyRedirect");
const connectBtn = byId<HTMLButtonElement>("connectBtn");
const disconnectBtn = byId<HTMLButtonElement>("disconnectBtn");
const intervalButtons = Array.from(document.querySelectorAll<HTMLButtonElement>("#interval [data-minutes]"));
const delayButtons = Array.from(document.querySelectorAll<HTMLButtonElement>("#screensaverDelay [data-minutes]"));
const topToggle = byId<HTMLInputElement>("topToggle");
const fullscreenToggle = byId<HTMLInputElement>("fullscreenToggle");
const screensaverToggle = byId<HTMLInputElement>("screensaverToggle");
const screensaverFill = byId<HTMLElement>("screensaverFill");
const everyScreenToggle = byId<HTMLInputElement>("everyScreenToggle");
const lockToggle = byId<HTMLInputElement>("lockToggle");
const everyDesktopToggle = byId<HTMLInputElement>("everyDesktopToggle");
const demoToggle = byId<HTMLInputElement>("demoToggle");
const settingsMessage = byId<HTMLElement>("settingsMessage");

let latest: AppState | null = null;
let signingIn = false;
let applying = false;
let copyTimer = 0;
let sawScreensaver = false;
let screensaverOrigin: { x: number; y: number } | null = null;
let screensaverArmed = false;

if (new URLSearchParams(window.location.search).get("cover") === "1") {
  document.body.dataset.cover = "1";
  document.body.dataset.screensaver = "1";
}

if (intervalButtons.length !== 4) throw new Error("Missing refresh intervals");
if (delayButtons.length !== 5) throw new Error("Missing idle screen delays");

applyLayout(readLayout());

function byId<T extends Element>(id: string): T {
  const node = document.getElementById(id);
  if (!node) throw new Error(`Missing #${id}`);
  return node as unknown as T;
}

function paintRing(circle: SVGCircleElement, radius: number, percent: number): void {
  const circumference = 2 * Math.PI * radius;
  const clamped = Math.max(0, Math.min(100, percent));
  circle.style.strokeDasharray = `${circumference}`;
  circle.style.strokeDashoffset = `${circumference * (1 - clamped / 100)}`;
  circle.style.opacity = clamped <= 0 ? "0" : "1";
}

function setSegment(buttons: HTMLButtonElement[], minutes: number): void {
  for (const button of buttons) {
    const on = Number(button.dataset.minutes) === minutes;
    button.setAttribute("aria-checked", on ? "true" : "false");
    button.tabIndex = on ? 0 : -1;
  }
}

function syncCheck(input: HTMLInputElement, checked: boolean): void {
  if (document.activeElement !== input) input.checked = checked;
}

function readLayout(): "compact" | "expanded" {
  try {
    return localStorage.getItem(LAYOUT_KEY) === "compact" ? "compact" : "expanded";
  } catch {
    return "expanded";
  }
}

function applyLayout(layout: "compact" | "expanded"): void {
  const compact = layout === "compact";
  document.body.dataset.layout = layout;
  compactBtn.setAttribute("aria-pressed", compact ? "true" : "false");
  compactBtn.title = compact ? "Expanded view" : "Compact view";
  compactBtn.setAttribute("aria-label", compact ? "Switch to expanded view" : "Switch to compact view");
  try {
    localStorage.setItem(LAYOUT_KEY, layout);
  } catch {
    /* The layout still applies for this session when storage is blocked. */
  }
}

function render(state: AppState): void {
  latest = state;
  const view = present(state, Date.now());
  applying = true;

  document.body.dataset.zone = view.zone;
  brandSub.textContent = view.subtitle;
  recovery.setAttribute("aria-label", view.recoveryAria);
  ringScore.textContent = view.recoveryText;
  percentSign.hidden = !view.showPercent;
  ringCaption.textContent = view.caption;
  ringNote.hidden = !view.showCalibrating;
  paintRing(ringValue, RECOVERY_RADIUS, view.ringPercent);
  paintRing(strainRing, MINI_RADIUS, view.strainPercent);
  paintRing(sleepRing, MINI_RADIUS, view.sleepRingPercent);

  strainValue.textContent = view.strainText;
  strainGauge.setAttribute(
    "aria-label",
    view.strainText === "—" ? "Day strain unavailable" : `Day strain ${view.strainText} out of 21`,
  );
  sleepPerformance.textContent = view.sleepPerformanceText;
  sleepDuration.textContent = view.sleepDurationText;
  sleepGauge.setAttribute(
    "aria-label",
    view.sleepPerformanceText === "—"
      ? "Sleep unavailable"
      : `Sleep ${view.sleepPerformanceText}, time asleep ${view.sleepDurationText}`,
  );
  hrvValue.textContent = view.hrvText;
  rhrValue.textContent = view.rhrText;
  respValue.textContent = view.respiratoryText;
  calValue.textContent = view.caloriesText;
  hrvUnit.hidden = view.hrvText === "—";
  rhrUnit.hidden = view.rhrText === "—";
  respUnit.hidden = view.respiratoryText === "—";
  calUnit.hidden = view.caloriesText === "—";

  banner.hidden = !view.banner;
  banner.textContent = view.banner ?? "";
  banner.className = `banner${view.bannerTone ? ` ${view.bannerTone}` : ""}`;
  updatedLabel.textContent = view.updatedLabel;
  sourcePill.textContent = view.sourceLabel;
  sourcePill.dataset.source = state.dashboard.source;

  refreshBtn.classList.toggle("spinning", state.busy);
  refreshBtn.disabled = state.busy;
  pinBtn.classList.toggle("active", state.alwaysOnTop);
  pinBtn.setAttribute("aria-pressed", state.alwaysOnTop ? "true" : "false");
  settingsBtn.setAttribute("aria-pressed", settings.hidden ? "false" : "true");

  if (document.activeElement !== clientId) clientId.value = state.clientId;
  redirectUri.value = state.redirectUri;
  clientSecret.placeholder = state.secretSaved ? "Saved on this PC — paste only to replace" : "Paste client secret";
  setSegment(intervalButtons, state.refreshIntervalMinutes);
  setSegment(delayButtons, state.screensaverMinutes);
  screensaverFill.hidden = !state.showOnScreensaver;
  syncCheck(topToggle, state.alwaysOnTop);
  syncCheck(fullscreenToggle, state.aboveFullscreen);
  syncCheck(screensaverToggle, state.showOnScreensaver);
  syncCheck(everyScreenToggle, state.everyScreen);
  syncCheck(lockToggle, state.showOnLockScreen);
  syncCheck(everyDesktopToggle, state.everyDesktop);
  if (state.screensaverActive && !sawScreensaver) {
    screensaverOrigin = null;
    screensaverArmed = false;
  }
  sawScreensaver = state.screensaverActive;
  if (!document.body.dataset.cover) {
    document.body.dataset.screensaver = state.screensaverActive ? "1" : "0";
  }
  if (document.activeElement !== demoToggle) demoToggle.checked = state.demoMode;
  connectBtn.textContent = state.connected ? "Reconnect" : "Connect WHOOP";
  connectBtn.disabled = state.busy;
  disconnectBtn.disabled = !state.connected || state.busy;
  if (!signingIn) settingsMessage.textContent = state.connectionError ?? "";

  applying = false;
  document.body.dataset.ready = "1";
}

function bindSegment(buttons: HTMLButtonElement[], onPick: (minutes: number) => void): void {
  const group = buttons[0]?.parentElement;
  for (const button of buttons) {
    button.addEventListener("click", () => {
      if (applying) return;
      const minutes = Number(button.dataset.minutes);
      if (!Number.isFinite(minutes)) return;
      onPick(minutes);
    });
  }
  group?.addEventListener("keydown", (event) => {
    if (event.key !== "ArrowRight" && event.key !== "ArrowLeft" && event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
    event.preventDefault();
    const current = buttons.findIndex((button) => button.getAttribute("aria-checked") === "true");
    const delta = event.key === "ArrowLeft" || event.key === "ArrowUp" ? -1 : 1;
    const next = buttons[(current + delta + buttons.length) % buttons.length];
    if (!next) return;
    next.focus();
    next.click();
  });
}

function setSettingsOpen(open: boolean): void {
  settings.hidden = !open;
  dashboard.hidden = open;
  settingsBtn.setAttribute("aria-pressed", open ? "true" : "false");
  if (open && !clientId.value) clientId.focus();
}

function bind(api: NonNullable<Window["whoop"]>): void {
  refreshBtn.addEventListener("click", () => {
    void api.refresh();
  });
  settingsBtn.addEventListener("click", () => setSettingsOpen(settings.hidden));
  pinBtn.addEventListener("click", () => {
    if (latest) void api.setAlwaysOnTop(!latest.alwaysOnTop);
  });
  compactBtn.addEventListener("click", () => {
    applyLayout(document.body.dataset.layout === "compact" ? "expanded" : "compact");
  });
  minimizeBtn.addEventListener("click", () => {
    void api.hideWindow();
  });
  closeBtn.addEventListener("click", () => {
    void api.hideWindow();
  });
  copyRedirect.addEventListener("click", () => {
    void api.copyText(redirectUri.value).then(() => {
      copyRedirect.textContent = "COPIED";
      window.clearTimeout(copyTimer);
      copyTimer = window.setTimeout(() => {
        copyRedirect.textContent = "COPY";
      }, 1200);
    });
  });
  connectBtn.addEventListener("click", () => {
    void signIn(api);
  });
  disconnectBtn.addEventListener("click", () => {
    void api.disconnect();
  });
  bindSegment(intervalButtons, (minutes) => {
    setSegment(intervalButtons, minutes);
    void api.setRefreshInterval(minutes);
  });
  bindSegment(delayButtons, (minutes) => {
    setSegment(delayButtons, minutes);
    void api.setPresence({ screensaverMinutes: minutes });
  });
  fullscreenToggle.addEventListener("change", () => {
    if (applying) return;
    void api.setPresence({ aboveFullscreen: fullscreenToggle.checked });
  });
  screensaverToggle.addEventListener("change", () => {
    if (applying) return;
    void api.setPresence({ showOnScreensaver: screensaverToggle.checked });
  });
  everyScreenToggle.addEventListener("change", () => {
    if (applying) return;
    void api.setPresence({ everyScreen: everyScreenToggle.checked });
  });
  lockToggle.addEventListener("change", () => {
    if (applying) return;
    void api.setPresence({ showOnLockScreen: lockToggle.checked });
  });
  everyDesktopToggle.addEventListener("change", () => {
    if (applying) return;
    void api.setPresence({ everyDesktop: everyDesktopToggle.checked });
  });
  topToggle.addEventListener("change", () => {
    if (applying) return;
    void api.setAlwaysOnTop(topToggle.checked);
  });
  window.addEventListener("mousemove", (event) => {
    if (document.body.dataset.screensaver !== "1") {
      screensaverOrigin = null;
      screensaverArmed = false;
      return;
    }
    if (!screensaverOrigin) {
      screensaverOrigin = { x: event.screenX, y: event.screenY };
      window.setTimeout(() => {
        screensaverArmed = document.body.dataset.screensaver === "1";
      }, 900);
      return;
    }
    if (!screensaverArmed) {
      screensaverOrigin = { x: event.screenX, y: event.screenY };
      return;
    }
    const dx = event.screenX - screensaverOrigin.x;
    const dy = event.screenY - screensaverOrigin.y;
    if (dx * dx + dy * dy > 36) {
      screensaverOrigin = null;
      screensaverArmed = false;
      void api.dismissScreensaver();
    }
  });
  demoToggle.addEventListener("change", () => {
    if (applying) return;
    void api.setDemoMode(demoToggle.checked);
  });
  document.addEventListener("keydown", (event) => {
    if (document.body.dataset.screensaver === "1") {
      if (event.key === "Shift" || event.key === "Control" || event.key === "Alt" || event.key === "Meta") return;
      void api.dismissScreensaver();
      return;
    }
    if (event.key === "Escape" && !settings.hidden) setSettingsOpen(false);
  });
  document.addEventListener("contextmenu", (event) => {
    if (event.target instanceof HTMLInputElement) return;
    event.preventDefault();
  });
  api.onState(render);
  api.onOpenSettings(() => setSettingsOpen(true));
  setInterval(() => {
    if (!latest) return;
    updatedLabel.textContent = present(latest, Date.now()).updatedLabel;
  }, 30_000);
}

async function signIn(api: NonNullable<Window["whoop"]>): Promise<void> {
  signingIn = true;
  settingsMessage.textContent = "Waiting for WHOOP in your browser…";
  connectBtn.disabled = true;
  try {
    const saved = await api.saveCredentials(clientId.value, clientSecret.value);
    if (saved.connectionError) {
      signingIn = false;
      render(saved);
      return;
    }
    clientSecret.value = "";
    const next = await api.connect();
    signingIn = false;
    render(next);
    if (!next.connectionError && next.connected) setSettingsOpen(false);
  } finally {
    signingIn = false;
    connectBtn.disabled = latest?.busy ?? false;
  }
}

function boot(): void {
  const api = window.whoop;
  if (!api) {
    banner.hidden = false;
    banner.textContent = "The widget bridge didn't load. Restart the app.";
    document.body.dataset.ready = "1";
    return;
  }
  bind(api);
  void api.getState().then(render);
}

boot();
