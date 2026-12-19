import { BATTERY_POLL_MS, parseBatteryLevel } from "../shared/battery";
import { parseHeartRateMeasurement } from "../shared/heart-rate";
import { reconnectDelayMs, shouldRescan } from "../shared/strap-scan";
import type { WhoopBridge } from "../shared/bridge";

export const STRAP_TIP =
  "In the WHOOP app, open the strap and turn on Heart Rate Broadcast. Keep the strap nearby, then choose Connect strap.";

const STRAP_REQUEST = {
  filters: [{ services: ["heart_rate"] }],
  optionalServices: ["battery_service"],
};

export interface StrapReading {
  bpm: number | null;
  /** The GATT link is up. This is not the same as a fresh heart-rate notification. */
  gattConnected: boolean;
  beatAt: number | null;
  /** Standard Battery Service percent, or null when it was not read. */
  battery: number | null;
  message: string | null;
}

interface Gatt {
  connect(): Promise<Gatt>;
  disconnect(): void;
  getPrimaryService(name: string): Promise<{ getCharacteristic(name: string): Promise<Characteristic> }>;
}

interface Characteristic {
  startNotifications(): Promise<Characteristic>;
  readValue?(): Promise<DataView>;
  addEventListener(type: "characteristicvaluechanged", listener: (event: Event) => void): void;
  properties?: { notify?: boolean; read?: boolean };
  value?: DataView;
}

interface StrapDevice {
  id: string;
  name?: string;
  gatt?: Gatt;
  addEventListener(type: "gattserverdisconnected", listener: () => void): void;
}

interface BluetoothApi {
  requestDevice(options: {
    filters: { services: string[] }[];
    optionalServices?: string[];
  }): Promise<StrapDevice>;
}

interface PendingRetry {
  wait: number;
  device: StrapDevice | null;
}

const watched = new WeakSet<object>();
const notified = new WeakSet<object>();
let stopped = false;
let timer: number | null = null;
let batteryTimer: number | null = null;
let active: StrapDevice | null = null;
let savedId: string | null = null;
let savedName: string | null = null;
let attempt = 0;
let gattFails = 0;
let userCancelled = false;
let opening = false;
let openToken = 0;
let scanTail: Promise<void> = Promise.resolve();
let batteryLevel: number | null = null;
let lastBeat: { bpm: number | null; beatAt: number | null } = { bpm: null, beatAt: null };
let report: (reading: StrapReading) => void = () => {};
let bridge: WhoopBridge | null = null;

export function bindStrap(api: WhoopBridge, onReading: (reading: StrapReading) => void): void {
  report = onReading;
  bridge = api;
  installGestureHook();
  document.getElementById("strapCancel")?.addEventListener("click", () => {
    userCancelled = true;
  });
  for (const button of Array.from(document.querySelectorAll<HTMLButtonElement>(".connect-strap"))) {
    button.title = STRAP_TIP;
    button.addEventListener("click", () => {
      if (button.dataset.connected === "true") {
        forget(api);
        return;
      }
      void connect(api);
    });
  }
}

/** Clears module state so unit tests can start a fresh reconnect session. */
export function resetStrapForTests(): void {
  stopped = false;
  openToken += 1;
  opening = false;
  userCancelled = false;
  attempt = 0;
  gattFails = 0;
  clearTimer();
  stopBattery();
  try {
    active?.gatt?.disconnect();
  } catch {
    /* The strap may already be gone. */
  }
  active = null;
  savedId = null;
  savedName = null;
  lastBeat = { bpm: null, beatAt: null };
  scanTail = Promise.resolve();
  report = () => {};
  bridge = null;
}

export async function reconnectSaved(id: string | null, name: string | null = null): Promise<void> {
  if (stopped) return;
  savedId = id;
  savedName = name;
  if (!savedId && !savedName) return;
  if (!bluetoothApi()) {
    emit(idle("Bluetooth isn't available on this PC."));
    return;
  }
  log(`reconnect ${savedName || "saved strap"}`);
  await scanForStrap(true);
}

