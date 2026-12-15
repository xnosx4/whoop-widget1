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

/** Fixed calendar text so a stale night is obvious without using the PC locale. */
export function formatSleepEnded(iso: string | null): { label: string; day: string } {
  if (!iso) return { label: "", day: "" };
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return { label: "", day: "" };
  const day = date.getUTCDate();
  const month = MONTHS[date.getUTCMonth()] ?? "";
  const hours = String(date.getUTCHours()).padStart(2, "0");
  const minutes = String(date.getUTCMinutes()).padStart(2, "0");
  return {
    day: `${day} ${month}`,
    label: `ended ${day} ${month} ${hours}:${minutes} UTC`,
  };
}

export function formatPercent(value: number | null): string {
  if (value == null || !Number.isFinite(value)) return "—";
  return `${Math.max(0, Math.min(100, Math.round(value)))}%`;
}

export function formatWhole(value: number | null): string {
  if (value == null || !Number.isFinite(value)) return "—";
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
