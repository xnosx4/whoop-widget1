/**
 * The desktop app and the lock screen provider share one DPAPI blob.
 * Both sides must keep this JSON shape. The file header is WWSH plus a version byte.
 */
import { DEFAULT_REFRESH_MINUTES, isAllowedInterval } from "./constants";
import { asNumber, asString, isRecord } from "./parse";
import { parseCachedMetrics } from "./settings";
import type { CachedMetrics, TokenSet } from "./types";

export const SHARE_MAGIC = "WWSH";
export const SHARE_VERSION = 1;
export const SHARE_FILE_NAME = "widget-share.bin";
export const SHARE_LOCK_NAME = "widget-share.lock";
/** Either side may steal the lock after this long, which covers a WHOOP refresh plus retries. */
export const SHARE_LOCK_STALE_MS = 120_000;

export interface WidgetShareDocument {
  version: 1;
  writtenAt: string;
  tokenGeneration: number;
  clientId: string;
  clientSecret: string;
  demoMode: boolean;
  refreshIntervalMinutes: number;
  tokens: TokenSet | null;
  cache: CachedMetrics | null;
}

export function emptyShare(writtenAt: string): WidgetShareDocument {
  return {
    version: 1,
    writtenAt,
    tokenGeneration: 0,
    clientId: "",
    clientSecret: "",
    demoMode: true,
    refreshIntervalMinutes: DEFAULT_REFRESH_MINUTES,
    tokens: null,
    cache: null,
  };
}

export function parseTokenSet(value: unknown): TokenSet | null {
  if (!isRecord(value)) return null;
  if (typeof value.accessToken !== "string" || typeof value.refreshToken !== "string") return null;
  if (value.accessToken.length < 1 || value.refreshToken.length < 1) return null;
  if (value.accessToken.length > 8192 || value.refreshToken.length > 8192) return null;
  if (typeof value.expiresAt !== "number" || !Number.isFinite(value.expiresAt)) return null;
  return {
    accessToken: value.accessToken,
    refreshToken: value.refreshToken,
    expiresAt: value.expiresAt,
    scope: typeof value.scope === "string" ? value.scope : "",
    tokenType: typeof value.tokenType === "string" ? value.tokenType : "bearer",
  };
}

export function parseShareJson(raw: string): WidgetShareDocument | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!isRecord(parsed) || parsed.version !== 1) return null;
  if (typeof parsed.writtenAt !== "string" || Number.isNaN(Date.parse(parsed.writtenAt))) return null;
  const generation = asNumber(parsed.tokenGeneration);
  if (generation == null || generation < 0 || !Number.isInteger(generation)) return null;
  const interval = asNumber(parsed.refreshIntervalMinutes);
  const clientId = asString(parsed.clientId) ?? "";
  const clientSecret = typeof parsed.clientSecret === "string" ? parsed.clientSecret : "";
  if (clientId.length > 200 || clientSecret.length > 500) return null;
  const tokens = parsed.tokens == null ? null : parseTokenSet(parsed.tokens);
  if (parsed.tokens != null && !tokens) return null;
  const cache = parsed.cache == null ? null : parseCachedMetrics(parsed.cache);
  if (parsed.cache != null && !cache) return null;
  return {
    version: 1,
    writtenAt: parsed.writtenAt,
    tokenGeneration: generation,
    clientId,
    clientSecret,
    demoMode: parsed.demoMode === true,
    refreshIntervalMinutes: interval != null && isAllowedInterval(interval) ? interval : DEFAULT_REFRESH_MINUTES,
    tokens,
    cache,
  };
}

export function serializeShare(doc: WidgetShareDocument): string {
  return JSON.stringify(doc);
}

export function encodeShareBlob(protectedPayload: Uint8Array): Buffer {
  const header = Buffer.from(SHARE_MAGIC);
  const body = Buffer.from(protectedPayload);
  const out = Buffer.alloc(header.length + 1 + body.length);
  header.copy(out, 0);
  out[header.length] = SHARE_VERSION;
  body.copy(out, header.length + 1);
  return out;
}

export function decodeShareBlob(blob: Uint8Array): Buffer | null {
  if (blob.length < SHARE_MAGIC.length + 1) return null;
  const magic = Buffer.from(blob.subarray(0, SHARE_MAGIC.length)).toString("utf8");
  if (magic !== SHARE_MAGIC) return null;
  if (blob[SHARE_MAGIC.length] !== SHARE_VERSION) return null;
  return Buffer.from(blob.subarray(SHARE_MAGIC.length + 1));
}

export function metadataEquals(
  doc: WidgetShareDocument,
  next: Pick<WidgetShareDocument, "clientId" | "clientSecret" | "demoMode" | "refreshIntervalMinutes" | "cache">,
): boolean {
  return (
    doc.clientId === next.clientId &&
    doc.clientSecret === next.clientSecret &&
    doc.demoMode === next.demoMode &&
    doc.refreshIntervalMinutes === next.refreshIntervalMinutes &&
    JSON.stringify(doc.cache) === JSON.stringify(next.cache)
  );
}
