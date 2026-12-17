/** Follows a WHOOP next token without stacking it onto an older page URL. */
import { asString, isRecord } from "./parse";

export function nextPagePath(base: string, token: string | null): string | null {
  if (!token) return null;
  const clean = token.trim();
  if (!clean || clean.length > 500) return null;
  const without = base.replace(/([?&])nextToken=[^&]*/g, "$1").replace(/[?&]$/, "");
  const join = without.includes("?") ? "&" : "?";
  return `${without}${join}nextToken=${encodeURIComponent(clean)}`;
}

/** True when every dated record on the page is already older than the window. */
export function pageOlderThan(records: unknown[], sinceMs: number): boolean {
  let dated = 0;
  for (const record of records) {
    if (!isRecord(record)) continue;
    const iso = asString(record.start) ?? asString(record.end) ?? asString(record.created_at) ?? asString(record.updated_at);
    if (!iso) continue;
    const at = Date.parse(iso);
    if (!Number.isFinite(at)) continue;
    dated += 1;
    if (at >= sinceMs) return false;
  }
  return dated > 0;
}
