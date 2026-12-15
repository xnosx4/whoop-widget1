import { recoveryZone } from "./recovery";
import type { DashboardModel, DashboardStatus, DataSource, Metrics } from "./types";

export const DEMO_METRICS: Metrics = {
  profileName: null,
  recovery: 78,
  strain: 12.4,
  sleepPerformance: 91,
  sleepDurationMs: (7 * 60 + 42) * 60 * 1000,
  hrvMs: 64,
  restingHeartRate: 49,
  respiratoryRate: 14.8,
  calories: 2140,
  calibrating: false,
  pending: false,
  steps: 8432,
  sleepId: null,
  sleepStart: null,
  sleepEnd: null,
  averageHeartRate: 72,
  maxHeartRate: 186,
};

export function emptyMetrics(): Metrics {
  return {
    profileName: null,
    recovery: null,
    strain: null,
    sleepPerformance: null,
    sleepDurationMs: null,
    hrvMs: null,
    restingHeartRate: null,
    respiratoryRate: null,
    calories: null,
    calibrating: false,
    pending: false,
    steps: null,
    sleepId: null,
    sleepStart: null,
    sleepEnd: null,
    averageHeartRate: null,
    maxHeartRate: null,
  };
}

export function toDashboard(
  metrics: Metrics,
  meta: {
    source: DataSource;
    status: DashboardStatus;
    errorMessage: string | null;
    updatedAt: string | null;
  },
): DashboardModel {
  return {
    ...metrics,
    ...meta,
    recoveryZone: recoveryZone(metrics.recovery),
  };
}

export function demoDashboard(updatedAt: string): DashboardModel {
  return toDashboard(DEMO_METRICS, {
    source: "demo",
    status: "ready",
    errorMessage: null,
    updatedAt,
  });
}
