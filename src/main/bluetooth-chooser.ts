/**
 * Remembers one Bluetooth chooser callback and applies scan decisions.
 * Electron fires select-bluetooth-device again as devices appear. The callback
 * is invoked once: with a device id, or with "" to cancel.
 */
import { decideScan, normalizeStraps, SCAN_EMPTY_MS, type ScanStatus, type StrapChoice } from "../shared/strap-scan";

export interface ScanUpdate {
  devices: StrapChoice[];
  status: ScanStatus | "selected";
  quiet: boolean;
}

export interface BluetoothChooser {
  setQuiet(quiet: boolean): void;
  onDevices(devices: Array<{ deviceId: string; deviceName: string }>, callback: (deviceId: string) => void): void;
  choose(id: string): void;
  cancel(): void;
  /** Drop a scan whose renderer is gone. Does not call the chooser callback. */
  abandon(): void;
  onTimeout(): void;
}

export function createBluetoothChooser(options: {
  now?: () => number;
  emptyAfterMs?: number;
  log: (message: string) => void;
  saved: () => { id: string | null; name: string | null };
  publish: (update: ScanUpdate) => void;
  schedule: (run: () => void, ms: number) => { cancel: () => void };
}): BluetoothChooser {
  const now = options.now ?? (() => Date.now());
  const emptyAfterMs = options.emptyAfterMs ?? SCAN_EMPTY_MS;
  let callback: ((deviceId: string) => void) | null = null;
  let quiet = false;
  let started = now();
  let latest: StrapChoice[] = [];
  let timer: { cancel: () => void } | null = null;
  const announced = new Set<string>();

  function saved() {
    return options.saved();
  }

  function clearTimer(): void {
    timer?.cancel();
    timer = null;
  }

  function finish(id: string): void {
    const chosen = callback;
    callback = null;
    clearTimer();
    if (!chosen) return;
    options.log(id ? "ble scan stop" : "ble scan cancelled");
    chosen(id);
  }

  function publish(status: ScanUpdate["status"], devices: StrapChoice[]): void {
    options.publish({ devices, status, quiet });
  }

  function consider(elapsedMs: number): void {
    const choice = saved();
    const decision = decideScan({
      devices: latest,
      savedId: choice.id,
      savedName: choice.name,
      autoSelect: Boolean(choice.id || choice.name),
      elapsedMs,
      emptyAfterMs,
    });
    if (decision.select) {
      options.log(`ble selected ${decision.select.name}`);
      publish("selected", latest);
      finish(decision.select.id);
      return;
    }
    publish(decision.status, latest);
    if (decision.status === "none" && quiet) {
      options.log("ble scan empty");
      finish("");
    }
  }

  return {
    setQuiet(next: boolean) {
      quiet = next;
      started = now();
      latest = [];
      announced.clear();
      options.log(next ? "ble scan start quiet" : "ble scan start");
      clearTimer();
      timer = options.schedule(() => this.onTimeout(), emptyAfterMs);
    },
    onDevices(devices, nextCallback) {
      callback = nextCallback;
      latest = normalizeStraps(devices);
      options.log(`ble chooser ${latest.length}`);
      for (const device of latest) {
        if (announced.has(device.name)) continue;
        announced.add(device.name);
        options.log(`ble seen ${device.name}`);
      }
      if (latest.length === 0 && !announced.has("")) {
        announced.add("");
        options.log("ble seen none");
      }
      consider(now() - started);
    },
    choose(id: string) {
      const name = latest.find((device) => device.id === id)?.name ?? "Unknown strap";
      options.log(`ble selected ${name}`);
      publish("selected", latest);
      finish(id);
    },
    cancel() {
      publish("selected", []);
      finish("");
    },
    abandon() {
      const pending = callback;
      callback = null;
      clearTimer();
      if (!pending) return;
      options.log("ble scan abandoned");
    },
    onTimeout() {
      if (!callback) return;
      consider(emptyAfterMs);
    },
  };
}
