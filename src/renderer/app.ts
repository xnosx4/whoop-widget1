import { DEMO_LIVE_BPM } from "../shared/constants";
import { formatLocalWhen } from "../shared/format";
import { rangeMarker } from "../shared/health";
import { heartRateZone, isLiveBeat } from "../shared/heart-rate";
import { present } from "../shared/present";
import type { AppState, HealthReading, HealthReport } from "../shared/types";
import { isResizeEdge, windowScale } from "../shared/window-placement";
import { bindStrap, reconnectSaved, type StrapReading } from "./strap";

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
const healthBtn = byId<HTMLButtonElement>("healthBtn");
const healthBack = byId<HTMLButtonElement>("healthBack");
const healthPanel = byId<HTMLElement>("health");
const healthSummary = byId<HTMLElement>("healthSummary");
const healthAsOf = byId<HTMLElement>("healthAsOf");
const healthNote = byId<HTMLElement>("healthNote");
const healthList = byId<HTMLElement>("healthList");
const bpmCard = byId<HTMLElement>("bpmCard");
const bpmHeart = byId<HTMLElement>("bpmHeart");
const bpmLabel = byId<HTMLElement>("bpmLabel");
const bpmValue = byId<HTMLElement>("bpmValue");
const bpmSub = byId<HTMLElement>("bpmSub");
const bpmRest = byId<HTMLElement>("bpmRest");
const bpmStatus = byId<HTMLElement>("bpmStatus");
const healthHeart = byId<HTMLElement>("healthHeart");
const healthBpmLabel = byId<HTMLElement>("healthBpmLabel");
const healthBpmValue = byId<HTMLElement>("healthBpmValue");
const healthBpmSub = byId<HTMLElement>("healthBpmSub");
const strapPicker = byId<HTMLElement>("strapPicker");
const strapList = byId<HTMLElement>("strapList");
const strapCancel = byId<HTMLButtonElement>("strapCancel");
const overlayToggle = byId<HTMLInputElement>("overlayToggle");
const overlayClickToggle = byId<HTMLInputElement>("overlayClickToggle");
const overlayShortcutInput = byId<HTMLInputElement>("overlayShortcut");
const overlayShortcutHint = byId<HTMLElement>("overlayShortcutHint");
const overlayOpacitySlider = byId<HTMLInputElement>("overlayOpacity");
const overlayOpacityValue = byId<HTMLElement>("overlayOpacityValue");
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
const topToggle = byId<HTMLInputElement>("topToggle");
const fullscreenToggle = byId<HTMLInputElement>("fullscreenToggle");
const screensaverToggle = byId<HTMLInputElement>("screensaverToggle");
const lockToggle = byId<HTMLInputElement>("lockToggle");
const everyDesktopToggle = byId<HTMLInputElement>("everyDesktopToggle");
const demoToggle = byId<HTMLInputElement>("demoToggle");
const opacitySlider = byId<HTMLInputElement>("opacitySlider");
const opacityValue = byId<HTMLElement>("opacityValue");
const settingsMessage = byId<HTMLElement>("settingsMessage");

let latest: AppState | null = null;
let strap: StrapReading = { bpm: null, gattConnected: false, beatAt: null, message: null };
let triedReconnect = false;
let publishedLive = "";
let signingIn = false;
let offeredSetup = false;
let applying = false;
let copyTimer = 0;

