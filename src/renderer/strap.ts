import { parseHeartRateMeasurement } from "../shared/heart-rate";
import { reconnectDelayMs } from "../shared/strap-scan";
import type { WhoopBridge } from "../shared/bridge";

export const STRAP_TIP =
  "In the WHOOP app, open the strap and turn on Heart Rate Broadcast. Keep the strap nearby, then choose Connect strap.";

export interface StrapReading {
  bpm: number | null;
  /** The GATT link is up. This is not the same as a fresh heart-rate notification. */
  gattConnected: boolean;
  beatAt: number | null;
  message: string | null;
}

interface Gatt {
  connect(): Promise<Gatt>;
  disconnect(): void;
  getPrimaryService(name: string): Promise<{ getCharacteristic(name: string): Promise<Characteristic> }>;
}

interface Characteristic {
  startNotifications(): Promise<Characteristic>;
  addEventListener(type: "characteristicvaluechanged", listener: (event: Event) => void): void;
  value?: DataView;
}

interface StrapDevice {
  id: string;
  name?: string;
  gatt?: Gatt;
  addEventListener(type: "gattserverdisconnected", listener: () => void): void;
}

interface BluetoothApi {
  requestDevice(options: { filters: { services: string[] }[] }): Promise<StrapDevice>;
}

const watched = new WeakSet<object>();
const notified = new WeakSet<object>();
let stopped = false;
let timer: number | null = null;
let active: StrapDevice | null = null;
let savedId: string | null = null;
let savedName: string | null = null;
let attempt = 0;
let userCancelled = false;
let opening = false;
let openToken = 0;
let scanTail: Promise<void> = Promise.resolve();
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

export async function reconnectSaved(id: string | null, name: string | null = null): Promise<void> {
  if (stopped) return;
  savedId = id;
  savedName = name;
  if (!savedId && !savedName) return;
  if (!bluetoothApi()) {
    report(idle("Bluetooth isn't available on this PC."));
    return;
  }
  log(`reconnect ${savedName || "saved strap"}`);
  await scanForStrap(true);
}

async function connect(api: WhoopBridge): Promise<void> {
  stopped = false;
  attempt = 0;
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
    report(idle("Bluetooth isn't available on this PC."));
    return;
  }
  if (stopped || opening) return;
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
      const device = await bluetooth.requestDevice({ filters: [{ services: ["heart_rate"] }] });
      await openStrap(device, false);
    } catch (error) {
      handleScanError(error, false);
    }
    return;
  }
  report(idle("Looking for your strap…"));
  try {
    await api.requestGestureScan();
  } catch {
    log("gesture scan failed");
    scheduleScan(reconnectDelayMs(attempt));
    attempt += 1;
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
      pending = bluetooth.requestDevice({ filters: [{ services: ["heart_rate"] }] });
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
    return;
  }
  opening = true;
  const token = ++openToken;
  clearTimer();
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
    watchDisconnect(device, token);
    log("notifications started");
    attempt = 0;
    report({ bpm: null, gattConnected: true, beatAt: null, message: null });
    const api = bridge;
    const name = device.name || savedName || "Strap";
    savedName = name;
    if (api && device.id) void api.saveHeartRateDevice(device.id, name);
  } catch (error) {
    if (!stillCurrent(token)) return;
    const name = error instanceof DOMException ? error.name : "error";
    log(`gatt failed ${name}`);
    if (active === device) active = null;
    if (quiet && (savedId || savedName)) {
      const wait = reconnectDelayMs(attempt);
      attempt += 1;
      report(idle("Strap not seen yet. Trying again."));
      scheduleScan(wait);
      return;
    }
    report(idle("Couldn't connect to the strap. Turn on Heart Rate Broadcast in the WHOOP app."));
  } finally {
    if (token === openToken) opening = false;
  }
}

function stillCurrent(token: number): boolean {
  return token === openToken && !stopped;
}

function handleScanError(error: unknown, quiet: boolean): void {
  if (stopped || userCancelled) {
    userCancelled = false;
    if (!quiet) report(idle(null));
    return;
  }
  const name = error instanceof DOMException ? error.name : "error";
  log(`scan failed ${name}`);
  if (quiet && (savedId || savedName)) {
    const wait = reconnectDelayMs(attempt);
    attempt += 1;
    report(idle("Strap not seen yet. Trying again."));
    scheduleScan(wait);
    return;
  }
  report(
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
  try {
    active?.gatt?.disconnect();
  } catch {
    /* The strap may already be gone. */
  }
  active = null;
  savedId = null;
  savedName = null;
  log("forgotten");
  report(idle(null));
  void api.saveHeartRateDevice(null, null);
}

function listen(characteristic: Characteristic): void {
  if (notified.has(characteristic)) return;
  notified.add(characteristic);
  characteristic.addEventListener("characteristicvaluechanged", (event) => {
    const view = (event.target as Characteristic | null)?.value;
    if (!view) return;
    const bpm = parseHeartRateMeasurement(new Uint8Array(view.buffer, view.byteOffset, view.byteLength));
    if (bpm != null) report({ bpm, gattConnected: true, beatAt: Date.now(), message: null });
  });
}

function watchDisconnect(device: StrapDevice, token: number): void {
  if (watched.has(device)) return;
  watched.add(device);
  device.addEventListener("gattserverdisconnected", () => {
    if (!stillCurrent(token) || active !== device || opening) return;
    log("disconnected");
    active = null;
    report(idle("Strap disconnected. Trying again."));
    scheduleScan(reconnectDelayMs(attempt));
    attempt += 1;
  });
}

function deviceLabel(device: StrapDevice): string {
  return device.name || savedName || "strap";
}

function idle(message: string | null): StrapReading {
  return { bpm: null, gattConnected: false, beatAt: null, message };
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

function scheduleScan(wait: number): void {
  if (stopped || timer != null || opening) return;
  log(`retry in ${Math.round(wait / 1000)}s`);
  timer = window.setTimeout(() => {
    timer = null;
    if (stopped || opening) return;
    void scanForStrap(true);
  }, wait);
}

function clearTimer(): void {
  if (timer == null) return;
  window.clearTimeout(timer);
  timer = null;
}

function log(message: string): void {
  bridge?.logBle(message);
}

function bluetoothApi(): BluetoothApi | null {
  const nav = navigator as Navigator & { bluetooth?: BluetoothApi };
  return nav.bluetooth ?? null;
}
