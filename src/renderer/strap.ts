import { parseHeartRateMeasurement } from "../shared/heart-rate";
import type { WhoopBridge } from "../shared/bridge";

export const STRAP_TIP =
  "In the WHOOP app, open the strap and turn on Heart Rate Broadcast. Keep the strap nearby, then choose Connect strap.";

export interface StrapReading {
  bpm: number | null;
  connected: boolean;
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
let stopped = false;
let timer: number | null = null;
let active: StrapDevice | null = null;
let report: (reading: StrapReading) => void = () => {};

export function bindStrap(api: WhoopBridge, onReading: (reading: StrapReading) => void): void {
  report = onReading;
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

export async function reconnectSaved(id: string | null): Promise<void> {
  if (!id || stopped) return;
  const bluetooth = bluetoothApi();
  if (!bluetooth) {
    report({ bpm: null, connected: false, message: "Bluetooth isn't available on this PC." });
    return;
  }
  try {
    const devices = await bluetooth.getDevices();
    const device = devices.find((item) => item.id === id);
    if (!device) return;
    await attach(device);
  } catch {
    report({ bpm: null, connected: false, message: "Couldn't reconnect. Choose Connect strap." });
  }
}

async function connect(api: WhoopBridge): Promise<void> {
  const bluetooth = bluetoothApi();
  if (!bluetooth) {
    report({ bpm: null, connected: false, message: "Bluetooth isn't available on this PC." });
    return;
  }
  stopped = false;
  try {
    const device = await bluetooth.requestDevice({ filters: [{ services: ["heart_rate"] }] });
    await attach(device);
    await api.saveHeartRateDevice(device.id, device.name || "Strap");
  } catch (error) {
    const name = error instanceof DOMException ? error.name : error instanceof Error ? error.name : "";
    const text = error instanceof Error ? error.message : "";
    if (/cancel/i.test(text)) {
      report({ bpm: null, connected: false, message: null });
      return;
    }
    const message =
      name === "NotFoundError"
        ? "No Bluetooth adapter was found, or Heart Rate Broadcast is off."
        : "Couldn't connect to the strap. Turn on Heart Rate Broadcast in the WHOOP app.";
    report({ bpm: null, connected: false, message });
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
  report({ bpm: null, connected: false, message: null });
  void api.saveHeartRateDevice(null, null);
}

async function attach(device: StrapDevice): Promise<void> {
  if (!device.gatt) throw new Error("no gatt");
  active = device;
  if (!watched.has(device)) {
    watched.add(device);
    device.addEventListener("gattserverdisconnected", () => {
      if (stopped || active !== device) return;
      report({ bpm: null, connected: false, message: "Strap disconnected. Trying again." });
      schedule(device);
    });
  }
  const server = await device.gatt.connect();
  const service = await server.getPrimaryService("heart_rate");
  const characteristic = await service.getCharacteristic("heart_rate_measurement");
  await characteristic.startNotifications();
  characteristic.addEventListener("characteristicvaluechanged", (event) => {
    const view = (event.target as Characteristic | null)?.value;
    if (!view) return;
    const bpm = parseHeartRateMeasurement(new Uint8Array(view.buffer, view.byteOffset, view.byteLength));
    if (bpm != null) report({ bpm, connected: true, message: null });
  });
  report({ bpm: null, connected: true, message: null });
}

function schedule(device: StrapDevice): void {
  if (stopped || timer != null) return;
  timer = window.setTimeout(() => {
    timer = null;
    if (stopped) return;
    void attach(device).catch(() => schedule(device));
  }, 4000);
}

function bluetoothApi(): BluetoothApi | null {
  const nav = navigator as Navigator & { bluetooth?: BluetoothApi };
  return nav.bluetooth ?? null;
}
