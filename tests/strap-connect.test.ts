import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { BATTERY_POLL_MS } from "../src/shared/battery";
import type { WhoopBridge } from "../src/shared/bridge";
import { bindStrap, reconnectSaved, resetStrapForTests, type StrapReading } from "../src/renderer/strap";

interface TimerTask {
  id: number;
  kind: "timeout" | "interval";
  ms: number;
  fn: () => void;
}

interface FakeCharacteristic {
  properties: { notify: boolean; read: boolean };
  value?: DataView;
  startNotifications(): Promise<FakeCharacteristic>;
  readValue(): Promise<DataView>;
  addEventListener(type: "characteristicvaluechanged", listener: (event: Event) => void): void;
  emit(bytes: Uint8Array): void;
}

interface FakeDevice {
  id: string;
  name: string;
  gatt: FakeGatt;
  addEventListener(type: "gattserverdisconnected", listener: () => void): void;
  drop(): void;
}

class FakeGatt {
  connected = false;
  connectCalls = 0;
  disconnectCalls = 0;
  failConnect: Error | null = null;
  holdHeartRate = false;
  releaseHeartRate: (() => void) | null = null;
  battery: "missing" | "read" | "notify" = "missing";
  batteryValue = 64;
  hr = makeCharacteristic({ notify: true, read: false });
  batteryChar = makeCharacteristic({ notify: false, read: true });

  async connect(): Promise<FakeGatt> {
    this.connectCalls += 1;
    if (this.failConnect) throw this.failConnect;
    this.connected = true;
    return this;
  }

  disconnect(): void {
    this.disconnectCalls += 1;
    this.connected = false;
  }

  async getPrimaryService(name: string): Promise<{ getCharacteristic(characteristic: string): Promise<FakeCharacteristic> }> {
    if (name === "heart_rate") {
      if (this.holdHeartRate) {
        await new Promise<void>((resolve) => {
          this.releaseHeartRate = resolve;
        });
      }
      return { getCharacteristic: async () => this.hr };
    }
    if (name === "battery_service") {
      if (this.battery === "missing") throw new DOMException("No battery", "NotFoundError");
      this.batteryChar.properties.notify = this.battery === "notify";
      this.batteryChar.value = bytesView(Uint8Array.of(this.batteryValue));
      return { getCharacteristic: async () => this.batteryChar };
    }
    throw new DOMException("Unknown service", "NotFoundError");
  }
}

const timers: TimerTask[] = [];
let nextTimer = 1;
const logs: string[] = [];
const readings: StrapReading[] = [];
let requestOptions: { filters: { services: string[] }[]; optionalServices?: string[] } | null = null;
let gestureScans = 0;
let failNextScan = false;
let currentDevice: FakeDevice;

beforeEach(() => {
  timers.length = 0;
  nextTimer = 1;
  logs.length = 0;
  readings.length = 0;
  requestOptions = null;
  gestureScans = 0;
  failNextScan = false;
  currentDevice = makeDevice();
  installDom();
  resetStrapForTests();
});

afterEach(() => {
  resetStrapForTests();
});

test("quiet reconnect retries after a GATT NetworkError and later connects", async () => {
  currentDevice.gatt.failConnect = new DOMException("radio busy", "NetworkError");
  const api = bindTestStrap();
  await reconnectSaved("strap-1", "Ob WHOOP");
  await settle(() => logs.includes("gatt failed NetworkError"));
  assert.equal(currentDevice.gatt.connectCalls, 1);
  assert.equal(readings.at(-1)?.gattConnected, false);
  assert.equal(readings.at(-1)?.battery, null);
  const retry = timers.find((task) => task.kind === "timeout");
  assert.ok(retry, "a retry timer should be scheduled after GATT failure");
  assert.equal(retry?.ms, 2000);
  assert.ok(logs.some((line) => line === "retry in 2s"));

  currentDevice.gatt.failConnect = null;
  fireTimeout();
  await settle(() => readings.at(-1)?.gattConnected === true);
  assert.equal(currentDevice.gatt.connectCalls, 2);
  assert.ok(logs.includes("retry same strap"));
  assert.equal(readings.at(-1)?.battery, null);
  assert.equal(api.savedId, "strap-1");
});

test("two GATT failures rescan instead of reusing the same device", async () => {
  currentDevice.gatt.failConnect = new DOMException("radio busy", "NetworkError");
  bindTestStrap();
  await reconnectSaved("strap-1", "Ob WHOOP");
  await settle(() => logs.includes("gatt failed NetworkError"));
  fireTimeout();
  await settle(() => currentDevice.gatt.connectCalls === 2);
  await settle(() => logs.filter((line) => line === "gatt failed NetworkError").length === 2);
  const second = timers.find((task) => task.kind === "timeout");
  assert.ok(second);
  assert.equal(second?.ms, 4000);
  const scansBefore = gestureScans;
  fireTimeout();
  await settle(() => gestureScans > scansBefore);
  assert.ok(logs.includes("retry scan"));
});