if (intervalButtons.length !== 4) throw new Error("Missing refresh intervals");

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
      : `Sleep ${view.sleepPerformanceText}, time asleep ${view.sleepDurationText.replace("\n", ", ")}`,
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
  renderHealth(state.health);
  paintHeart(state);
  if (!triedReconnect && !state.demoMode && state.heartRateDeviceId) {
    triedReconnect = true;
    void reconnectSaved(state.heartRateDeviceId);
  }

  if (document.activeElement !== clientId) clientId.value = state.clientId;
  redirectUri.value = state.redirectUri;
  clientSecret.placeholder = state.secretSaved ? "Saved on this PC — paste only to replace" : "Paste client secret";
  setSegment(intervalButtons, state.refreshIntervalMinutes);
  syncCheck(topToggle, state.alwaysOnTop);
  syncCheck(fullscreenToggle, state.aboveFullscreen);
  syncCheck(screensaverToggle, state.showOnScreensaver);
  syncCheck(lockToggle, state.showOnLockScreen);
  syncCheck(everyDesktopToggle, state.everyDesktop);
  if (document.activeElement !== demoToggle) demoToggle.checked = state.demoMode;
  if (document.activeElement !== overlayToggle) overlayToggle.checked = state.overlayEnabled;
  if (document.activeElement !== overlayClickToggle) overlayClickToggle.checked = state.overlayClickThrough;
  if (document.activeElement !== overlayShortcutInput) overlayShortcutInput.value = state.overlayShortcut;
  if (document.activeElement !== overlayOpacitySlider) {
    overlayOpacitySlider.value = String(state.overlayOpacity);
    overlayOpacityValue.textContent = `${state.overlayOpacity}%`;
  }
  if (document.activeElement !== opacitySlider) opacitySlider.value = String(state.opacity);
  opacityValue.textContent = `${state.opacity}% solid`;
  applyCardAlpha(state.opacity);
  connectBtn.textContent = state.connected ? "Reconnect" : "Connect account";
  connectBtn.disabled = state.busy;
  disconnectBtn.disabled = !state.connected || state.busy;
  if (!signingIn) settingsMessage.textContent = state.connectionError ?? "";

  applying = false;
  document.body.dataset.ready = "1";
  if (!offeredSetup && !state.secretSaved) {
    offeredSetup = true;
    setSettingsOpen(true);
  }
  applyWindowScale();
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

const scrollMemory: Record<"dashboard" | "settings" | "health", number> = { dashboard: 0, settings: 0, health: 0 };

function currentView(): "dashboard" | "settings" | "health" {
  if (!settings.hidden) return "settings";
  if (!healthPanel.hidden) return "health";
  return "dashboard";
}

function viewElement(view: "dashboard" | "settings" | "health"): HTMLElement {
  if (view === "settings") return settings;
  if (view === "health") return healthPanel;
  return dashboard;
}

function setView(view: "dashboard" | "settings" | "health"): void {
  const leaving = currentView();
  scrollMemory[leaving] = viewElement(leaving).scrollTop;
  dashboard.hidden = view !== "dashboard";
  settings.hidden = view !== "settings";
  healthPanel.hidden = view !== "health";
  healthBtn.hidden = view !== "dashboard";
  settingsBtn.setAttribute("aria-pressed", view === "settings" ? "true" : "false");
  healthBtn.setAttribute("aria-pressed", view === "health" ? "true" : "false");
  viewElement(view).scrollTop = scrollMemory[view];
  if (view === "settings" && !clientId.value) clientId.focus();
  applyWindowScale();
}

function setSettingsOpen(open: boolean): void {
  setView(open ? "settings" : "dashboard");
}

const HEALTH_ICONS: Record<HealthReading["key"], string> = {
  rhr: `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 19s-6-3.6-6-7.6A3.2 3.2 0 0 1 12 8.6a3.2 3.2 0 0 1 6 2.8C18 15.4 12 19 12 19z"></path></svg>`,
  hrv: `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 12h3l2-5 3 10 2-5h8"></path></svg>`,
  spo2: `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3.5s6 5.2 6 9.2a6 6 0 0 1-12 0c0-4 6-9.2 6-9.2z"></path></svg>`,
  skinTemp: `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M10 14.2V5.5a2 2 0 1 1 4 0v8.7a3.4 3.4 0 1 1-4 0z"></path><path d="M12 8.5v6"></path></svg>`,
  respiratory: `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 8c2.2 0 2.2 2.2 4.4 2.2S10.6 8 12.8 8 15 10.2 17.2 10.2 19.4 8 21 8"></path><path d="M4 14c2.2 0 2.2 2.2 4.4 2.2s2.2-2.2 4.4-2.2 2.2 2.2 4.4 2.2 2.2-2.2 3.8-2.2"></path></svg>`,
};

const HEALTH_STATUS: Record<HealthReading["status"], string> = {
  "in-range": "In range",
  "out-of-range": "Out of range",
  unavailable: "No reading",
  learning: "Learning range",
};

function renderHealth(report: HealthReport): void {
  healthSummary.textContent = report.summary;
  const when = formatLocalWhen(report.asOf);
  healthAsOf.textContent = when ? `as of ${when.text}` : "as of —";
  healthNote.hidden = !report.pending;
  healthList.replaceChildren(...report.readings.map(healthCard));
}

