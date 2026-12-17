/**
 * Pure strap-scan decisions. The Electron chooser and the page both use these
 * so a saved strap is picked without a click, and an empty scan can time out.
 */

export interface StrapChoice {
  id: string;
  name: string;
}

export const SCAN_EMPTY_MS = 12_000;

const RETRY_MS = [2_000, 4_000, 8_000, 15_000, 30_000];

export function reconnectDelayMs(attempt: number): number {
  const index = Math.max(0, Math.min(RETRY_MS.length - 1, Math.floor(attempt)));
  return RETRY_MS[index] ?? RETRY_MS[RETRY_MS.length - 1];
}

/** After this many failed GATT retries, scan again instead of reusing the old device. */
export function shouldRescan(attempt: number): boolean {
  return attempt >= 2;
}

export function normalizeStrap(device: { deviceId?: string; id?: string; deviceName?: string; name?: string }): StrapChoice | null {
  const id = (device.deviceId ?? device.id ?? "").trim();
  if (!id || id.length > 300) return null;
  const raw = (device.deviceName ?? device.name ?? "").replace(/[\u0000-\u001F\u007F]/g, " ").replace(/\s+/g, " ").trim();
  const name = raw.slice(0, 80) || "Unknown strap";
  return { id, name };
}

export function normalizeStraps(devices: Array<{ deviceId?: string; id?: string; deviceName?: string; name?: string }>): StrapChoice[] {
  const seen = new Set<string>();
  const list: StrapChoice[] = [];
  for (const device of devices) {
    const strap = normalizeStrap(device);
    if (!strap || seen.has(strap.id)) continue;
    seen.add(strap.id);
    list.push(strap);
  }
  return list;
}

export function pickSavedStrap(devices: StrapChoice[], savedId: string | null, savedName: string | null): StrapChoice | null {
  if (savedId) {
    const byId = devices.find((device) => device.id === savedId);
    if (byId) return byId;
  }
  const wanted = compactName(savedName);
  if (!wanted || wanted === "unknown strap") return null;
  return devices.find((device) => compactName(device.name) === wanted) ?? null;
}

function compactName(value: string | null | undefined): string {
  return (value ?? "").trim().toLowerCase().replace(/\s+/g, " ");
}

export type ScanStatus = "searching" | "list" | "none";

export function decideScan(input: {
  devices: StrapChoice[];
  savedId: string | null;
  savedName: string | null;
  autoSelect: boolean;
  elapsedMs: number;
  emptyAfterMs?: number;
}): { select: StrapChoice | null; status: ScanStatus } {
  if (input.autoSelect) {
    const match = pickSavedStrap(input.devices, input.savedId, input.savedName);
    if (match) return { select: match, status: "list" };
  }
  if (input.devices.length === 0) {
    const limit = input.emptyAfterMs ?? SCAN_EMPTY_MS;
    return { select: null, status: input.elapsedMs >= limit ? "none" : "searching" };
  }
  return { select: null, status: "list" };
}
