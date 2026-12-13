import { API_BASE, USER_AGENT } from "../shared/constants";
import { AuthError, OfflineError, WhoopRequestError } from "../shared/errors";
import { mapWhoopPayload } from "../shared/map-metrics";
import type { Metrics } from "../shared/types";
import type { AccessSession, MetricsClient } from "./contracts";

export class WhoopClient implements MetricsClient {
  constructor(
    private readonly session: AccessSession,
    private readonly fetchImpl: typeof fetch = fetch,
  ) {}

  async loadMetrics(): Promise<Metrics> {
    const [cycle, recovery, sleep, profile] = await Promise.all([
      this.getJson("/v2/cycle?limit=1"),
      this.getJson("/v2/recovery?limit=1"),
      this.getJson("/v2/activity/sleep?limit=5"),
      this.getJson("/v2/user/profile/basic").catch(() => null),
    ]);
    return mapWhoopPayload({ cycle, recovery, sleep, profile });
  }

  private async getJson(pathname: string, retried = false): Promise<unknown> {
    const token = await this.session.getAccessToken();
    let response: Response;
    try {
      response = await this.fetchImpl(`${API_BASE}${pathname}`, {
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: "application/json",
          "User-Agent": USER_AGENT,
        },
        signal: AbortSignal.timeout(15_000),
      });
    } catch (error) {
      throw toOffline(error);
    }

    if (response.status === 401 && !retried) {
      await this.session.forceRefresh();
      return this.getJson(pathname, true);
    }
    if (response.status === 401) {
      throw new AuthError("The WHOOP session expired. Connect again from Settings.");
    }
    if (response.status === 403) {
      throw new AuthError("WHOOP refused access. Reconnect and allow the requested permissions.");
    }
    if (response.status === 429) {
      throw new WhoopRequestError("WHOOP rate limit reached. Try again in a few minutes.", 429);
    }
    if (!response.ok) {
      throw new WhoopRequestError(`WHOOP request failed (${response.status}).`, response.status);
    }
    try {
      return await response.json();
    } catch {
      throw new WhoopRequestError("WHOOP returned a response that wasn't JSON.", response.status);
    }
  }
}

function toOffline(error: unknown): OfflineError {
  if (error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError")) {
    return new OfflineError("The WHOOP request timed out.");
  }
  return new OfflineError("Couldn't reach WHOOP. Check your connection.");
}