async function connect(api: WhoopBridge): Promise<void> {
  stopped = false;
  attempt = 0;
  gattFails = 0;
  userCancelled = true;
  clearTimer();
  try {
    api.cancelBluetooth();
  } catch {
    /* The chooser may already be closed. */
  }
  await scanTail;
  userCancelled = false;
  if (opening || active) return;
  await scanForStrap(false, api);
}

async function scanForStrap(quiet: boolean, api: WhoopBridge | null = bridge): Promise<void> {
  const run = scanTail.then(() => runScan(quiet, api));
  scanTail = run.catch(() => undefined);
  await run;
}

async function runScan(quiet: boolean, api: WhoopBridge | null): Promise<void> {
  const bluetooth = bluetoothApi();
  if (!api || (!quiet && !bluetooth)) {
    emit(idle("Bluetooth isn't available on this PC."));
    return;
  }
  if (stopped) return;
  if (opening) {
    queueRetry(reconnectDelayMs(attempt), null);
    return;
  }
  stopped = false;
  userCancelled = false;
  clearTimer();
  if (!quiet) {
    if (!bluetooth) return;
    showSearching();
    try {
      api.setBluetoothQuiet(false);
    } catch {
      log("couldn't mark the scan");
    }
    try {
      const device = await bluetooth.requestDevice(STRAP_REQUEST);
      await openStrap(device, false);
    } catch (error) {
      handleScanError(error, false);
    }
    return;
  }
  emit(idle("Looking for your strap…"));
  try {
    await api.requestGestureScan();
  } catch {
    log("gesture scan failed");
    queueQuietRetry(null);
  }
}

function installGestureHook(): void {
  const page = window as Window & { __strapRequestDevice?: () => Promise<unknown> };
  page.__strapRequestDevice = () => {
    const bluetooth = bluetoothApi();
    if (!bluetooth) {
      log("requestDevice unavailable");
      return Promise.resolve();
    }
    if (opening) {
      log("connect skipped, already opening");
      return Promise.resolve();
    }
    let pending: Promise<StrapDevice>;
    try {
      pending = bluetooth.requestDevice(STRAP_REQUEST);
    } catch (error) {
      handleScanError(error, true);
      return Promise.resolve();
    }
    return pending.then((device) => openStrap(device, true)).catch((error: unknown) => {
      handleScanError(error, true);
    });
  };
}

/**
 * Connect the BluetoothDevice object from this requestDevice call.
 * Nothing else looks the strap up again, and a second call does not connect while this one is open.
 */
async function openStrap(device: StrapDevice, quiet: boolean): Promise<void> {
  if (opening) {
    log("connect skipped, already opening");
    return;
  }
  const gatt = device.gatt;
  if (!gatt) {
    log("gatt missing");
    if (quiet) queueQuietRetry(device);
    return;
  }
  opening = true;
  const token = ++openToken;
  let pendingRetry: PendingRetry | null = null;
  clearTimer();
  stopBattery();
  active = device;
  if (device.id) savedId = device.id;
  if (device.name) savedName = device.name;
  try {
    const server = await gatt.connect();
    if (!stillCurrent(token)) return;
    log(`gatt connected ${deviceLabel(device)}`);
    const service = await server.getPrimaryService("heart_rate");
    if (!stillCurrent(token)) return;
    log("service ok");
    const characteristic = await service.getCharacteristic("heart_rate_measurement");
    if (!stillCurrent(token)) return;
    await characteristic.startNotifications();
    if (!stillCurrent(token)) return;
    listen(characteristic);
    watchDisconnect(device);
    log("notifications started");
    attempt = 0;
    gattFails = 0;
    lastBeat = { bpm: null, beatAt: null };
    batteryLevel = null;
    emit({ bpm: null, gattConnected: true, beatAt: null, battery: null, message: null });
    const api = bridge;
    const name = device.name || savedName || "Strap";
    savedName = name;
    if (api && device.id) void api.saveHeartRateDevice(device.id, name);
    void startBattery(server, token);
  } catch (error) {
    if (!stillCurrent(token)) return;
    const name = error instanceof DOMException ? error.name : "error";
    log(`gatt failed ${name}`);
    dropLink(device);
    if (quiet && (savedId || savedName)) {
      pendingRetry = { wait: reconnectDelayMs(attempt), device };
      attempt += 1;
      gattFails += 1;
      emit(idle("Strap not seen yet. Trying again."));
    } else {
      emit(idle("Couldn't connect to the strap. Turn on Heart Rate Broadcast in the WHOOP app."));
    }
  } finally {
    if (token === openToken) opening = false;
    if (pendingRetry && token === openToken && !stopped) {
      queueRetry(pendingRetry.wait, pendingRetry.device);
    }
  }
}