function healthCard(reading: HealthReading): HTMLElement {
  const card = document.createElement("article");
  card.className = `health-card ${reading.status}`;
  const top = document.createElement("div");
  top.className = "health-card-top";
  const icon = document.createElement("span");
  icon.innerHTML = HEALTH_ICONS[reading.key];
  const label = document.createElement("span");
  label.className = "health-label";
  label.textContent = reading.label;
  const state = document.createElement("span");
  state.className = "health-state";
  state.textContent = HEALTH_STATUS[reading.status];
  top.append(icon, label, state);
  const value = document.createElement("div");
  value.className = "health-value";
  value.textContent = reading.value == null ? "—" : reading.value.toFixed(reading.digits);
  if (reading.value != null) {
    const unit = document.createElement("small");
    unit.textContent = reading.unit;
    value.append(unit);
  }
  card.append(top, value);
  if (reading.value != null && reading.low != null && reading.high != null) {
    const marker = rangeMarker(reading.value, reading.low, reading.high);
    const track = document.createElement("div");
    track.className = "range-track";
    const band = document.createElement("div");
    band.className = "range-band";
    band.style.left = `${marker.bandLeft}%`;
    band.style.width = `${marker.bandWidth}%`;
    const dot = document.createElement("div");
    dot.className = "range-mark";
    dot.style.left = `${marker.marker}%`;
    track.append(band, dot);
    const ends = document.createElement("div");
    ends.className = "range-ends";
    const low = document.createElement("span");
    low.textContent = reading.low.toFixed(reading.digits);
    const high = document.createElement("span");
    high.textContent = reading.high.toFixed(reading.digits);
    ends.append(low, high);
    card.append(track, ends);
  }
  return card;
}

function applyWindowScale(): void {
  const header = document.querySelector("header")?.getBoundingClientRect().height ?? 0;
  const footer = document.querySelector("footer")?.getBoundingClientRect().height ?? 0;
  const launch = healthBtn.hidden ? 0 : healthBtn.getBoundingClientRect().height + 8;
  const dashboardHeight = window.innerHeight - header - footer - launch;
  document.documentElement.style.setProperty("--ui", windowScale(window.innerWidth, dashboardHeight).toFixed(3));
  const wide = window.innerWidth >= window.screen.availWidth - 16;
  const tall = window.innerHeight >= window.screen.availHeight - 16;
  document.body.classList.toggle("maximized", wide && tall);
}

function bindResize(api: NonNullable<Window["whoop"]>): void {
  for (const handle of Array.from(document.querySelectorAll<HTMLElement>(".resize-handle"))) {
    handle.addEventListener("pointerdown", (event: PointerEvent) => {
      if (event.button !== 0) return;
      const edge = handle.dataset.edge ?? "";
      if (!isResizeEdge(edge)) return;
      event.preventDefault();
      handle.setPointerCapture(event.pointerId);
      api.resizeWindow({ phase: "start", edge, x: event.screenX, y: event.screenY });
      const move = (ev: PointerEvent) => {
        api.resizeWindow({ phase: "move", edge, x: ev.screenX, y: ev.screenY });
      };
      const up = (ev: PointerEvent) => {
        handle.removeEventListener("pointermove", move);
        handle.removeEventListener("pointerup", up);
        api.resizeWindow({ phase: "end", edge, x: ev.screenX, y: ev.screenY });
      };
      handle.addEventListener("pointermove", move);
      handle.addEventListener("pointerup", up);
    });
  }
  document.querySelector("header")?.addEventListener("dblclick", (event: Event) => {
    const target = event.target;
    if (target instanceof Element && target.closest(".controls")) return;
    api.toggleMaximize();
  });
}

