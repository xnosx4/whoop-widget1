import { parseHeartRateMeasurement } from "../shared/heart-rate";
import { pickSavedStrap, reconnectDelayMs, shouldRescan } from "../shared/strap-scan";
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
  getDevices(): Promise<StrapDevice[]>;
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
let report: (reading: StrapReading) => void = () => {};
let bridge: WhoopBridge | null = null;

export function bindStrap(api: WhoopBridge, onReading: (reading: StrapReading) => void): void {
  report = onReading;
  bridge = api;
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
  const bluetooth = bluetoothApi();
  if (!bluetooth) {
    report(idle("Bluetooth isn't available on this PC."));
    return;
  }
  log(`reconnect ${savedName || "saved strap"}`);
  try {
    const devices = await bluetooth.getDevices();
    const match = pickSavedStrap(
      devices.map((device) => ({ id: device.id, name: device.name || "Unknown strap" })),
      savedId,
      savedName,
    );
    const device = match ? devices.find((item) => item.id === match.id) : undefined;
    if (device) {
      await attach(device);
      attempt = 0;
      return;
    }
    log("no granted device, scanning");
  } catch {
    log("granted device failed, scanning");
  }
  await scanForStrap(true);
}

async function connect(api: WhoopBridge): Promise<void> {
  stopped = false;
  attempt = 0;
  await scanForStrap(false, api);
}

async function scanForStrap(quiet: boolean, api: WhoopBridge | null = bridge): Promise<void> {
  const bluetooth = bluetoothApi();
  if (!bluetooth || !api) {
    report(idle("Bluetooth isn't available on this PC."));
    return;
  }
  stopped = false;
  attempt = 0;
  userCancelled = false;
  if (!quiet) showSearching();
  if (quiet) report(idle("Looking for your strap…"));
  try {
    api.setBluetoothQuiet(quiet);
  } catch {
    log("couldn't mark the scan");
  }
  try {
    const device = await bluetooth.requestDevice({ filters: [{ services: ["heart_rate"] }] });
    await attach(device);
    savedId = device.id;
    savedName = device.name || savedName || "Strap";
    await api.saveHeartRateDevice(device.id, savedName);
    attempt = 0;
  } catch (error) {
    if (stopped || userCancelled) {
      userCancelled = false;
      if (!quiet) report(idle(null));
      return;
    }
    log(`scan failed ${error instanceof DOMException ? error.name : "error"}`);
    if (quiet && (savedId || savedName)) {
      const wait = reconnectDelayMs(attempt);
      attempt += 1;
      report(idle("Strap not seen yet. Trying again."));
      scheduleScan(wait);
      return;
    }
    const name = error instanceof DOMException ? error.name : "";
    report(
      idle(
        name === "NotFoundError"
          ? "No Bluetooth adapter was found, or Heart Rate Broadcast is off."
          : "Couldn't connect to the strap. Turn on Heart Rate Broadcast in the WHOOP app.",
      ),
    );
  }
}

function forget(api: WhoopBridge): void {
  stopped = true;
  if (timer != null) window.clearTimeout(timer);
  timer = null;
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

async function attach(device: StrapDevice): Promise<void> {
  if (!device.gatt) throw new Error("no gatt");
  active = device;
  savedId = device.id || savedId;
  if (device.name) savedName = device.name;
  if (!watched.has(device)) {
    watched.add(device);
    device.addEventListener("gattserverdisconnected", () => {
      if (stopped || active !== device) return;
      log("disconnected");
      report(idle("Strap disconnected. Trying again."));
      schedule(device, 0);
    });
  }
  log(`gatt connect ${device.name || savedName || "strap"}`);
  const server = await device.gatt.connect();
  const service = await server.getPrimaryService("heart_rate");
  const characteristic = await service.getCharacteristic("heart_rate_measurement");
  await characteristic.startNotifications();
  if (!notified.has(characteristic)) {
    notified.add(characteristic);
    characteristic.addEventListener("characteristicvaluechanged", (event) => {
      const view = (event.target as Characteristic | null)?.value;
      if (!view) return;
      const bpm = parseHeartRateMeasurement(new Uint8Array(view.buffer, view.byteOffset, view.byteLength));
      if (bpm != null) report({ bpm, gattConnected: true, beatAt: Date.now(), message: null });
    });
  }
  log("notifications started");
  report({ bpm: null, gattConnected: true, beatAt: null, message: null });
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

function schedule(device: StrapDevice, failures: number): void {
  if (stopped || timer != null) return;
  const wait = reconnectDelayMs(failures);
  log(`retry in ${Math.round(wait / 1000)}s`);
  timer = window.setTimeout(() => {
    timer = null;
    if (stopped) return;
    if (shouldRescan(failures)) {
      void scanForStrap(true);
      return;
    }
    void attach(device).catch(() => {
      log("gatt failed");
      schedule(device, failures + 1);
    });
  }, wait);
}

function scheduleScan(wait: number): void {
  if (stopped || timer != null) return;
  log(`retry in ${Math.round(wait / 1000)}s`);
  timer = window.setTimeout(() => {
    timer = null;
    if (stopped) return;
    void scanForStrap(true);
  }, wait);
}

function log(message: string): void {
  bridge?.logBle(message);
}

function bluetoothApi(): BluetoothApi | null {
  const nav = navigator as Navigator & { bluetooth?: BluetoothApi };
  return nav.bluetooth ?? null;
}
