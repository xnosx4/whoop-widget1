import type { PopoutId } from "../shared/bridge";
import { MAX_OPACITY, MIN_OPACITY, REDIRECT_URI, WHOOP_SCOPES, WINDOW_MIN_HEIGHT, WINDOW_MIN_WIDTH, isAllowedInterval } from "../shared/constants";
import { readHostedConfig, type AuthMode, type HostedEndpoint } from "../shared/hosted";
import { demoDashboard, emptyMetrics, toDashboard } from "../shared/dashboard";
import { demoHealth, emptyHealth } from "../shared/health";
import { demoSleepDetail, emptySleepDetail } from "../shared/sleep-detail";
import { demoTrendPoints, historyIsFresh } from "../shared/trends";
import { demoWorkouts, emptyWorkouts } from "../shared/workouts";
import { AuthError, CallbackError, OfflineError, WhoopRequestError } from "../shared/errors";
import { buildAuthorizeUrl, createOAuthState } from "../shared/oauth";
import { isRecord } from "../shared/parse";
import { normalizeShortcut, type PersistedSettings } from "../shared/settings";
import type { AppState, CachedMetrics, DashboardModel, HealthReport, SleepDetail, TrendPoint, WorkoutReport } from "../shared/types";
import { appLog } from "./app-log";
import type { ListenForCallback, MetricsClient, SecretStore } from "./contracts";
import type { AuthSession } from "./contracts";
import type { SettingsStore } from "./settings-store";

export interface ControllerDeps {
  store: SettingsStore;
  secrets: SecretStore;
  session: AuthSession;
  client: MetricsClient;
  openBrowser: (url: string) => Promise<void>;
  listenForCallback: ListenForCallback;
  redirectUri?: string;
  createState?: () => string;
  now?: () => number;
  /** Undefined reads CLIENT_ID and WORKER_URL. Null means this copy is not filled in. */
  hosted?: HostedEndpoint | null;
}

function safeConnectMessage(error: unknown, mode: AuthMode): string {
  if (error instanceof CallbackError || error instanceof AuthError || error instanceof OfflineError) {
    return error.message;
  }
  return mode === "hosted"
    ? "Couldn't finish connecting to WHOOP. Try Connect WHOOP again."
    : "Couldn't finish connecting to WHOOP. Check the client ID, secret, and redirect URI.";
}

function dashboardErrorMessage(error: unknown, hasCache: boolean): string {
  if (error instanceof OfflineError) {
    return hasCache ? "You're offline. Showing the last update." : error.message;
  }
  const cached = hasCache ? " Showing the last update." : "";
  if (error instanceof AuthError || error instanceof WhoopRequestError) return `${error.message}${cached}`;
  return hasCache ? "Couldn't update from WHOOP. Showing the last update." : "Couldn't update from WHOOP.";
}

export class WidgetController {
  onChange: ((state: AppState) => void) | null = null;

  private readonly now: () => number;
  private readonly createState: () => string;
  private settings: PersistedSettings;
  private dashboard: DashboardModel;
  private health: HealthReport = emptyHealth();
  private sleep: SleepDetail = emptySleepDetail();
  private trends: TrendPoint[] = [];
  private trendsNote: string | null = null;
  private workouts: WorkoutReport = emptyWorkouts();
  private connected = false;
  private hasSecret = false;
  private busy = false;
  private connectionError: string | null = null;
  private queue: Promise<void> = Promise.resolve();

  constructor(private readonly deps: ControllerDeps) {
    this.now = deps.now ?? (() => Date.now());
    this.createState = deps.createState ?? createOAuthState;
    this.settings = deps.store.load();
    this.dashboard = demoDashboard(new Date(this.now()).toISOString());
  }

  async init(): Promise<AppState> {
    this.hasSecret = (await this.deps.secrets.getClientSecret()) != null;
    this.connected = await this.deps.session.hasTokens();
    if (this.settings.demoMode || !this.connected) {
      const nowIso = new Date(this.now()).toISOString();
      this.dashboard = demoDashboard(nowIso);
      this.applyDemoDetails(nowIso, this.settings.demoMode);
    } else if (this.settings.cache) {
      this.dashboard = toDashboard(this.settings.cache.metrics, {
        source: "cache",
        status: "ready",
        errorMessage: null,
        updatedAt: this.settings.cache.updatedAt,
      });
      this.applyStoredHistory();
    } else {
      this.dashboard = toDashboard(emptyMetrics(), {
        source: "live",
        status: "loading",
        errorMessage: null,
        updatedAt: null,
      });
    }
    return this.snapshot();
  }

