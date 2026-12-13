import { present } from "../shared/present";
import type { AppState } from "../shared/types";

const RADIUS = 52;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;

const refreshBtn = byId<HTMLButtonElement>("refreshBtn");
const settingsBtn = byId<HTMLButtonElement>("settingsBtn");
const pinBtn = byId<HTMLButtonElement>("pinBtn");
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
const strainValue = byId<HTMLElement>("strainValue");
const strainFill = byId<HTMLElement>("strainFill");
const sleepPerformance = byId<HTMLElement>("sleepPerformance");
const sleepDuration = byId<HTMLElement>("sleepDuration");
const hrvValue = byId<HTMLElement>("hrvValue");
const hrvUnit = byId<HTMLElement>("hrvUnit");
const rhrValue = byId<HTMLElement>("rhrValue");
const rhrUnit = byId<HTMLElement>("rhrUnit");
const thirdLabel = byId<HTMLElement>("thirdLabel");
const thirdValue = byId<HTMLElement>("thirdValue");
const thirdUnit = byId<HTMLElement>("thirdUnit");
const updatedLabel = byId<HTMLElement>("updatedLabel");
const sourcePill = byId<HTMLElement>("sourcePill");
const brandSub = byId<HTMLElement>("brandSub");
const clientId = byId<HTMLInputElement>("clientId");
const clientSecret = byId<HTMLInputElement>("clientSecret");
const redirectUri = byId<HTMLInputElement>("redirectUri");
const copyRedirect = byId<HTMLButtonElement>("copyRedirect");
const connectBtn = byId<HTMLButtonElement>("connectBtn");
const disconnectBtn = byId<HTMLButtonElement>("disconnectBtn");
const interval = byId<HTMLSelectElement>("interval");
const demoToggle = byId<HTMLInputElement>("demoToggle");
const settingsMessage = byId<HTMLElement>("settingsMessage");

let latest: AppState | null = null;
let signingIn = false;
let applying = false;

function byId<T extends Element>(id: string): T {
  const node = document.getElementById(id);
  if (!node) throw new Error(`Missing #${id}`);
  return node as unknown as T;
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
  ringValue.style.strokeDasharray = `${CIRCUMFERENCE}`;
  ringValue.style.strokeDashoffset = `${CIRCUMFERENCE * (1 - view.ringPercent / 100)}`;

  strainValue.textContent = view.strainText;
  strainFill.style.width = `${view.strainPercent}%`;
  sleepPerformance.textContent = view.sleepPerformanceText;
  sleepDuration.textContent = view.sleepDurationText;
  hrvValue.textContent = view.hrvText;
  rhrValue.textContent = view.rhrText;
  thirdLabel.textContent = view.thirdLabel;
  thirdValue.textContent = view.thirdText;
  thirdUnit.textContent = view.thirdUnit;
  hrvUnit.hidden = view.hrvText === "—";
  rhrUnit.hidden = view.rhrText === "—";
  thirdUnit.hidden = view.thirdText === "—";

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
  if (document.activeElement !== interval) interval.value = String(state.refreshIntervalMinutes);
  if (document.activeElement !== demoToggle) demoToggle.checked = state.demoMode;
  connectBtn.textContent = state.connected ? "Reconnect" : "Connect WHOOP";
  connectBtn.disabled = state.busy;
  disconnectBtn.disabled = !state.connected || state.busy;
  if (!signingIn) settingsMessage.textContent = state.connectionError ?? "";

  applying = false;
  document.body.dataset.ready = "1";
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
  minimizeBtn.addEventListener("click", () => {
    void api.hideWindow();
  });
  closeBtn.addEventListener("click", () => {
    void api.hideWindow();
  });
  copyRedirect.addEventListener("click", () => {
    void api.copyText(redirectUri.value).then(() => {
      copyRedirect.textContent = "Copied";
      setTimeout(() => {
        copyRedirect.textContent = "Copy";
      }, 1200);
    });
  });
  connectBtn.addEventListener("click", () => {
    void signIn(api);
  });
  disconnectBtn.addEventListener("click", () => {
    void api.disconnect();
  });
  interval.addEventListener("change", () => {
    if (applying) return;
    void api.setRefreshInterval(Number(interval.value));
  });
  demoToggle.addEventListener("change", () => {
    if (applying) return;
    void api.setDemoMode(demoToggle.checked);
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
