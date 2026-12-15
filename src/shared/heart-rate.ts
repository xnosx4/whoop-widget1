/**
 * Bluetooth Heart Rate Measurement (service 0x180D, characteristic 0x2A37).
 * The first byte is flags. Bit 0 selects the heart-rate field width:
 * 0 means the next byte is a uint8, 1 means the next two bytes are a little-endian uint16.
 * Energy expended and RR intervals, if present, come after that field.
 */

export const LIVE_BEAT_MS = 5_000;

/** True only while a real heart-rate notification is still fresh. */
export function isLiveBeat(beatAt: number | null, now: number): boolean {
  return beatAt != null && now >= beatAt && now - beatAt <= LIVE_BEAT_MS;
}

export function parseHeartRateMeasurement(bytes: Uint8Array): number | null {
  if (bytes.length < 2) return null;
  const flags = bytes[0] ?? 0;
  const wide = (flags & 0x01) !== 0;
  const bpm = wide ? readUint16(bytes) : (bytes[1] ?? 0);
  if (bpm == null || bpm < 1 || bpm > 300) return null;
  return bpm;
}

/** 1–5 from percent of max heart rate. Null when either number is missing. */
export function heartRateZone(bpm: number | null, maxHr: number | null): 1 | 2 | 3 | 4 | 5 | null {
  if (bpm == null || maxHr == null || maxHr < 40) return null;
  const pct = bpm / maxHr;
  if (pct < 0.6) return 1;
  if (pct < 0.7) return 2;
  if (pct < 0.8) return 3;
  if (pct < 0.9) return 4;
  return 5;
}

function readUint16(bytes: Uint8Array): number | null {
  if (bytes.length < 3) return null;
  return (bytes[1] ?? 0) | ((bytes[2] ?? 0) << 8);
}
