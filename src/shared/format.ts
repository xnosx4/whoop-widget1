import { STRAIN_MAX } from "./constants";

export function clampStrain(value: number | null): number | null {
  if (value == null || !Number.isFinite(value)) return null;
  return Math.max(0, Math.min(STRAIN_MAX, value));
}

export function formatStrain(value: number | null): string {
  const clamped = clampStrain(value);
  if (clamped == null) return "—";
  return (Math.round(clamped * 10) / 10).toFixed(1);
}

export function strainPercent(value: number | null): number {
  const clamped = clampStrain(value);
  if (clamped == null) return 0;
  return (clamped / STRAIN_MAX) * 100;
}

export function formatSleepDuration(ms: number | null): string {
  if (ms == null || !Number.isFinite(ms) || ms < 0) return "—";
  const totalMinutes = Math.round(ms / 60_000);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return `${hours}h ${minutes.toString().padStart(2, "0")}m`;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** Local clock, with the date when the reading is not from today. */
export function formatLocalWhen(iso: string | null): { text: string; short: string } | null {
  if (!iso) return null;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  const hours24 = date.getHours();
  const hours = hours24 % 12 || 12;
  const minutes = String(date.getMinutes()).padStart(2, "0");
  const ampm = hours24 >= 12 ? "PM" : "AM";
  const clock = `${hours}:${minutes} ${ampm}`;
  const now = new Date();
  const sameDay =
    date.getFullYear() === now.getFullYear() && date.getMonth() === now.getMonth() && date.getDate() === now.getDate();
  if (sameDay) return { text: clock, short: clock };
  const month = MONTHS[date.getMonth()] ?? "";
  return { text: `${month} ${date.getDate()}, ${clock}`, short: `${month} ${date.getDate()}` };
}

export function formatMonthDay(iso: string | null): string {
  if (!iso) return "—";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  const month = MONTHS[date.getMonth()] ?? "";
  return `${month} ${date.getDate()}`;
}

export function formatPercent(value: number | null): string {
  if (value == null || !Number.isFinite(value)) return "—";
  return `${Math.max(0, Math.min(100, Math.round(value)))}%`;
}

export function formatWhole(value: number | null): string {
  if (value == null || !Number.isFinite(value)) return "—";
  return String(Math.round(value));
}

/** Cycle step count. Null stays a dash. Zero is a real count, not a stand-in for missing data. */
export function formatSteps(value: number | null): string {
  if (value == null || !Number.isFinite(value) || value < 0) return "—";
  return String(Math.round(value));
}

export function formatRespiratory(value: number | null): string {
  if (value == null || !Number.isFinite(value)) return "—";
  return (Math.round(value * 10) / 10).toFixed(1);
}

export function kilojoulesToCalories(kilojoules: number | null): number | null {
  if (kilojoules == null || !Number.isFinite(kilojoules) || kilojoules < 0) return null;
  return Math.round(kilojoules / 4.184);
}

export function formatUpdated(iso: string | null, now: number): string {
  if (!iso) return "Not updated yet";
  const then = Date.parse(iso);
  if (Number.isNaN(then)) return "Not updated yet";
  const delta = now - then;
  if (!Number.isFinite(delta) || delta < 10_000) return "Updated just now";
  const seconds = Math.floor(delta / 1000);
  if (seconds < 60) return `Updated ${seconds}s ago`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `Updated ${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `Updated ${hours}h ago`;
  return `Updated ${iso.slice(0, 10)}`;
}