  getState(): AppState {
    return this.snapshot();
  }

  getSettings(): PersistedSettings {
    return { ...this.settings, cache: this.settings.cache };
  }

  /** The lock screen provider may have saved a newer day while this window was closed or busy. */
  adoptExternalCache(cache: CachedMetrics | null): void {
    if (!cache || Number.isNaN(Date.parse(cache.updatedAt))) return;
    const incoming = Date.parse(cache.updatedAt);
    const stored = this.settings.cache ? Date.parse(this.settings.cache.updatedAt) : Number.NEGATIVE_INFINITY;
    if (incoming > stored) {
      this.settings = this.deps.store.save({ ...this.settings, cache });
    }
    if (this.settings.demoMode) return;
    const shown = this.dashboard.updatedAt ? Date.parse(this.dashboard.updatedAt) : Number.NEGATIVE_INFINITY;
    if (!(incoming > shown)) return;
    this.dashboard = toDashboard(cache.metrics, {
      source: "cache",
      status: "ready",
      errorMessage: null,
      updatedAt: cache.updatedAt,
    });
    this.emit();
  }

  setWindowPosition(
    x: number,
    y: number,
    size?: { width?: number; height?: number; maximized?: boolean },
  ): void {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    const next: PersistedSettings = {
      ...this.settings,
      windowX: Math.round(x),
      windowY: Math.round(y),
    };
    if (size?.width != null && Number.isFinite(size.width)) {
      next.windowWidth = Math.min(8000, Math.max(WINDOW_MIN_WIDTH, Math.round(size.width)));
    }
    if (size?.height != null && Number.isFinite(size.height)) {
      next.windowHeight = Math.min(8000, Math.max(WINDOW_MIN_HEIGHT, Math.round(size.height)));
    }
    if (typeof size?.maximized === "boolean") next.windowMaximized = size.maximized;
    this.settings = this.deps.store.save(next);
  }

  refresh(forceHistory = false): Promise<AppState> {
    return this.enqueue(() => this.refreshUnlocked({ forceHistory }));
  }

  setHeartRateDevice(id: string | null, name: string | null): AppState {
    const cleanId = typeof id === "string" && id.trim().length > 0 && id.length <= 300 ? id.trim() : null;
    const cleanName = typeof name === "string" && name.trim() ? name.trim().replace(/[\u0000-\u001F\u007F]/g, "").slice(0, 80) : null;
    this.settings = this.deps.store.save({
      ...this.settings,
      heartRateDeviceId: cleanId,
      heartRateDeviceName: cleanId ? cleanName : null,
    });
    return this.emit();
  }

  setOverlayEnabled(value: boolean): AppState {
    this.settings = this.deps.store.save({ ...this.settings, overlayEnabled: value === true });
    return this.emit();
  }

  setOverlayOpacity(value: number): AppState {
    const opacity = Number.isFinite(value) ? Math.min(MAX_OPACITY, Math.max(MIN_OPACITY, Math.round(value))) : this.settings.overlayOpacity;
    this.settings = this.deps.store.save({ ...this.settings, overlayOpacity: opacity });
    return this.emit();
  }

  private overlayLockHint = false;

  setOverlayClickThrough(value: boolean): AppState {
    const locking = value === true;
    const firstLock = locking && !this.settings.overlayClickThrough && !this.settings.sawOverlayLockHint;
    this.overlayLockHint = firstLock;
    this.settings = this.deps.store.save({
      ...this.settings,
      overlayClickThrough: locking,
      sawOverlayLockHint: this.settings.sawOverlayLockHint || firstLock,
    });
    return this.emit();
  }

  consumeOverlayLockHint(): boolean {
    const show = this.overlayLockHint;
    this.overlayLockHint = false;
    return show;
  }

  /** Persists where the fixed-size mini widget sits. Width and height are not saved. */
  setOverlayPosition(x: number, y: number): void {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    this.settings = this.deps.store.save({
      ...this.settings,
      overlayX: Math.round(x),
      overlayY: Math.round(y),
    });
  }

