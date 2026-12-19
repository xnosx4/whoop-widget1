/**
 * Bluetooth Battery Service (0x180F), Battery Level characteristic (0x2A19).
 * The value is a single uint8 percentage from 0 to 100.
 */

export const BATTERY_POLL_MS = 60_000;

/** Parse a Battery Level payload. Null when the bytes are missing or out of range. */
export function parseBatteryLevel(bytes: Uint8Array): number | null {
  if (bytes.length < 1) return null;
  const level = bytes[0];
  if (level == null || level > 100) return null;
  return level;
}

/**
 * Display text for a live strap battery reading.
 * A missing or disconnected reading is a dash, never a guessed percent.
 */
export function formatBatteryPercent(level: number | null, connected: boolean): string {
  if (!connected || level == null) return "—";
  return `${level}%`;
}