function stillCurrent(token: number): boolean {
  return token === openToken && !stopped;
}

function handleScanError(error: unknown, quiet: boolean): void {
  if (stopped || userCancelled) {
    userCancelled = false;
    if (!quiet) emit(idle(null));
    return;
  }
  const name = error instanceof DOMException ? error.name : "error";
  log(`scan failed ${name}`);
  if (quiet && (savedId || savedName)) {
    emit(idle("Strap not seen yet. Trying again."));
    queueQuietRetry(null);
    return;
  }
  emit(
    idle(
      name === "NotFoundError"
        ? "No Bluetooth adapter was found, or Heart Rate Broadcast is off."
        : "Couldn't connect to the strap. Turn on Heart Rate Broadcast in the WHOOP app.",
    ),
  );
}

function forget(api: WhoopBridge): void {
  stopped = true;
  openToken += 1;
  opening = false;
  clearTimer();
  stopBattery();
  try {
    active?.gatt?.disconnect();
  } catch {
    /* The strap may already be gone. */
  }
  active = null;
  savedId = null;
  savedName = null;
  lastBeat = { bpm: null, beatAt: null };
  log("forgotten");
  emit(idle(null));
  void api.saveHeartRateDevice(null, null);
}

function listen(characteristic: Characteristic): void {
  if (notified.has(characteristic)) return;
  notified.add(characteristic);
  characteristic.addEventListener("characteristicvaluechanged", (event) => {
    const view = (event.target as Characteristic | null)?.value;
    if (!view) return;
    const bpm = parseHeartRateMeasurement(new Uint8Array(view.buffer, view.byteOffset, view.byteLength));
    if (bpm == null) return;
    lastBeat = { bpm, beatAt: Date.now() };
    emit({ bpm, gattConnected: true, beatAt: lastBeat.beatAt, battery: batteryLevel, message: null });
  });
}

function watchDisconnect(device: StrapDevice): void {
  if (watched.has(device)) return;
  watched.add(device);
  device.addEventListener("gattserverdisconnected", () => {
    if (stopped || active !== device) return;
    log("disconnected");
    openToken += 1;
    opening = false;
    dropLink(device);
    emit(idle("Strap disconnected. Trying again."));
    queueQuietRetry(device);
  });
}

async function startBattery(server: Gatt, token: number): Promise<void> {
  try {
    const service = await server.getPrimaryService("battery_service");
    if (!stillCurrent(token) || !active) return;
    const characteristic = await service.getCharacteristic("battery_level");
    if (!stillCurrent(token) || !active) return;
    await readBattery(characteristic, token);
    if (!stillCurrent(token) || !active) return;
    if (characteristic.properties?.notify) {
      try {
        await characteristic.startNotifications();
        if (!stillCurrent(token) || !active) return;
        listenBattery(characteristic);
        log("battery notifications started");
        return;
      } catch {
        log("battery notify unavailable");
      }
    }
    startBatteryPoll(characteristic, token);
  } catch (error) {
    if (!stillCurrent(token)) return;
    const name = error instanceof DOMException ? error.name : "error";
    log(`battery unavailable ${name}`);
    batteryLevel = null;
    emitLive();
  }
}