  setOverlayShortcut(value: string): AppState {
    this.settings = this.deps.store.save({ ...this.settings, overlayShortcut: normalizeShortcut(value) });
    return this.emit();
  }

  setPopoutEnabled(id: PopoutId, value: boolean): AppState {
    const enabled = value === true;
    const next = { ...this.settings };
    if (id === "bpm") next.bpmPopoutEnabled = enabled;
    else if (id === "strain") next.strainPopoutEnabled = enabled;
    else next.stepsPopoutEnabled = enabled;
    this.settings = this.deps.store.save(next);
    return this.emit();
  }

  setPopoutOpacity(id: PopoutId, value: number): AppState {
    const current = id === "bpm" ? this.settings.bpmPopoutOpacity : id === "strain" ? this.settings.strainPopoutOpacity : this.settings.stepsPopoutOpacity;
    const opacity = Number.isFinite(value) ? Math.min(MAX_OPACITY, Math.max(MIN_OPACITY, Math.round(value))) : current;
    const next = { ...this.settings };
    if (id === "bpm") next.bpmPopoutOpacity = opacity;
    else if (id === "strain") next.strainPopoutOpacity = opacity;
    else next.stepsPopoutOpacity = opacity;
    this.settings = this.deps.store.save(next);
    return this.emit();
  }

  private popoutHints: Record<PopoutId, boolean> = { bpm: false, strain: false, steps: false };

  setPopoutPinned(id: PopoutId, value: boolean): AppState {
    const pinning = value === true;
    const seen = id === "bpm" ? this.settings.sawBpmPopoutHint : id === "strain" ? this.settings.sawStrainPopoutHint : this.settings.sawStepsPopoutHint;
    const was = id === "bpm" ? this.settings.bpmPopoutPinned : id === "strain" ? this.settings.strainPopoutPinned : this.settings.stepsPopoutPinned;
    this.popoutHints[id] = pinning && !was && !seen;
    const next = { ...this.settings };
    const remember = seen || this.popoutHints[id];
    if (id === "bpm") {
      next.bpmPopoutPinned = pinning;
      next.sawBpmPopoutHint = remember;
    } else if (id === "strain") {
      next.strainPopoutPinned = pinning;
      next.sawStrainPopoutHint = remember;
    } else {
      next.stepsPopoutPinned = pinning;
      next.sawStepsPopoutHint = remember;
    }
    this.settings = this.deps.store.save(next);
    return this.emit();
  }

  consumePopoutHint(id: PopoutId): boolean {
    const show = this.popoutHints[id];
    this.popoutHints[id] = false;
    return show;
  }

  setPopoutPosition(id: PopoutId, x: number, y: number): void {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    const next = { ...this.settings };
    const px = Math.round(x);
    const py = Math.round(y);
    if (id === "bpm") {
      next.bpmPopoutX = px;
      next.bpmPopoutY = py;
    } else if (id === "strain") {
      next.strainPopoutX = px;
      next.strainPopoutY = py;
    } else {
      next.stepsPopoutX = px;
      next.stepsPopoutY = py;
    }
    this.settings = this.deps.store.save(next);
  }

  setOverlayParts(parts: { showBpm?: boolean; showRecovery?: boolean; showSleep?: boolean }): AppState {
    this.settings = this.deps.store.save({
      ...this.settings,
      overlayShowBpm: typeof parts.showBpm === "boolean" ? parts.showBpm : this.settings.overlayShowBpm,
      overlayShowRecovery: typeof parts.showRecovery === "boolean" ? parts.showRecovery : this.settings.overlayShowRecovery,
      overlayShowSleep: typeof parts.showSleep === "boolean" ? parts.showSleep : this.settings.overlayShowSleep,
    });
    return this.emit();
  }

  setOpacity(value: number): Promise<AppState> {
    return this.enqueue(async () => {
      const opacity = Number.isFinite(value)
        ? Math.min(MAX_OPACITY, Math.max(MIN_OPACITY, Math.round(value)))
        : this.settings.opacity;
      this.settings = this.deps.store.save({ ...this.settings, opacity });
    });
  }

  setAlwaysOnTop(value: boolean): Promise<AppState> {
    return this.enqueue(async () => {
      this.settings = this.deps.store.save({ ...this.settings, alwaysOnTop: value === true });
    });
  }

