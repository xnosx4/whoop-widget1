import { API_BASE, USER_AGENT } from "../shared/constants";
import { AuthError, OfflineError, WhoopRequestError } from "../shared/errors";
import { buildHealthReport } from "../shared/health";
import { mapWhoopPayload, recoverySleepId } from "../shared/map-metrics";
import { emptySleepDetail, mapSleepDetail } from "../shared/sleep-detail";
import { asString, isRecord } from "../shared/parse";
import { buildTrendPoints, type TrendPoint } from "../shared/trends";
import { nextPagePath, pageOlderThan } from "../shared/whoop-pages";
import { emptyWorkouts, parseWorkouts, scopeAllowsWorkouts, WORKOUT_RECONNECT } from "../shared/workouts";
import type { HealthReport, Metrics, SleepDetail, WorkoutReport } from "../shared/types";
import type { AccessSession, MetricsClient } from "./contracts";

export class WhoopClient implements MetricsClient {
  private night: SleepDetail = emptySleepDetail();

  sleepDetail(): SleepDetail {
    return this.night;
  }

  constructor(
    private readonly session: AccessSession,
    private readonly fetchImpl: typeof fetch = fetch,
  ) {}

  async loadMetrics(): Promise<Metrics> {
    const [cycle, recovery, profile] = await Promise.all([
      this.getJson("/v2/cycle?limit=1"),
      this.getJson("/v2/recovery?limit=1"),
      this.getJson("/v2/user/profile/basic").catch(() => null),
    ]);
    const sleepId = recoverySleepId(recovery);
    const sleep = sleepId
      ? await this.getJson(`/v2/activity/sleep/${encodeURIComponent(sleepId)}`)
      : await this.getJson("/v2/activity/sleep?limit=25");
    this.night = mapSleepDetail({ recovery, sleep });
    return mapWhoopPayload({ cycle, recovery, sleep, profile });
  }

  async loadHealth(nowIso: string): Promise<HealthReport> {
    const startMs = Date.parse(nowIso);
    const start = new Date((Number.isFinite(startMs) ? startMs : Date.now()) - 30 * 24 * 60 * 60 * 1000).toISOString();
    const [cycle, currentRecovery, recoveries, sleeps] = await Promise.all([
      this.getJson("/v2/cycle?limit=1"),
      this.getJson("/v2/recovery?limit=1"),
      this.collectPages(`/v2/recovery?limit=25&start=${encodeURIComponent(start)}`),
      this.collectPages(`/v2/activity/sleep?limit=25&start=${encodeURIComponent(start)}`),
    ]);
    const sleepId = recoverySleepId(currentRecovery);
    const known = sleeps.some((record) => isRecord(record) && (asString(record.id) === sleepId || String(record.id ?? "") === sleepId));
    const withCurrent = sleepId && !known
      ? [await this.getJson(`/v2/activity/sleep/${encodeURIComponent(sleepId)}`), ...sleeps]
      : sleeps;
    return buildHealthReport({ currentCycle: cycle, currentRecovery, recoveries, sleeps: withCurrent });
  }

  async loadTrends(nowIso: string): Promise<TrendPoint[]> {
    const sinceMs = windowStart(nowIso);
    const start = new Date(sinceMs).toISOString();
    const [cycles, recoveries, sleeps] = await Promise.all([
      this.collectSince(`/v2/cycle?limit=25&start=${encodeURIComponent(start)}`, sinceMs),
      this.collectSince(`/v2/recovery?limit=25&start=${encodeURIComponent(start)}`, sinceMs),
      this.collectSince(`/v2/activity/sleep?limit=25&start=${encodeURIComponent(start)}`, sinceMs),
    ]);
    return buildTrendPoints({ cycles, recoveries, sleeps });
  }

  async loadWorkouts(nowIso: string): Promise<WorkoutReport> {
    const scope = (await this.session.grantedScope?.()) ?? "";
    if (!scopeAllowsWorkouts(scope)) {
      return { status: "missing-scope", message: WORKOUT_RECONNECT, updatedAt: nowIso, items: [] };
    }
    const sinceMs = windowStart(nowIso);
    const start = new Date(sinceMs).toISOString();
    try {
      const records = await this.collectSince(`/v2/activity/workout?limit=25&start=${encodeURIComponent(start)}`, sinceMs, true);
      const items = parseWorkouts(records);
      return { status: items.length > 0 ? "ready" : "empty", message: null, updatedAt: nowIso, items };
    } catch (error) {
      if (error instanceof WhoopRequestError && error.status === 403) {
        return { status: "missing-scope", message: WORKOUT_RECONNECT, updatedAt: nowIso, items: [] };
      }
      if (error instanceof WhoopRequestError && error.status === 429) {
        return { ...emptyWorkouts(), status: "error", message: error.message, updatedAt: nowIso };
      }
      throw error;
    }
  }

  private async collectPages(pathname: string): Promise<unknown[]> {
    const since = Date.now() - 31 * 24 * 60 * 60 * 1000;
    return this.collectSince(pathname, since);
  }

  private async collectSince(pathname: string, sinceMs: number, soft403 = false): Promise<unknown[]> {
    const records: unknown[] = [];
    let next: string | null = pathname;
    for (let page = 0; page < 8 && next; page += 1) {
      if (page > 0) await delay(200);
      const body = await this.getJson(next, false, soft403);
      if (!isRecord(body) || !Array.isArray(body.records)) break;
      records.push(...body.records);
      const token = asString(body.next_token) ?? asString(body.nextToken);
      if (!token || pageOlderThan(body.records, sinceMs)) break;
      next = nextPagePath(pathname, token);
    }
    return records;
  }

  private async getJson(pathname: string, retried = false, soft403 = false): Promise<unknown> {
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
      return this.getJson(pathname, true, soft403);
    }
    if (response.status === 401) {
      throw new AuthError("The WHOOP session expired. Connect again from Settings.");
    }
    if (response.status === 403) {
      if (soft403) throw new WhoopRequestError("WHOOP refused workout access.", 403);
      throw new AuthError("WHOOP refused access. Reconnect and allow the requested permissions.");
    }
    if (response.status === 429 && !retried) {
      await delay(2_000);
      return this.getJson(pathname, true, soft403);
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

function windowStart(nowIso: string): number {
  const now = Date.parse(nowIso);
  return (Number.isFinite(now) ? now : Date.now()) - 30 * 24 * 60 * 60 * 1000;
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function toOffline(error: unknown): OfflineError {
  if (error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError")) {
    return new OfflineError("The WHOOP request timed out.");
  }
  return new OfflineError("Couldn't reach WHOOP. Check your connection.");
}
