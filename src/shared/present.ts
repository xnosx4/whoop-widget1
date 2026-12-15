import { formatPercent, formatRespiratory, formatSleepDuration, formatSleepEnded, formatStrain, formatUpdated, formatWhole, strainPercent } from "./format";
import { roundRecovery } from "./recovery";
import type { AppState, DashboardModel } from "./types";

export type BannerTone = "error" | "offline" | "info";

export interface Presented {
  subtitle: string;
  recoveryText: string;
  showPercent: boolean;
  recoveryAria: string;
  ringPercent: number;
  zone: DashboardModel["recoveryZone"];
  caption: string;
  showCalibrating: boolean;
  strainText: string;
  strainPercent: number;
  sleepPerformanceText: string;
  sleepDurationText: string;
  hrvText: string;
  hrvUnit: string;
  rhrText: string;
  rhrUnit: string;
  respiratoryText: string;
  caloriesText: string;
  sleepRingPercent: number;
  thirdLabel: string;
  thirdText: string;
  thirdUnit: string;
  updatedLabel: string;
  banner: string | null;
  bannerTone: BannerTone | null;
  sourceLabel: "Demo" | "Live" | "Saved";
}

function sleepSub(duration: string, day: string): string {
  if (!day) return duration;
  if (duration === "—") return day;
  return `${duration}\n${day}`;
}

function joinUpdated(updated: string, ended: string): string {
  if (!ended) return updated;
  return `${updated} · ${ended}`;
}

function boundedPercent(value: number | null): number {
  if (value == null || !Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(100, Math.round(value)));
}

function thirdStat(dashboard: DashboardModel): { label: string; text: string; unit: string } {
  if (dashboard.respiratoryRate != null) {
    return { label: "Resp. rate", text: formatRespiratory(dashboard.respiratoryRate), unit: "rpm" };
  }
  if (dashboard.calories != null) {
    return { label: "Calories", text: formatWhole(dashboard.calories), unit: "kcal" };
  }
  return { label: "Resp. rate", text: "—", unit: "rpm" };
}

function bannerFor(state: AppState): { banner: string | null; bannerTone: BannerTone | null } {
  const dashboard = state.dashboard;
  if (state.connectionError) return { banner: state.connectionError, bannerTone: "error" };
  if (dashboard.status === "offline") {
    return {
      banner: dashboard.errorMessage ?? "You're offline. Showing the last update.",
      bannerTone: "offline",
    };
  }
  if (dashboard.status === "error") {
    return { banner: dashboard.errorMessage ?? "Couldn't update from WHOOP.", bannerTone: "error" };
  }
  const recovery = roundRecovery(dashboard.recovery);
  if (dashboard.pending && recovery == null) {
    return { banner: "WHOOP is still scoring the latest recovery.", bannerTone: "info" };
  }
  if (dashboard.pending) {
    return { banner: "Some of today's scores are still processing.", bannerTone: "info" };
  }
  const hasScore =
    recovery != null || dashboard.strain != null || dashboard.sleepPerformance != null || dashboard.sleepDurationMs != null;
  if (dashboard.source === "live" && !hasScore) {
    return { banner: "No scored WHOOP data for the latest cycle yet.", bannerTone: "info" };
  }
  return { banner: null, bannerTone: null };
}

export function present(state: AppState, now: number): Presented {
  const dashboard = state.dashboard;
  const recovery = roundRecovery(dashboard.recovery);
  const third = thirdStat(dashboard);
  const banner = bannerFor(state);
  return {
    subtitle: dashboard.source === "demo" ? "Preview" : (dashboard.profileName ?? "Today"),
    recoveryText: recovery == null ? "—" : String(recovery),
    showPercent: recovery != null,
    recoveryAria: recovery == null ? "Recovery unavailable" : `Recovery ${recovery} percent`,
    ringPercent: recovery ?? 0,
    zone: dashboard.recoveryZone,
    caption: "Recovery",
    showCalibrating: dashboard.calibrating,
    strainText: formatStrain(dashboard.strain),
    strainPercent: strainPercent(dashboard.strain),
    sleepPerformanceText: formatPercent(dashboard.sleepPerformance),
    sleepDurationText: sleepSub(formatSleepDuration(dashboard.sleepDurationMs), formatSleepEnded(dashboard.sleepEnd).day),
    hrvText: formatWhole(dashboard.hrvMs),
    hrvUnit: "ms",
    rhrText: formatWhole(dashboard.restingHeartRate),
    rhrUnit: "bpm",
    respiratoryText: formatRespiratory(dashboard.respiratoryRate),
    caloriesText: formatWhole(dashboard.calories),
    sleepRingPercent: boundedPercent(dashboard.sleepPerformance),
    thirdLabel: third.label,
    thirdText: third.text,
    thirdUnit: third.unit,
    updatedLabel: state.busy
      ? "Updating…"
      : joinUpdated(formatUpdated(dashboard.updatedAt, now), formatSleepEnded(dashboard.sleepEnd).label),
    banner: banner.banner,
    bannerTone: banner.bannerTone,
    sourceLabel: dashboard.source === "demo" ? "Demo" : dashboard.source === "live" ? "Live" : "Saved",
  };
}