  setPresence(patch: unknown): Promise<AppState> {
    return this.enqueue(async () => {
      if (!isRecord(patch)) return;
      const next: PersistedSettings = { ...this.settings };
      if (typeof patch.aboveFullscreen === "boolean") next.aboveFullscreen = patch.aboveFullscreen;
      if (typeof patch.showOnScreensaver === "boolean") next.showOnScreensaver = patch.showOnScreensaver;
      if (typeof patch.showOnLockScreen === "boolean") next.showOnLockScreen = patch.showOnLockScreen;
      if (typeof patch.everyDesktop === "boolean") next.everyDesktop = patch.everyDesktop;
      this.connectionError = null;
      this.settings = this.deps.store.save(next);
    });
  }

  setDemoMode(enabled: boolean): Promise<AppState> {
    return this.enqueue(async () => {
      this.settings = this.deps.store.save({ ...this.settings, demoMode: enabled === true });
      this.connectionError = null;
      await this.refreshUnlocked();
    });
  }

  setRefreshInterval(minutes: number): Promise<AppState> {
    return this.enqueue(async () => {
      if (!isAllowedInterval(minutes)) {
        this.connectionError = "Choose a refresh interval of 5, 15, 30, or 60 minutes.";
        return;
      }
      this.connectionError = null;
      this.settings = this.deps.store.save({ ...this.settings, refreshIntervalMinutes: minutes });
    });
  }

  saveCredentials(clientId: string, clientSecret: string): Promise<AppState> {
    return this.enqueue(() => this.saveCredentialsUnlocked(clientId, clientSecret));
  }

  connect(mode: AuthMode = "own"): Promise<AppState> {
    return this.enqueue(() => (mode === "hosted" ? this.connectHostedUnlocked() : this.connectOwnUnlocked()));
  }

  disconnect(): Promise<AppState> {
    return this.enqueue(() => this.disconnectUnlocked());
  }

  private enqueue(task: () => Promise<void>): Promise<AppState> {
    const run = this.queue.then(async () => {
      try {
        await task();
      } catch (error) {
        this.busy = false;
        this.connectionError = safeConnectMessage(error, this.settings.authMode);
      }
    });
    this.queue = run.then(
      () => undefined,
      () => undefined,
    );
    return run.then(() => this.emit());
  }

  private async saveCredentialsUnlocked(clientId: string, clientSecret: string): Promise<void> {
    const id = clientId.trim().replace(/[\u0000-\u001F\u007F]/g, "").slice(0, 200);
    if (id.length < 4) {
      this.connectionError = "Enter a Client ID.";
      return;
    }
    const secret = clientSecret.trim();
    if (secret) {
      await this.deps.secrets.setClientSecret(secret);
      this.hasSecret = true;
      this.settings = this.deps.store.save({ ...this.settings, clientId: id });
      this.connectionError = null;
      return;
    }
    if (id === this.settings.clientId && this.hasSecret) {
      this.connectionError = null;
      return;
    }
    this.connectionError = "Enter the Client Secret for this app.";
  }

  private async connectOwnUnlocked(): Promise<void> {
    this.connectionError = null;
    const clientSecret = await this.deps.secrets.getClientSecret();
    if (!this.settings.clientId || !clientSecret) {
      this.connectionError = "Enter your WHOOP Client ID and Client Secret, then try again.";
      return;
    }
    await this.runOAuth(this.settings.clientId, "own");
  }

  private async connectHostedUnlocked(): Promise<void> {
    this.connectionError = null;
    const hosted = this.hostedEndpoint();
    if (!hosted) {
      this.connectionError = "Connect WHOOP is not set up yet because the Worker URL is still a placeholder. Use Advanced to connect your own WHOOP developer app.";
      return;
    }
    await this.runOAuth(hosted.clientId, "hosted");
  }

  private hostedEndpoint(): HostedEndpoint | null {
    if (this.deps.hosted !== undefined) return this.deps.hosted;
    return readHostedConfig();
  }

