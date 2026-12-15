/**
 * Pure OAuth helpers. The browser sign-in itself lives in the main process.
 * WHOOP requires the state value to be exactly 8 characters.
 */
import { AUTH_URL, STATE_LENGTH } from "./constants";
import { AuthError } from "./errors";
import type { TokenSet } from "./types";
import { isRecord } from "./parse";
import crypto from "crypto";

const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";

export function createOAuthState(randomIndex: (max: number) => number = (max) => crypto.randomInt(max)): string {
  let state = "";
  for (let index = 0; index < STATE_LENGTH; index += 1) {
    state += ALPHABET[randomIndex(ALPHABET.length)];
  }
  return state;
}

export function parseOAuthRedirect(raw: string, expectedState: string): { code: string } {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new AuthError("The sign-in redirect was not a valid address.");
  }
  if (!statesMatch(expectedState, url.searchParams.get("state"))) {
    throw new AuthError("The sign-in response did not match this attempt.");
  }
  const error = url.searchParams.get("error");
  if (error) throw new AuthError("WHOOP did not approve access.");
  const code = url.searchParams.get("code");
  if (!code) throw new AuthError("WHOOP did not return a code.");
  return { code };
}

export function statesMatch(expected: string, received: string | null): boolean {
  if (!received || expected.length !== received.length) return false;
  return crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(received));
}

export function buildAuthorizeUrl(input: {
  clientId: string;
  redirectUri: string;
  state: string;
  scopes: readonly string[];
}): string {
  if (!/^[A-Za-z0-9]{8}$/.test(input.state)) {
    throw new Error("OAuth state must be 8 letters or digits.");
  }
  const url = new URL(AUTH_URL);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("client_id", input.clientId);
  url.searchParams.set("redirect_uri", input.redirectUri);
  url.searchParams.set("scope", input.scopes.join(" "));
  url.searchParams.set("state", input.state);
  return url.toString();
}

export function authorizationCodeBody(input: {
  code: string;
  clientId: string;
  clientSecret: string;
  redirectUri: string;
}): URLSearchParams {
  return new URLSearchParams({
    grant_type: "authorization_code",
    code: input.code,
    client_id: input.clientId,
    client_secret: input.clientSecret,
    redirect_uri: input.redirectUri,
  });
}

export function refreshTokenBody(input: {
  refreshToken: string;
  clientId: string;
  clientSecret: string;
}): URLSearchParams {
  return new URLSearchParams({
    grant_type: "refresh_token",
    refresh_token: input.refreshToken,
    client_id: input.clientId,
    client_secret: input.clientSecret,
    scope: "offline",
  });
}

export function parseTokenResponse(body: unknown, now: number): TokenSet {
  if (!isRecord(body)) throw new AuthError("WHOOP did not return a usable token.");
  const accessToken = body.access_token;
  const refreshToken = body.refresh_token;
  const expiresRaw = body.expires_in;
  const expiresIn = typeof expiresRaw === "number" ? expiresRaw : typeof expiresRaw === "string" ? Number(expiresRaw) : NaN;
  if (
    typeof accessToken !== "string" ||
    typeof refreshToken !== "string" ||
    accessToken.length < 1 ||
    refreshToken.length < 1 ||
    accessToken.length > 8192 ||
    refreshToken.length > 8192 ||
    !Number.isFinite(expiresIn) ||
    expiresIn <= 0
  ) {
    throw new AuthError("WHOOP did not return a usable token.");
  }
  return {
    accessToken,
    refreshToken,
    expiresAt: now + expiresIn * 1000,
    scope: typeof body.scope === "string" ? body.scope : "",
    tokenType: typeof body.token_type === "string" ? body.token_type : "bearer",
  };
}