test("a missing GATT handle on quiet reconnect still schedules a retry", async () => {
  currentDevice.gatt = undefined as unknown as FakeGatt;
  bindTestStrap();
  await reconnectSaved("strap-1", "Ob WHOOP");
  await settle(() => logs.includes("gatt missing"));
  assert.ok(timers.some((task) => task.kind === "timeout" && task.ms === 2000));
});

test("a mid-session disconnect retries with backoff", async () => {
  bindTestStrap();
  await reconnectSaved("strap-1", "Ob WHOOP");
  await settle(() => readings.at(-1)?.gattConnected === true);
  currentDevice.drop();
  await settle(() => logs.includes("disconnected"));
  assert.equal(readings.at(-1)?.gattConnected, false);
  assert.equal(readings.at(-1)?.battery, null);
  const retry = timers.find((task) => task.kind === "timeout");
  assert.ok(retry);
  fireTimeout();
  await settle(() => readings.at(-1)?.gattConnected === true);
  assert.equal(currentDevice.gatt.connectCalls, 2);
});

test("disconnect after a same-strap retry still schedules another reconnect", async () => {
  bindTestStrap();
  await reconnectSaved("strap-1", "Ob WHOOP");
  await settle(() => readings.at(-1)?.gattConnected === true);
  currentDevice.drop();
  await settle(() => logs.includes("disconnected"));
  fireTimeout();
  await settle(() => readings.at(-1)?.gattConnected === true);
  currentDevice.drop();
  await settle(() => logs.filter((line) => line === "disconnected").length === 2);
  assert.equal(readings.at(-1)?.gattConnected, false);
  assert.ok(timers.some((task) => task.kind === "timeout"));
});

test("a drop during reconnect does not report the strap connected", async () => {
  bindTestStrap();
  await reconnectSaved("strap-1", "Ob WHOOP");
  await settle(() => readings.at(-1)?.gattConnected === true);
  currentDevice.drop();
  await settle(() => logs.includes("disconnected"));
  currentDevice.gatt.holdHeartRate = true;
  fireTimeout();
  await settle(() => currentDevice.gatt.connectCalls === 2);
  currentDevice.drop();
  currentDevice.gatt.holdHeartRate = false;
  currentDevice.gatt.releaseHeartRate?.();
  await settle(() => logs.filter((line) => line === "disconnected").length === 2);
  assert.equal(readings.at(-1)?.gattConnected, false);
  assert.ok(timers.some((task) => task.kind === "timeout"));
});

test("a missed scan does not skip the first same-strap GATT retry", async () => {
  failNextScan = true;
  currentDevice.gatt.failConnect = new DOMException("radio busy", "NetworkError");
  bindTestStrap();
  await reconnectSaved("strap-1", "Ob WHOOP");
  await settle(() => logs.some((line) => line.startsWith("scan failed")));
  fireTimeout();
  await settle(() => logs.includes("gatt failed NetworkError"));
  fireTimeout();
  await settle(() => logs.includes("retry same strap"));
  assert.equal(logs.includes("retry scan"), false);
});

test("an out-of-range battery payload stays blank", async () => {
  currentDevice.gatt.battery = "notify";
  currentDevice.gatt.batteryValue = 140;
  bindTestStrap();
  await reconnectSaved("strap-1", "Ob WHOOP");
  await settle(() => readings.at(-1)?.gattConnected === true);
  await settle(() => logs.includes("battery notifications started"));
  assert.equal(readings.at(-1)?.battery, null);
});

test("heart rate still connects when the strap has no Battery Service", async () => {
  currentDevice.gatt.battery = "missing";
  bindTestStrap();
  await reconnectSaved("strap-1", "Ob WHOOP");
  await settle(() => readings.at(-1)?.gattConnected === true);
  await settle(() => logs.some((line) => line.startsWith("battery unavailable")));
  currentDevice.gatt.hr.emit(Uint8Array.of(0x00, 72));
  assert.equal(readings.at(-1)?.bpm, 72);
  assert.equal(readings.at(-1)?.battery, null);
  assert.deepEqual(requestOptions?.optionalServices, ["battery_service"]);
  assert.deepEqual(requestOptions?.filters, [{ services: ["heart_rate"] }]);
});

test("battery notify updates the live percent and disconnect clears it", async () => {
  currentDevice.gatt.battery = "notify";
  currentDevice.gatt.batteryValue = 81;
  bindTestStrap();
  await reconnectSaved("strap-1", "Ob WHOOP");
  await settle(() => readings.at(-1)?.battery === 81);
  currentDevice.gatt.batteryChar.emit(Uint8Array.of(79));
  assert.equal(readings.at(-1)?.battery, 79);
  currentDevice.drop();
  await settle(() => readings.at(-1)?.gattConnected === false);
  assert.equal(readings.at(-1)?.battery, null);
});