  private async runOAuth(clientId: string, mode: AuthMode): Promise<void> {
    const previous = this.settings.authMode;
    this.settings = this.deps.store.save({ ...this.settings, authMode: mode });
    this.busy = true;
    this.emit();
    let exchanged = false;
    try {
      const state = this.createState();
      const url = buildAuthorizeUrl({
        clientId,
        redirectUri: this.deps.redirectUri ?? REDIRECT_URI,
        state,
        scopes: WHOOP_SCOPES,
      });
      const wait = await this.deps.listenForCallback(state);
      void wait.result.catch(() => undefined);
      try {
        try {
          await this.deps.openBrowser(url);
        } catch {
          throw new CallbackError("Couldn't open your browser for WHOOP sign-in.");
        }
        const { code } = await wait.result;
        await this.deps.session.exchangeAuthorizationCode(code);
        exchanged = true;
      } catch (error) {
        wait.cancel();
        throw error;
      }
      this.connected = true;
      this.settings = this.deps.store.save({ ...this.settings, demoMode: false });
      await this.refreshUnlocked({ keepBusy: true, forceHistory: true });
      this.connectionError = null;
    } catch (error) {
      if (!exchanged) this.settings = this.deps.store.save({ ...this.settings, authMode: previous });
      this.connectionError = safeConnectMessage(error, mode);
      this.connected = await this.deps.session.hasTokens();
    } finally {
      this.busy = false;
    }
  }

  private async disconnectUnlocked(): Promise<void> {
    await this.deps.session.disconnect();
    this.connected = false;
    this.settings = this.deps.store.save({ ...this.settings, demoMode: true, cache: null, history: null });
    this.connectionError = null;
    const nowIso = new Date(this.now()).toISOString();
    this.dashboard = demoDashboard(nowIso);
    this.applyDemoDetails(nowIso, true);
  }

  private async refreshUnlocked(options?: { keepBusy?: boolean; forceHistory?: boolean }): Promise<void> {
    if (!options?.keepBusy) {
      this.busy = true;
      this.emit();
    }
    try {
      if (this.settings.demoMode) {
        const nowIso = new Date(this.now()).toISOString();
        this.dashboard = demoDashboard(nowIso);
        this.applyDemoDetails(nowIso, true);
        return;
      }
      if (!this.connected) {
        this.dashboard = toDashboard(emptyMetrics(), {
          source: "live",
          status: "error",
          errorMessage: "Connect your account in Settings, or turn Demo Mode on.",
          updatedAt: null,
        });
        this.health = emptyHealth();
        this.sleep = emptySleepDetail();
        this.trends = [];
        this.trendsNote = null;
        this.workouts = { ...emptyWorkouts(), message: "Connect your account in Settings, or turn Demo Mode on." };
        return;
      }
      const metrics = await this.deps.client.loadMetrics();
      this.sleep = this.deps.client.sleepDetail?.() ?? emptySleepDetail();
      const updatedAt = new Date(this.now()).toISOString();
      this.dashboard = toDashboard(metrics, {
        source: "live",
        status: "ready",
        errorMessage: null,
        updatedAt,
      });
      this.settings = this.deps.store.save({
        ...this.settings,
        cache: { updatedAt, metrics },
      });
      appLog(
        `refresh sleep ${metrics.sleepId ?? "none"} ended ${metrics.sleepEnd ?? "none"} recovery ${metrics.recovery ?? "none"}`,
      );
      if (this.deps.client.loadHealth) {
        try {
          this.health = await this.deps.client.loadHealth(updatedAt);
        } catch (error) {
          const message = error instanceof Error ? error.message : "unknown";
          appLog(`health refresh failed ${message}`);
        }
      }
      await this.refreshHistory(updatedAt, options?.forceHistory === true);
    } catch (error) {
      this.connected = await this.deps.session.hasTokens();
      const offline = error instanceof OfflineError;
      const message = dashboardErrorMessage(error, this.settings.cache != null);
      appLog(`refresh failed ${message}`);
      if (this.settings.cache) {
        this.dashboard = toDashboard(this.settings.cache.metrics, {
          source: "cache",
          status: offline ? "offline" : "error",
          errorMessage: message,
          updatedAt: this.settings.cache.updatedAt,
        });
      } else {
        this.dashboard = toDashboard(emptyMetrics(), {
          source: "live",
          status: offline ? "offline" : "error",
          errorMessage: message,
          updatedAt: null,
        });
      }
    } finally {
      if (!options?.keepBusy) this.busy = false;
    }
  }