async function readBattery(characteristic: Characteristic, token: number): Promise<void> {
  if (!characteristic.readValue) {
    batteryLevel = parseBatteryView(characteristic.value);
    emitLive();
    return;
  }
  try {
    const view = await characteristic.readValue();
    if (!stillCurrent(token) || !active) return;
    batteryLevel = parseBatteryView(view);
    emitLive();
  } catch (error) {
    if (!stillCurrent(token)) return;
    const name = error instanceof DOMException ? error.name : "error";
    log(`battery read failed ${name}`);
    batteryLevel = null;
    emitLive();
  }
}

function listenBattery(characteristic: Characteristic): void {
  if (notified.has(characteristic)) return;
  notified.add(characteristic);
  characteristic.addEventListener("characteristicvaluechanged", (event) => {
    if (stopped || !active) return;
    const view = (event.target as Characteristic | null)?.value;
    batteryLevel = parseBatteryView(view);
    emitLive();
  });
}

function startBatteryPoll(characteristic: Characteristic, token: number): void {
  stopBatteryPoll();
  log("battery poll started");
  batteryTimer = window.setInterval(() => {
    if (!stillCurrent(token) || !active) {
      stopBatteryPoll();
      return;
    }
    void readBattery(characteristic, token);
  }, BATTERY_POLL_MS);
}

function parseBatteryView(view: DataView | undefined): number | null {
  if (!view) return null;
  return parseBatteryLevel(new Uint8Array(view.buffer, view.byteOffset, view.byteLength));
}

function emitLive(): void {
  if (!active) return;
  emit({
    bpm: lastBeat.bpm,
    gattConnected: true,
    beatAt: lastBeat.beatAt,
    battery: batteryLevel,
    message: null,
  });
}

function emit(reading: StrapReading): void {
  report(reading);
}

function dropLink(device: StrapDevice): void {
  stopBattery();
  try {
    device.gatt?.disconnect();
  } catch {
    /* The strap may already be gone. */
  }
  if (active === device) active = null;
  lastBeat = { bpm: null, beatAt: null };
}

function queueQuietRetry(device: StrapDevice | null): void {
  if (stopped || !(savedId || savedName)) return;
  const wait = reconnectDelayMs(attempt);
  attempt += 1;
  queueRetry(wait, device);
}

function queueRetry(wait: number, device: StrapDevice | null): void {
  if (stopped || timer != null) return;
  log(`retry in ${Math.round(wait / 1000)}s`);
  timer = window.setTimeout(() => {
    timer = null;
    void runRetry(device);
  }, wait);
}

async function runRetry(device: StrapDevice | null): Promise<void> {
  if (stopped) return;
  if (opening) {
    queueRetry(reconnectDelayMs(attempt), device);
    return;
  }
  if (device?.gatt && !shouldRescan(gattFails)) {
    log("retry same strap");
    await openStrap(device, true);
    return;
  }
  if (device) log("retry scan");
  await scanForStrap(true);
}

function deviceLabel(device: StrapDevice): string {
  return device.name || savedName || "strap";
}

function idle(message: string | null): StrapReading {
  batteryLevel = null;
  return { bpm: null, gattConnected: false, beatAt: null, battery: null, message };
}

function showSearching(): void {
  const picker = document.getElementById("strapPicker");
  const list = document.getElementById("strapList");
  if (picker) picker.hidden = false;
  if (!list) return;
  list.replaceChildren();
  const empty = document.createElement("p");
  empty.className = "hint";
  empty.textContent = "Looking for a strap…";
  list.append(empty);
}

function clearTimer(): void {
  if (timer == null) return;
  window.clearTimeout(timer);
  timer = null;
}

function stopBattery(): void {
  batteryLevel = null;
  stopBatteryPoll();
}

function stopBatteryPoll(): void {
  if (batteryTimer == null) return;
  window.clearInterval(batteryTimer);
  batteryTimer = null;
}

function log(message: string): void {
  bridge?.logBle(message);
}

function bluetoothApi(): BluetoothApi | null {
  const nav = navigator as Navigator & { bluetooth?: BluetoothApi };
  return nav.bluetooth ?? null;
}
