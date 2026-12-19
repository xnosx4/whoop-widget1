import { formatBatteryPercent } from "../shared/battery";
import { DEMO_LIVE_BPM } from "../shared/constants";
import { formatLocalWhen, formatMonthDay, formatPercent, formatRespiratory, formatSleepDuration, formatStrain, formatWhole } from "../shared/format";
import { rangeMarker } from "../shared/health";
import { heartRateZone, isLiveBeat } from "../shared/heart-rate";
import { present } from "../shared/present";
import { recoveryZone } from "../shared/recovery";
import { TREND_INSET, TREND_VIEW, placeTrendTip, trendDraw, withinDays, type TrendSample } from "../shared/trends";
import type { AppState, HealthDay, HealthReading, HealthReport, SleepDetail, TrendPoint, WorkoutItem, WorkoutReport } from "../shared/types";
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
const detailNav = byId<HTMLElement>("detailNav");
const trendsBtn = byId<HTMLButtonElement>("trendsBtn");
const healthBtn = byId<HTMLButtonElement>("healthBtn");
const workoutsBtn = byId<HTMLButtonElement>("workoutsBtn");
const healthBack = byId<HTMLButtonElement>("healthBack");
const settingsBack = byId<HTMLButtonElement>("settingsBack");
const healthPanel = byId<HTMLElement>("health");
const healthSummary = byId<HTMLElement>("healthSummary");
const healthAsOf = byId<HTMLElement>("healthAsOf");
const healthNote = byId<HTMLElement>("healthNote");
const healthList = byId<HTMLElement>("healthList");
const healthDays = byId<HTMLElement>("healthDays");
const trendsView = byId<HTMLElement>("trendsView");
const trendsBack = byId<HTMLButtonElement>("trendsBack");
const trend7 = byId<HTMLButtonElement>("trend7");
const trend30 = byId<HTMLButtonElement>("trend30");
const trendsNote = byId<HTMLElement>("trendsNote");
const trendCharts = byId<HTMLElement>("trendCharts");
const workoutsView = byId<HTMLElement>("workoutsView");
const workoutsBack = byId<HTMLButtonElement>("workoutsBack");
const workoutNote = byId<HTMLElement>("workoutNote");
const workoutReconnect = byId<HTMLButtonElement>("workoutReconnect");
const workoutList = byId<HTMLElement>("workoutList");
const bpmCard = byId<HTMLElement>("bpmCard");
const bpmHeart = byId<HTMLElement>("bpmHeart");
const bpmLabel = byId<HTMLElement>("bpmLabel");
const bpmValue = byId<HTMLElement>("bpmValue");
const bpmSub = byId<HTMLElement>("bpmSub");
const bpmRest = byId<HTMLElement>("bpmRest");
const bpmStatus = byId<HTMLElement>("bpmStatus");
const strapBattery = byId<HTMLElement>("strapBattery");
const healthStrapBattery = byId<HTMLElement>("healthStrapBattery");
const healthHeart = byId<HTMLElement>("healthHeart");
const healthBpmLabel = byId<HTMLElement>("healthBpmLabel");
const healthBpmValue = byId<HTMLElement>("healthBpmValue");
const healthBpmSub = byId<HTMLElement>("healthBpmSub");
const strapPicker = byId<HTMLElement>("strapPicker");
const strapList = byId<HTMLElement>("strapList");
const strapCancel = byId<HTMLButtonElement>("strapCancel");
const overlayToggle = byId<HTMLInputElement>("overlayToggle");
const overlayBpmToggle = byId<HTMLInputElement>("overlayBpmToggle");
const overlayRecoveryToggle = byId<HTMLInputElement>("overlayRecoveryToggle");
const overlaySleepToggle = byId<HTMLInputElement>("overlaySleepToggle");
const overlayClickToggle = byId<HTMLInputElement>("overlayClickToggle");
const overlayShortcutInput = byId<HTMLInputElement>("overlayShortcut");
const overlayShortcutHint = byId<HTMLElement>("overlayShortcutHint");
const overlayOpacitySlider = byId<HTMLInputElement>("overlayOpacity");
const overlayOpacityValue = byId<HTMLElement>("overlayOpacityValue");
const bpmPopoutToggle = byId<HTMLInputElement>("bpmPopoutToggle");
const bpmPopoutOpacitySlider = byId<HTMLInputElement>("bpmPopoutOpacity");
const bpmPopoutOpacityValue = byId<HTMLElement>("bpmPopoutOpacityValue");
const strainPopoutToggle = byId<HTMLInputElement>("strainPopoutToggle");
const strainPopoutOpacitySlider = byId<HTMLInputElement>("strainPopoutOpacity");
const strainPopoutOpacityValue = byId<HTMLElement>("strainPopoutOpacityValue");
const stepsTile = byId<HTMLElement>("stepsTile");
const stepsValue = byId<HTMLElement>("stepsValue");
const stepsPopoutToggle = byId<HTMLInputElement>("stepsPopoutToggle");
const stepsPopoutOpacitySlider = byId<HTMLInputElement>("stepsPopoutOpacity");
const stepsPopoutOpacityValue = byId<HTMLElement>("stepsPopoutOpacityValue");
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
const sleepGauge = byId<HTMLButtonElement>("sleepGauge");
const sleepView = byId<HTMLElement>("sleepView");
const sleepBack = byId<HTMLButtonElement>("sleepBack");
const sleepLead = byId<HTMLElement>("sleepLead");
const sleepHours = byId<HTMLElement>("sleepHours");
const sleepNote = byId<HTMLElement>("sleepNote");
const sleepStages = byId<HTMLElement>("sleepStages");
const sleepFacts = byId<HTMLElement>("sleepFacts");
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
const connectWhoopBtn = byId<HTMLButtonElement>("connectWhoopBtn");
const hostedNote = byId<HTMLElement>("hostedNote");
const advancedAuth = byId<HTMLDetailsElement>("advancedAuth");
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
let strap: StrapReading = { bpm: null, gattConnected: false, beatAt: null, battery: null, message: null };
let triedReconnect = false;
let publishedLive = "";
let signingIn = false;
let offeredSetup = false;
let applying = false;
let trendDays: 7 | 30 = 7;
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
  stepsValue.textContent = view.stepsText;
  stepsTile.setAttribute("aria-label", view.stepsText === "—" ? "Steps unavailable since waking" : `Steps ${view.stepsText} since waking`);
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
  renderSleep(state.sleep);
  renderTrends(state.trends, state.trendsNote);
  renderWorkouts(state.workouts);
  paintHeart(state);
  if (!triedReconnect && !state.demoMode && (state.heartRateDeviceId || state.heartRateDeviceName)) {
    triedReconnect = true;
    void reconnectSaved(state.heartRateDeviceId, state.heartRateDeviceName);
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
  if (document.activeElement !== overlayBpmToggle) overlayBpmToggle.checked = state.overlayShowBpm;
  if (document.activeElement !== overlayRecoveryToggle) overlayRecoveryToggle.checked = state.overlayShowRecovery;
  if (document.activeElement !== overlaySleepToggle) overlaySleepToggle.checked = state.overlayShowSleep;
  if (document.activeElement !== overlayClickToggle) overlayClickToggle.checked = state.overlayClickThrough;
  if (document.activeElement !== overlayShortcutInput) overlayShortcutInput.value = state.overlayShortcut;
  if (document.activeElement !== overlayOpacitySlider) {
    overlayOpacitySlider.value = String(state.overlayOpacity);
    overlayOpacityValue.textContent = `${state.overlayOpacity}%`;
  }
  if (document.activeElement !== bpmPopoutToggle) bpmPopoutToggle.checked = state.bpmPopoutEnabled;
  if (document.activeElement !== bpmPopoutOpacitySlider) {
    bpmPopoutOpacitySlider.value = String(state.bpmPopoutOpacity);
    bpmPopoutOpacityValue.textContent = `${state.bpmPopoutOpacity}%`;
  }
  if (document.activeElement !== strainPopoutToggle) strainPopoutToggle.checked = state.strainPopoutEnabled;
  if (document.activeElement !== strainPopoutOpacitySlider) {
    strainPopoutOpacitySlider.value = String(state.strainPopoutOpacity);
    strainPopoutOpacityValue.textContent = `${state.strainPopoutOpacity}%`;
  }
  if (document.activeElement !== stepsPopoutToggle) stepsPopoutToggle.checked = state.stepsPopoutEnabled;
  if (document.activeElement !== stepsPopoutOpacitySlider) {
    stepsPopoutOpacitySlider.value = String(state.stepsPopoutOpacity);
    stepsPopoutOpacityValue.textContent = `${state.stepsPopoutOpacity}%`;
  }
  if (document.activeElement !== opacitySlider) opacitySlider.value = String(state.opacity);
  opacityValue.textContent = `${state.opacity}% solid`;
  applyCardAlpha(state.opacity);
  connectWhoopBtn.textContent = state.connected && state.authMode === "hosted" ? "Reconnect" : "Connect WHOOP";
  connectWhoopBtn.disabled = state.busy;
  hostedNote.textContent = state.hostedReady
    ? "Uses the connection shipped with this app. The client secret stays with the sign-in helper, not on this PC."
    : "Connect WHOOP needs the Worker URL filled in. Use Advanced below until that address is set.";
  if (state.authMode === "own") advancedAuth.open = true;
  connectBtn.textContent = state.connected && state.authMode === "own" ? "Reconnect" : "Connect account";
  connectBtn.disabled = state.busy;
  disconnectBtn.disabled = !state.connected || state.busy;
  if (!signingIn) settingsMessage.textContent = state.connectionError ?? "";

  applying = false;
  document.body.dataset.ready = "1";
  if (!offeredSetup && !state.connected) {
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

type AppView = "dashboard" | "settings" | "health" | "sleep" | "trends" | "workouts";
const scrollMemory: Record<AppView, number> = { dashboard: 0, settings: 0, health: 0, sleep: 0, trends: 0, workouts: 0 };

function currentView(): AppView {
  if (!settings.hidden) return "settings";
  if (!healthPanel.hidden) return "health";
  if (!sleepView.hidden) return "sleep";
  if (!trendsView.hidden) return "trends";
  if (!workoutsView.hidden) return "workouts";
  return "dashboard";
}

function viewElement(view: AppView): HTMLElement {
  if (view === "settings") return settings;
  if (view === "health") return healthPanel;
  if (view === "sleep") return sleepView;
  if (view === "trends") return trendsView;
  if (view === "workouts") return workoutsView;
  return dashboard;
}

function setView(view: AppView): void {
  const leaving = currentView();
  scrollMemory[leaving] = viewElement(leaving).scrollTop;
  dashboard.hidden = view !== "dashboard";
  settings.hidden = view !== "settings";
  healthPanel.hidden = view !== "health";
  sleepView.hidden = view !== "sleep";
  trendsView.hidden = view !== "trends";
  workoutsView.hidden = view !== "workouts";
  detailNav.hidden = view !== "dashboard";
  settingsBtn.setAttribute("aria-pressed", view === "settings" ? "true" : "false");
  healthBtn.setAttribute("aria-pressed", view === "health" ? "true" : "false");
  viewElement(view).scrollTop = scrollMemory[view];
  if (view === "settings" && latest?.authMode === "own" && !clientId.value) clientId.focus();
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

function renderSleep(detail: SleepDetail): void {
  if (detail.nap) {
    sleepLead.textContent = "Nap";
    sleepHours.textContent = "";
    sleepNote.hidden = false;
    sleepNote.textContent = "Naps are left out of this night view.";
    sleepStages.replaceChildren();
    sleepFacts.replaceChildren();
    return;
  }
  if (detail.pending) {
    sleepLead.textContent = "Scoring";
    sleepHours.textContent = clockLine(detail);
    sleepNote.hidden = false;
    sleepNote.textContent = "This sleep is still scoring.";
    sleepStages.replaceChildren();
    sleepFacts.replaceChildren();
    return;
  }
  if (!detail.available) {
    sleepLead.textContent = "—";
    sleepHours.textContent = "";
    sleepNote.hidden = false;
    sleepNote.textContent = "No scored sleep for the latest recovery.";
    sleepStages.replaceChildren();
    sleepFacts.replaceChildren();
    return;
  }
  sleepNote.hidden = true;
  sleepLead.textContent = detail.performance == null ? "—" : formatPercent(detail.performance);
  const slept = formatSleepDuration(detail.hoursSleptMs);
  const needed = formatSleepDuration(detail.sleepNeededMs);
  sleepHours.textContent = `${slept} slept · ${needed} needed`;
  const bar = document.createElement("div");
  bar.className = "sleep-bar";
  for (const stage of detail.stages) {
    const piece = document.createElement("span");
    piece.className = stage.key;
    piece.style.width = `${Math.max(0, stage.percent ?? 0)}%`;
    bar.append(piece);
  }
  const rows = detail.stages.map((stage) => {
    const row = document.createElement("div");
    row.className = "sleep-row";
    const name = document.createElement("span");
    const dot = document.createElement("span");
    dot.className = `stage-dot ${stage.key}`;
    name.append(dot, document.createTextNode(stage.label));
    const value = document.createElement("strong");
    const pct = stage.percent == null ? "—" : `${Math.round(stage.percent)}%`;
    value.textContent = `${formatSleepDuration(stage.durationMs)} · ${pct}`;
    row.append(name, value);
    return row;
  });
  sleepStages.replaceChildren(bar, ...rows);
  sleepFacts.replaceChildren(...sleepFactRows(detail));
}

const SLEEP_FACT_ICONS: Record<string, string> = {
  efficiency: `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="7"></circle><path d="M12 8.5V12l2.2 1.4"></path></svg>`,
  consistency: `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><rect x="4.5" y="5" width="15" height="14" rx="2"></rect><path d="M8 3.5v3M16 3.5v3M8 12.5l2.2 2.2 5-5"></path></svg>`,
  disturbances: `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 14l3-5 3 7 3-9 3 7 4-5"></path></svg>`,
  cycles: `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M19.2 12a7.2 7.2 0 1 1-2-5"></path><path d="M19.2 4.6V9h-4.4"></path></svg>`,
  inBed: `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 16.5V9.2A2.2 2.2 0 0 1 6.2 7H18"></path><path d="M3.5 16.5h17V19"></path><path d="M7 16.5v-3.2h6.2a3 3 0 0 1 3 3.2"></path></svg>`,
  bedtime: `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M14.5 4.2A6.6 6.6 0 1 0 19.8 13 5.4 5.4 0 0 1 14.5 4.2z"></path></svg>`,
  wake: `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="3.2"></circle><path d="M12 4.2v1.8M12 18v1.8M4.2 12H6M18 12h1.8M6.4 6.4l1.3 1.3M16.3 16.3l1.3 1.3M17.6 6.4l-1.3 1.3M7.7 16.3l-1.3 1.3"></path></svg>`,
  rhr: `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 19s-6-3.6-6-7.6A3.2 3.2 0 0 1 12 8.6a3.2 3.2 0 0 1 6 2.8C18 15.4 12 19 12 19z"></path></svg>`,
  hrv: `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 12h3l2-5 3 10 2-5h8"></path></svg>`,
  respiratory: `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 8c2.2 0 2.2 2.2 4.4 2.2S10.6 8 12.8 8 15 10.2 17.2 10.2 19.4 8 21 8"></path><path d="M4 14c2.2 0 2.2 2.2 4.4 2.2s2.2-2.2 4.4-2.2 2.2 2.2 4.4 2.2 2.2-2.2 3.8-2.2"></path></svg>`,
};

function sleepFactRows(detail: SleepDetail): HTMLElement[] {
  const facts: { key: string; label: string; value: string }[] = [
    { key: "efficiency", label: "Efficiency", value: detail.efficiency == null ? "—" : formatPercent(detail.efficiency) },
    { key: "consistency", label: "Consistency", value: detail.consistency == null ? "—" : formatPercent(detail.consistency) },
    { key: "disturbances", label: "Disturbances", value: detail.disturbances == null ? "—" : String(detail.disturbances) },
    { key: "cycles", label: "Cycles", value: detail.cycles == null ? "—" : String(detail.cycles) },
    { key: "inBed", label: "Time in bed", value: formatSleepDuration(detail.inBedMs) },
    { key: "bedtime", label: "Bedtime", value: formatLocalWhen(detail.bedtime)?.text ?? "—" },
    { key: "wake", label: "Wake", value: formatLocalWhen(detail.wake)?.text ?? "—" },
    { key: "rhr", label: "Resting HR", value: detail.restingHeartRate == null ? "—" : `${Math.round(detail.restingHeartRate)} bpm` },
    { key: "hrv", label: "HRV", value: detail.hrvMs == null ? "—" : `${detail.hrvMs.toFixed(1)} ms` },
    { key: "respiratory", label: "Resp. rate", value: detail.respiratoryRate == null ? "—" : `${detail.respiratoryRate.toFixed(1)} rpm` },
  ];
  return facts.map((fact) => {
    const row = document.createElement("div");
    row.className = "sleep-fact";
    const name = document.createElement("span");
    name.innerHTML = SLEEP_FACT_ICONS[fact.key] ?? "";
    name.append(document.createTextNode(fact.label));
    const strong = document.createElement("strong");
    strong.textContent = fact.value;
    row.append(name, strong);
    return row;
  });
}

function clockLine(detail: SleepDetail): string {
  const bed = formatLocalWhen(detail.bedtime)?.text;
  const wake = formatLocalWhen(detail.wake)?.text;
  if (bed && wake) return `${bed} – ${wake}`;
  return bed ?? wake ?? "";
}

function renderHealth(report: HealthReport): void {
  healthSummary.textContent = report.summary;
  const when = formatLocalWhen(report.asOf);
  healthAsOf.textContent = when ? `as of ${when.text}` : "as of —";
  healthNote.hidden = !report.pending;
  healthList.replaceChildren(...report.readings.map(healthCard));
  healthDays.replaceChildren(...report.days.map(healthDay));
}

function healthDay(day: HealthDay): HTMLElement {
  const row = document.createElement("article");
  row.className = "health-day";
  const when = document.createElement("strong");
  when.textContent = formatLocalWhen(day.at)?.short ?? "—";
  const values = document.createElement("span");
  const resp = day.respiratoryRate == null ? "—" : `${formatRespiratory(day.respiratoryRate)} rpm`;
  const spo2 = day.spo2 == null ? "—" : `${day.spo2.toFixed(1)}%`;
  const temp = day.skinTempC == null ? "—" : `${day.skinTempC.toFixed(1)}°C`;
  values.textContent = `${resp} · ${spo2} · ${temp}`;
  row.append(when, values);
  return row;
}

const RECOVERY_COLORS: Record<string, string> = {
  green: "#2fe09a",
  yellow: "#f0c14d",
  red: "#ff5c6c",
  unknown: "#8b949e",
};

let trendPaint = 0;

function renderTrends(points: TrendPoint[], note: string | null): void {
  trendsView.querySelectorAll(".trend-tip").forEach((node) => node.remove());
  trendsNote.hidden = !note;
  trendsNote.textContent = note ?? "";
  trend7.setAttribute("aria-pressed", trendDays === 7 ? "true" : "false");
  trend30.setAttribute("aria-pressed", trendDays === 30 ? "true" : "false");
  const windowed = withinDays(points, Date.now(), trendDays);
  const charts = [
    trendSpec("Recovery", windowed.map((point) => ({ at: point.at, value: point.recovery })), (value) => `${Math.round(value)}%`, recoveryColor),
    trendSpec("HRV", windowed.map((point) => ({ at: point.at, value: point.hrvMs })), (value) => `${value.toFixed(1)} ms`, () => "#3ad4ff"),
    trendSpec("Resting HR", windowed.map((point) => ({ at: point.at, value: point.restingHeartRate })), (value) => `${Math.round(value)} bpm`, () => "#ff5c6c"),
  ];
  trendCharts.replaceChildren(...charts.map((chart) => trendCard(chart, trendDays === 7)));
}

function recoveryColor(value: number): string {
  return RECOVERY_COLORS[recoveryZone(value)] ?? RECOVERY_COLORS.unknown;
}

function trendSpec(
  label: string,
  samples: TrendSample[],
  text: (value: number) => string,
  colorFor: (value: number) => string,
): { label: string; samples: TrendSample[]; text: (value: number) => string; color: string } {
  const draw = trendDraw(samples);
  const color = draw.latest == null ? "#8b949e" : colorFor(draw.latest);
  return { label, samples, text, color };
}

function trendCard(
  spec: { label: string; samples: TrendSample[]; text: (value: number) => string; color: string },
  showEveryDot: boolean,
): HTMLElement {
  const draw = trendDraw(spec.samples);
  const card = document.createElement("article");
  card.className = "trend-chart";
  card.style.setProperty("--trend", spec.color);
  const head = document.createElement("div");
  head.className = "trend-head";
  const name = document.createElement("span");
  name.className = "label";
  name.textContent = spec.label;
  const now = document.createElement("strong");
  now.className = "trend-now";
  now.textContent = draw.latest == null ? "—" : spec.text(draw.latest);
  const avg = document.createElement("span");
  avg.className = "trend-avg";
  avg.textContent = draw.average == null ? "" : `avg ${spec.text(draw.average)}`;
  head.append(name, now, avg);
  if (!draw.enough) {
    const empty = document.createElement("p");
    empty.className = "trend-empty";
    empty.textContent = draw.latest == null ? "No scored days" : "Not enough data";
    card.append(head, empty);
    return card;
  }
  const plot = document.createElement("div");
  plot.className = "trend-plot";
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", `0 0 ${TREND_VIEW.width} ${TREND_VIEW.height}`);
  svg.setAttribute("preserveAspectRatio", "none");
  svg.setAttribute("role", "img");
  const low = draw.min == null ? "—" : spec.text(draw.min);
  const high = draw.max == null ? "—" : spec.text(draw.max);
  svg.setAttribute("aria-label", `${spec.label}, low ${low}, high ${high}`);
  const paint = trendPaint;
  trendPaint += 1;
  const gradientId = `trend-fill-${paint}`;
  const defs = document.createElementNS("http://www.w3.org/2000/svg", "defs");
  const gradient = document.createElementNS("http://www.w3.org/2000/svg", "linearGradient");
  gradient.id = gradientId;
  gradient.setAttribute("x1", "0");
  gradient.setAttribute("y1", "0");
  gradient.setAttribute("x2", "0");
  gradient.setAttribute("y2", "1");
  const top = document.createElementNS("http://www.w3.org/2000/svg", "stop");
  top.setAttribute("offset", "0");
  top.setAttribute("stop-color", spec.color);
  top.setAttribute("stop-opacity", "0.38");
  const bottom = document.createElementNS("http://www.w3.org/2000/svg", "stop");
  bottom.setAttribute("offset", "1");
  bottom.setAttribute("stop-color", spec.color);
  bottom.setAttribute("stop-opacity", "0");
  gradient.append(top, bottom);
  defs.append(gradient);
  svg.append(defs);
  for (const fill of draw.fills) {
    const shape = document.createElementNS("http://www.w3.org/2000/svg", "path");
    shape.setAttribute("d", fill);
    shape.setAttribute("fill", `url(#${gradientId})`);
    shape.setAttribute("stroke", "none");
    svg.append(shape);
  }
  if (draw.averageY != null) {
    const guide = document.createElementNS("http://www.w3.org/2000/svg", "line");
    guide.setAttribute("x1", String(TREND_INSET));
    guide.setAttribute("x2", String(TREND_VIEW.width - TREND_INSET));
    guide.setAttribute("y1", draw.averageY.toFixed(2));
    guide.setAttribute("y2", draw.averageY.toFixed(2));
    guide.setAttribute("stroke", spec.color);
    guide.setAttribute("stroke-opacity", "0.45");
    guide.setAttribute("stroke-width", "0.35");
    guide.setAttribute("stroke-dasharray", "1.2 1.1");
    svg.append(guide);
  }
  for (const line of draw.lines) {
    const shape = document.createElementNS("http://www.w3.org/2000/svg", "path");
    shape.setAttribute("d", line);
    shape.setAttribute("fill", "none");
    shape.setAttribute("stroke", spec.color);
    shape.setAttribute("stroke-width", "0.7");
    shape.setAttribute("stroke-linecap", "round");
    shape.setAttribute("stroke-linejoin", "round");
    svg.append(shape);
  }
  const tip = document.createElement("div");
  tip.className = "trend-tip";
  tip.hidden = true;
  trendsView.append(tip);
  const dates = document.createElement("div");
  dates.className = "trend-dates";
  const datePad = `${(TREND_INSET / TREND_VIEW.width) * 100}%`;
  dates.style.paddingLeft = datePad;
  dates.style.paddingRight = datePad;
  const start = document.createElement("span");
  const end = document.createElement("span");
  start.textContent = formatMonthDay(draw.start);
  end.textContent = formatMonthDay(draw.end);
  dates.append(start, end);
  for (const dot of draw.dots) {
    const visible = showEveryDot || dot.latest;
    const edge = dot.x <= TREND_INSET + 0.2 || dot.x >= TREND_VIEW.width - TREND_INSET - 0.2;
    const radius = edge ? 5.6 : 3.2;
    const hit = document.createElementNS("http://www.w3.org/2000/svg", "circle");
    const minX = radius + 0.3;
    const maxX = TREND_VIEW.width - radius - 0.3;
    hit.setAttribute("cx", Math.min(maxX, Math.max(minX, dot.x)).toFixed(2));
    hit.setAttribute("cy", dot.y.toFixed(2));
    hit.setAttribute("r", radius.toFixed(1));
    hit.setAttribute("fill", "transparent");
    hit.setAttribute("pointer-events", "all");
    hit.style.cursor = "pointer";
    const show = () => {
      tip.replaceChildren();
      const valueLine = document.createElement("div");
      valueLine.textContent = `${formatMonthDay(dot.at)} · ${spec.text(dot.value)}`;
      const rangeLine = document.createElement("div");
      rangeLine.textContent = `low ${low} · high ${high}`;
      tip.append(valueLine, rangeLine);
      tip.hidden = false;
      const spot = hit.getBoundingClientRect();
      const view = trendsView.getBoundingClientRect();
      const placed = placeTrendTip({
        spotCenter: spot.left + spot.width / 2,
        spotLeft: spot.left,
        spotRight: spot.right,
        spotTop: spot.top,
        spotBottom: spot.bottom,
        tipWidth: tip.offsetWidth,
        tipHeight: tip.offsetHeight,
        viewLeft: view.left,
        viewRight: view.right,
        cardLeft: card.getBoundingClientRect().left,
        cardRight: card.getBoundingClientRect().right,
        headerBottom: head.getBoundingClientRect().bottom,
        datesTop: dates.getBoundingClientRect().top,
      });
      tip.style.left = `${placed.left - view.left}px`;
      tip.style.top = `${placed.top - view.top}px`;
    };
    hit.addEventListener("pointerenter", show);
    hit.addEventListener("pointerdown", show);
    hit.addEventListener("pointerleave", () => {
      tip.hidden = true;
    });
    if (visible) {
      const mark = document.createElementNS("http://www.w3.org/2000/svg", "circle");
      mark.setAttribute("cx", dot.x.toFixed(2));
      mark.setAttribute("cy", dot.y.toFixed(2));
      mark.setAttribute("r", "1.15");
      mark.setAttribute("fill", spec.color);
      mark.setAttribute("pointer-events", "none");
      if (dot.latest) {
        mark.setAttribute("stroke", "#f4f7f8");
        mark.setAttribute("stroke-width", "0.35");
      }
      svg.append(mark);
    }
    svg.append(hit);
  }
  plot.append(svg);
  card.append(head, plot, dates);
  return card;
}

function renderWorkouts(report: WorkoutReport): void {
  const reconnect = report.status === "missing-scope";
  workoutNote.hidden = !report.message && report.status !== "empty";
  workoutNote.textContent = report.message ?? (report.status === "empty" ? "No workouts in the last 30 days." : "");
  workoutReconnect.hidden = !reconnect;
  workoutList.replaceChildren(...report.items.map(workoutCard));
}

function workoutCard(item: WorkoutItem): HTMLElement {
  const card = document.createElement("article");
  card.className = "workout-card";
  const top = document.createElement("div");
  top.className = "workout-top";
  const sport = document.createElement("strong");
  sport.textContent = item.pending ? `${item.sport ?? "—"} · Scoring` : (item.sport ?? "—");
  const when = document.createElement("span");
  when.textContent = formatLocalWhen(item.start)?.text ?? "—";
  top.append(sport, when);
  const metrics = document.createElement("div");
  metrics.className = "workout-metrics";
  const rows: [string, string][] = [
    ["Duration", formatSleepDuration(item.durationMs)],
    ["Strain", item.strain == null ? "—" : formatStrain(item.strain)],
    ["Avg HR", item.averageHeartRate == null ? "—" : `${Math.round(item.averageHeartRate)} bpm`],
    ["Max HR", item.maxHeartRate == null ? "—" : `${Math.round(item.maxHeartRate)} bpm`],
    ["Calories", item.calories == null ? "—" : formatWhole(item.calories)],
  ];
  for (const [label, value] of rows) metrics.append(metricLine(label, value));
  const zones = document.createElement("div");
  zones.className = "zone-list";
  if (item.zones.some((zone) => zone.durationMs != null)) {
    for (const zone of item.zones) zones.append(metricLine(zone.label, formatSleepDuration(zone.durationMs)));
  } else {
    zones.append(metricLine("Zones", "—"));
  }
  card.append(top, metrics, zones);
  return card;
}

function metricLine(label: string, value: string): HTMLElement {
  const row = document.createElement("div");
  row.className = "zone-row";
  const name = document.createElement("span");
  name.textContent = label;
  const strong = document.createElement("strong");
  strong.textContent = value;
  row.append(name, strong);
  return row;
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
  const launch = detailNav.hidden ? 0 : detailNav.getBoundingClientRect().height + 8;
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
  trendsBtn.addEventListener("click", () => setView("trends"));
  healthBtn.addEventListener("click", () => setView("health"));
  workoutsBtn.addEventListener("click", () => setView("workouts"));
  trendsBack.addEventListener("click", () => setView("dashboard"));
  workoutsBack.addEventListener("click", () => setView("dashboard"));
  trend7.addEventListener("click", () => {
    trendDays = 7;
    if (latest) renderTrends(latest.trends, latest.trendsNote);
  });
  trend30.addEventListener("click", () => {
    trendDays = 30;
    if (latest) renderTrends(latest.trends, latest.trendsNote);
  });
  workoutReconnect.addEventListener("click", () => {
    if (!latest || signingIn) return;
    if (latest.authMode === "own") void signInOwn(api);
    else void signInHosted(api);
  });
  bindStrap(api, (reading) => {
    strap = reading;
    if (latest) paintHeart(latest);
  });
  api.onBluetoothDevices((update) => {
    if (update.status === "selected" || (update.quiet && (update.status === "searching" || update.status === "none"))) {
      strapPicker.hidden = true;
      return;
    }
    strapPicker.hidden = false;
    strapList.replaceChildren();
    if (update.devices.length === 0) {
      const empty = document.createElement("p");
      empty.className = "hint";
      empty.textContent =
        update.status === "none"
          ? "No strap found yet. Turn on Heart Rate Broadcast and keep it nearby."
          : "Looking for a strap…";
      strapList.append(empty);
      return;
    }
    for (const device of update.devices) {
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
  const pushOverlayParts = () => {
    if (applying) return;
    void api.setOverlayParts({
      showBpm: overlayBpmToggle.checked,
      showRecovery: overlayRecoveryToggle.checked,
      showSleep: overlaySleepToggle.checked,
    });
  };
  overlayBpmToggle.addEventListener("change", pushOverlayParts);
  overlayRecoveryToggle.addEventListener("change", pushOverlayParts);
  overlaySleepToggle.addEventListener("change", pushOverlayParts);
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
  bpmPopoutToggle.addEventListener("change", () => {
    if (applying) return;
    void api.setPopoutEnabled("bpm", bpmPopoutToggle.checked);
  });
  bpmPopoutOpacitySlider.addEventListener("input", () => {
    const percent = Number(bpmPopoutOpacitySlider.value);
    bpmPopoutOpacityValue.textContent = `${percent}%`;
    void api.setPopoutOpacity("bpm", percent);
  });
  strainPopoutToggle.addEventListener("change", () => {
    if (applying) return;
    void api.setPopoutEnabled("strain", strainPopoutToggle.checked);
  });
  strainPopoutOpacitySlider.addEventListener("input", () => {
    const percent = Number(strainPopoutOpacitySlider.value);
    strainPopoutOpacityValue.textContent = `${percent}%`;
    void api.setPopoutOpacity("strain", percent);
  });
  stepsPopoutToggle.addEventListener("change", () => {
    if (applying) return;
    void api.setPopoutEnabled("steps", stepsPopoutToggle.checked);
  });
  stepsPopoutOpacitySlider.addEventListener("input", () => {
    const percent = Number(stepsPopoutOpacitySlider.value);
    stepsPopoutOpacityValue.textContent = `${percent}%`;
    void api.setPopoutOpacity("steps", percent);
  });
  healthBack.addEventListener("click", () => setView("dashboard"));
  sleepGauge.addEventListener("click", () => setView("sleep"));
  sleepBack.addEventListener("click", () => setView("dashboard"));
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
  connectWhoopBtn.addEventListener("click", () => {
    void signInHosted(api);
  });
  connectBtn.addEventListener("click", () => {
    void signInOwn(api);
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
  settingsBack.addEventListener("click", () => setView("dashboard"));
  document.addEventListener("keydown", (event) => {
    if (event.key !== "Escape") return;
    if (settings.hidden && healthPanel.hidden && sleepView.hidden && trendsView.hidden && workoutsView.hidden) return;
    setView("dashboard");
  });
  document.addEventListener("contextmenu", (event) => {
    if (event.target instanceof HTMLInputElement) return;
    event.preventDefault();
  });
  window.addEventListener("pagehide", () => {
    applying = true;
  });
  api.onState(render);
  api.onOpenSettings(() => setSettingsOpen(true));
  setInterval(() => {
    if (!latest) return;
    updatedLabel.textContent = present(latest, Date.now()).updatedLabel;
  }, 30_000);
}

async function signInHosted(api: NonNullable<Window["whoop"]>): Promise<void> {
  signingIn = true;
  settingsMessage.textContent = "Waiting for WHOOP in your browser…";
  connectWhoopBtn.disabled = true;
  try {
    const next = await api.connect("hosted");
    signingIn = false;
    render(next);
    if (!next.connectionError && next.connected) setSettingsOpen(false);
  } finally {
    signingIn = false;
    connectWhoopBtn.disabled = latest?.busy ?? false;
  }
}

async function signInOwn(api: NonNullable<Window["whoop"]>): Promise<void> {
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
    const next = await api.connect("own");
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
  const batteryText = formatBatteryPercent(strap.battery, strap.gattConnected);
  strapBattery.textContent = batteryText;
  strapBattery.setAttribute("aria-label", batteryText === "—" ? "Strap battery unavailable" : `Strap battery ${batteryText}`);
  healthStrapBattery.textContent = batteryText;
  healthStrapBattery.setAttribute("aria-label", batteryText === "—" ? "Strap battery unavailable" : `Strap battery ${batteryText}`);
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
    window.whoop.setLiveHeartRate({ bpm: live ? liveBpm : null, connected: live, synthetic: demoLive });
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