  private applyDemoDetails(nowIso: string, demo: boolean): void {
    this.health = demo ? demoHealth(nowIso) : emptyHealth();
    this.sleep = demo ? demoSleepDetail() : emptySleepDetail();
    this.trends = demo ? demoTrendPoints(nowIso) : [];
    this.trendsNote = null;
    this.workouts = demo ? demoWorkouts(nowIso) : emptyWorkouts();
  }

  private applyStoredHistory(): void {
    const history = this.settings.history;
    this.trends = history?.trends ?? [];
    this.trendsNote = null;
    this.workouts = history?.workouts ?? emptyWorkouts();
  }

  private async refreshHistory(updatedAt: string, force: boolean): Promise<void> {
    const history = this.settings.history;
    if (!force && history && historyIsFresh(history.updatedAt, this.now())) {
      this.applyStoredHistory();
      return;
    }
    const loadTrends = this.deps.client.loadTrends;
    const loadWorkouts = this.deps.client.loadWorkouts;
    if (!loadTrends && !loadWorkouts) return;
    try {
      const [trends, workouts] = await Promise.all([
        loadTrends ? loadTrends.call(this.deps.client, updatedAt) : Promise.resolve(this.trends),
        loadWorkouts ? loadWorkouts.call(this.deps.client, updatedAt) : Promise.resolve(this.workouts),
      ]);
      this.trends = trends;
      this.workouts = workouts;
      this.trendsNote = null;
      this.settings = this.deps.store.save({
        ...this.settings,
        history: { updatedAt, trends, workouts },
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : "unknown";
      appLog(`history refresh failed ${message}`);
      if (history) this.applyStoredHistory();
      this.trendsNote = message.includes("rate limit")
        ? history
          ? "WHOOP rate limit reached. Showing saved history."
          : "WHOOP rate limit reached. Try again in a few minutes."
        : history
          ? "Couldn't refresh history. Showing the saved days."
          : "Couldn't load history from WHOOP.";
    }
  }

  private snapshot(): AppState {
    return {
      dashboard: this.dashboard,
      health: this.health,
      sleep: this.sleep,
      trends: this.trends,
      trendsNote: this.trendsNote,
      workouts: this.workouts,
      alwaysOnTop: this.settings.alwaysOnTop,
      aboveFullscreen: this.settings.aboveFullscreen,
      showOnScreensaver: this.settings.showOnScreensaver,
      showOnLockScreen: this.settings.showOnLockScreen,
      everyDesktop: this.settings.everyDesktop,
      demoMode: this.settings.demoMode,
      refreshIntervalMinutes: this.settings.refreshIntervalMinutes,
      connected: this.connected,
      secretSaved: this.hasSecret,
      authMode: this.settings.authMode,
      hostedReady: this.hostedEndpoint() != null,
      clientId: this.settings.clientId,
      opacity: this.settings.opacity,
      heartRateDeviceId: this.settings.heartRateDeviceId,
      heartRateDeviceName: this.settings.heartRateDeviceName,
      overlayEnabled: this.settings.overlayEnabled,
      overlayOpacity: this.settings.overlayOpacity,
      overlayClickThrough: this.settings.overlayClickThrough,
      overlayShortcut: this.settings.overlayShortcut,
      overlayShowBpm: this.settings.overlayShowBpm,
      overlayShowRecovery: this.settings.overlayShowRecovery,
      overlayShowSleep: this.settings.overlayShowSleep,
      bpmPopoutEnabled: this.settings.bpmPopoutEnabled,
      bpmPopoutOpacity: this.settings.bpmPopoutOpacity,
      bpmPopoutPinned: this.settings.bpmPopoutPinned,
      strainPopoutEnabled: this.settings.strainPopoutEnabled,
      strainPopoutOpacity: this.settings.strainPopoutOpacity,
      strainPopoutPinned: this.settings.strainPopoutPinned,
      stepsPopoutEnabled: this.settings.stepsPopoutEnabled,
      stepsPopoutOpacity: this.settings.stepsPopoutOpacity,
      stepsPopoutPinned: this.settings.stepsPopoutPinned,
      redirectUri: this.deps.redirectUri ?? REDIRECT_URI,
      connectionError: this.connectionError,
      busy: this.busy,
    };
  }

  private emit(): AppState {
    const state = this.snapshot();
    this.onChange?.(state);
    return state;
  }
}