function bind(api: NonNullable<Window["whoop"]>): void {
  refreshBtn.addEventListener("click", () => {
    void api.refresh();
  });
  settingsBtn.addEventListener("click", () => setSettingsOpen(settings.hidden));
  healthBtn.addEventListener("click", () => setView("health"));
  bindStrap(api, (reading) => {
    strap = reading;
    if (latest) paintHeart(latest);
  });
  api.onBluetoothDevices((devices) => {
    strapPicker.hidden = false;
    strapList.replaceChildren();
    if (devices.length === 0) {
      const empty = document.createElement("p");
      empty.className = "hint";
      empty.textContent = "Looking for a strap…";
      strapList.append(empty);
      return;
    }
    for (const device of devices) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "strap-choice";
      button.textContent = device.name || "Unknown strap";
      button.addEventListener("click", () => {
        api.chooseBluetoothDevice(device.id);
        strapPicker.hidden = true;
      });
      strapList.append(button);
    }
  });
  strapCancel.addEventListener("click", () => {
    api.cancelBluetooth();
    strapPicker.hidden = true;
  });
  overlayToggle.addEventListener("change", () => {
    if (applying) return;
    void api.setOverlayEnabled(overlayToggle.checked);
  });
  overlayClickToggle.addEventListener("change", () => {
    if (applying) return;
    void api.setOverlayClickThrough(overlayClickToggle.checked);
  });
  overlayShortcutInput.addEventListener("change", () => {
    void api.setOverlayShortcut(overlayShortcutInput.value).then((result) => {
      overlayShortcutHint.textContent = result.message ?? "";
      render(result.state);
    });
  });
  overlayOpacitySlider.addEventListener("input", () => {
    const percent = Number(overlayOpacitySlider.value);
    overlayOpacityValue.textContent = `${percent}%`;
    void api.setOverlayOpacity(percent);
  });
  healthBack.addEventListener("click", () => setView("dashboard"));
  bindResize(api);
  window.addEventListener("resize", applyWindowScale);
  applyWindowScale();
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
  fullscreenToggle.addEventListener("change", () => {
    if (applying) return;
    void api.setPresence({ aboveFullscreen: fullscreenToggle.checked });
  });
  screensaverToggle.addEventListener("change", () => {
    if (applying) return;
    void api.setPresence({ showOnScreensaver: screensaverToggle.checked });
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
  demoToggle.addEventListener("change", () => {
    if (applying) return;
    void api.setDemoMode(demoToggle.checked);
  });
  opacitySlider.addEventListener("input", () => {
    const percent = Number(opacitySlider.value);
    opacityValue.textContent = `${percent}% solid`;
    applyCardAlpha(percent);
    void api.setOpacity(percent);
  });
  document.addEventListener("keydown", (event) => {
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

function applyCardAlpha(percent: number): void {
  const alpha = Math.min(100, Math.max(20, percent)) / 100;
  document.documentElement.style.setProperty("--card-alpha", String(alpha));
}

function fmtBpm(value: number | null): string {
  return value == null ? "—" : String(Math.round(value));
}

function paintHeart(state: AppState): void {
  const beatLive = strap.gattConnected && strap.bpm != null && isLiveBeat(strap.beatAt, Date.now());
  const demoLive = state.demoMode && !strap.gattConnected;
  const liveBpm = beatLive ? strap.bpm : demoLive ? DEMO_LIVE_BPM : null;
  const live = liveBpm != null;
  const fallback = state.dashboard.restingHeartRate ?? state.dashboard.averageHeartRate;
  const number = live ? String(liveBpm) : fmtBpm(fallback);
  const caption = live
    ? demoLive
      ? "Live · demo"
      : "Live"
    : strap.gattConnected
      ? "No signal"
      : state.dashboard.restingHeartRate != null
        ? "Resting"
        : state.dashboard.averageHeartRate != null
          ? "Today avg"
          : "No signal";
  const zone = live ? heartRateZone(liveBpm, state.dashboard.maxHeartRate) : null;
  const sub = `today avg ${fmtBpm(state.dashboard.averageHeartRate)} · max ${fmtBpm(state.dashboard.maxHeartRate)}`;
  bpmValue.textContent = number;
  bpmLabel.textContent = caption;
  bpmSub.textContent = sub;
  bpmRest.textContent = `Resting ${fmtBpm(state.dashboard.restingHeartRate)}`;
  bpmCard.classList.toggle("disconnected", !live);
  bpmCard.dataset.hrZone = zone == null ? "" : String(zone);
  bpmHeart.classList.toggle("pulse", live);
  bpmStatus.hidden = !strap.message;
  bpmStatus.textContent = strap.message ?? "";
  healthBpmValue.textContent = number;
  healthBpmLabel.textContent = caption;
  healthBpmSub.textContent = sub;
  healthHeart.classList.toggle("disconnected", !live);
  healthHeart.dataset.hrZone = zone == null ? "" : String(zone);
  for (const button of Array.from(document.querySelectorAll<HTMLButtonElement>(".connect-strap"))) {
    button.dataset.connected = strap.gattConnected ? "true" : "false";
    button.textContent = strap.gattConnected ? "Disconnect" : "Connect strap";
  }
  const key = `${liveBpm}:${live}`;
  if (key !== publishedLive && window.whoop) {
    publishedLive = key;
    window.whoop.setLiveHeartRate({ bpm: live ? liveBpm : null, connected: live });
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
  window.setInterval(() => {
    if (latest) paintHeart(latest);
  }, 1000);
  void api.getState().then(render);
}

boot();