test("battery falls back to periodic reads when notify is not supported", async () => {
  currentDevice.gatt.battery = "read";
  currentDevice.gatt.batteryValue = 55;
  bindTestStrap();
  await reconnectSaved("strap-1", "Ob WHOOP");
  await settle(() => readings.at(-1)?.battery === 55);
  const poll = timers.find((task) => task.kind === "interval");
  assert.ok(poll);
  assert.equal(poll?.ms, BATTERY_POLL_MS);
  currentDevice.gatt.batteryValue = 54;
  currentDevice.gatt.batteryChar.value = bytesView(Uint8Array.of(54));
  poll?.fn();
  await settle(() => readings.at(-1)?.battery === 54);
});

function bindTestStrap(): WhoopBridge & { savedId: string | null } {
  const api = {
    savedId: null as string | null,
    cancelBluetooth() {},
    setBluetoothQuiet() {},
    async requestGestureScan() {
      gestureScans += 1;
      const page = globalThis as typeof globalThis & {
        window: { __strapRequestDevice?: () => Promise<unknown> };
      };
      await page.window.__strapRequestDevice?.();
    },
    async saveHeartRateDevice(id: string | null) {
      api.savedId = id;
      return {} as never;
    },
    logBle(message: string) {
      logs.push(message);
    },
  } as unknown as WhoopBridge & { savedId: string | null };
  bindStrap(api, (reading) => {
    readings.push(reading);
  });
  return api;
}

function installDom(): void {
  const fakeWindow = {
    setTimeout: (fn: () => void, ms?: number) => {
      const id = nextTimer++;
      timers.push({ id, kind: "timeout", ms: ms ?? 0, fn });
      return id;
    },
    clearTimeout: (id: number) => {
      const index = timers.findIndex((task) => task.id === id);
      if (index >= 0) timers.splice(index, 1);
    },
    setInterval: (fn: () => void, ms?: number) => {
      const id = nextTimer++;
      timers.push({ id, kind: "interval", ms: ms ?? 0, fn });
      return id;
    },
    clearInterval: (id: number) => {
      const index = timers.findIndex((task) => task.id === id);
      if (index >= 0) timers.splice(index, 1);
    },
  };
  Object.defineProperty(globalThis, "window", { configurable: true, value: fakeWindow });
  Object.defineProperty(globalThis, "document", {
    configurable: true,
    value: {
      getElementById: () => null,
      querySelectorAll: () => [],
      createElement: () => ({ className: "", textContent: "" }),
    },
  });
  Object.defineProperty(globalThis, "navigator", {
    configurable: true,
    value: {
      bluetooth: {
        async requestDevice(options: { filters: { services: string[] }[]; optionalServices?: string[] }) {
          requestOptions = options;
          if (failNextScan) {
            failNextScan = false;
            throw new DOMException("No strap", "NotFoundError");
          }
          return currentDevice;
        },
      },
    },
  });
}

function makeDevice(): FakeDevice {
  const listeners: Array<() => void> = [];
  const device: FakeDevice = {
    id: "strap-1",
    name: "Ob WHOOP",
    gatt: new FakeGatt(),
    addEventListener(_type, listener) {
      listeners.push(listener);
    },
    drop() {
      device.gatt.connected = false;
      for (const listener of listeners) listener();
    },
  };
  return device;
}

function makeCharacteristic(properties: { notify: boolean; read: boolean }): FakeCharacteristic {
  const listeners: Array<(event: Event) => void> = [];
  const characteristic: FakeCharacteristic = {
    properties,
    async startNotifications() {
      return characteristic;
    },
    async readValue() {
      if (!characteristic.value) throw new DOMException("No value", "NetworkError");
      return characteristic.value;
    },
    addEventListener(_type, listener) {
      listeners.push(listener);
    },
    emit(bytes: Uint8Array) {
      characteristic.value = bytesView(bytes);
      const event = { target: characteristic } as unknown as Event;
      for (const listener of listeners) listener(event);
    },
  };
  return characteristic;
}

function bytesView(bytes: Uint8Array): DataView {
  return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
}

function fireTimeout(): void {
  const index = timers.findIndex((task) => task.kind === "timeout");
  assert.ok(index >= 0, "expected a scheduled timeout");
  const task = timers.splice(index, 1)[0];
  task?.fn();
}

async function settle(check: () => boolean): Promise<void> {
  for (let i = 0; i < 40; i++) {
    if (check()) return;
    await new Promise((resolve) => setImmediate(resolve));
  }
  assert.fail(`condition not reached. logs=${logs.join(" | ")} readings=${JSON.stringify(readings.at(-1) ?? null)}`);
}
