import { API_BASE, REDIRECT_URI, TOKEN_URL, USER_AGENT } from "../shared/constants";
import { AuthError, OfflineError } from "../shared/errors";
import { authorizationCodeBody, parseTokenResponse, refreshTokenBody } from "../shared/oauth";
import { isRecord } from "../shared/parse";
import type { TokenSet } from "../shared/types";
import type { AuthSession, TokenRepository } from "./contracts";

const REFRESH_SKEW_MS = 60_000;

export interface WhoopSessionOptions {
  tokens: TokenRepository;
  credentials: () => Promise<{ clientId: string; clientSecret: string } | null>;
  fetchImpl?: typeof fetch;
  now?: () => number;
  /** Held across a token refresh so the lock screen provider cannot rotate the same refresh token. Reentrant on the same call. */
  exclusive?: <T>(run: () => Promise<T>) => Promise<T>;
  redirectUri?: string;
}

export class WhoopSession implements AuthSession {
  private readonly tokens: TokenRepository;
  private readonly credentials: WhoopSessionOptions["credentials"];
  private readonly fetchImpl: typeof fetch;
  private readonly now: () => number;
  private readonly exclusive: <T>(run: () => Promise<T>) => Promise<T>;
  private readonly redirectUri: string;
  private inFlight: Promise<TokenSet> | null = null;

  constructor(options: WhoopSessionOptions) {
    this.tokens = options.tokens;
    this.credentials = options.credentials;
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.now = options.now ?? (() => Date.now());
    this.exclusive = options.exclusive ?? ((run) => run());
    this.redirectUri = options.redirectUri ?? REDIRECT_URI;
  }

  async hasTokens(): Promise<boolean> {
    return (await this.tokens.load()) != null;
  }

  async getAccessToken(): Promise<string> {
    const current = await this.tokens.load();
    if (current && current.expiresAt - this.now() > REFRESH_SKEW_MS) return current.accessToken;
    const refreshed = await this.refreshLocked();
    return refreshed.accessToken;
  }

  async forceRefresh(): Promise<void> {
    await this.refreshLocked();
  }

  async exchangeAuthorizationCode(code: string): Promise<void> {
    const creds = await this.requireCredentials();
    await this.exclusive(() =>
      this.postToken(
        authorizationCodeBody({
          code,
          clientId: creds.clientId,
          clientSecret: creds.clientSecret,
          redirectUri: this.redirectUri,
        }),
      ),
    );
  }

  async disconnect(): Promise<void> {
    await this.exclusive(async () => {
      const existing = await this.tokens.load();
      if (existing) {
        try {
          const token =
            existing.expiresAt - this.now() > REFRESH_SKEW_MS ? existing.accessToken : (await this.refreshLocked()).accessToken;
          await this.fetchImpl(`${API_BASE}/v2/user/access`, {
            method: "DELETE",
            headers: {
              Authorization: `Bearer ${token}`,
              "User-Agent": USER_AGENT,
            },
            signal: AbortSignal.timeout(10_000),
          });
        } catch {
          // Local sign-out still removes the saved session.
        }
      }
      await this.tokens.clear();
    });
  }

  private refreshLocked(): Promise<TokenSet> {
    if (!this.inFlight) {
      this.inFlight = this.refresh().finally(() => {
        this.inFlight = null;
      });
    }
    return this.inFlight;
  }

  private async refresh(): Promise<TokenSet> {
    return this.exclusive(async () => {
      const current = await this.tokens.load();
      if (!current) throw new AuthError("Connect your account in Settings.");
      const creds = await this.requireCredentials();
      return this.postToken(
        refreshTokenBody({
          refreshToken: current.refreshToken,
          clientId: creds.clientId,
          clientSecret: creds.clientSecret,
        }),
      );
    });
  }

  private async requireCredentials(): Promise<{ clientId: string; clientSecret: string }> {
    const creds = await this.credentials();
    if (!creds?.clientId || !creds.clientSecret) {
      throw new AuthError("Enter your WHOOP Client ID and Client Secret in Settings.");
    }
    return creds;
  }

  private async postToken(body: URLSearchParams): Promise<TokenSet> {
    let response: Response;
    try {
      response = await this.fetchImpl(TOKEN_URL, {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
          Accept: "application/json",
          "User-Agent": USER_AGENT,
        },
        body,
        signal: AbortSignal.timeout(15_000),
      });
    } catch {
      throw new OfflineError("Couldn't reach WHOOP to refresh the sign-in.");
    }

    let payload: unknown = null;
    try {
      payload = await response.json();
    } catch {
      payload = null;
    }

    if (!response.ok) {
      const code = isRecord(payload) && typeof payload.error === "string" ? payload.error : "";
      if (code === "invalid_grant") {
        await this.tokens.clear();
        throw new AuthError("The WHOOP session expired. Connect again from Settings.");
      }
      throw new AuthError("WHOOP rejected the sign-in. Check the client ID, secret, and redirect URI.");
    }

    const tokens = parseTokenResponse(payload, this.now());
    await this.tokens.save(tokens);
    return tokens;
  }
}
