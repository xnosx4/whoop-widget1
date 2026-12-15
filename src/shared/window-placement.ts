import {
  DASHBOARD_BREAK_HEIGHT,
  DASHBOARD_BREAK_WIDTH,
  DASHBOARD_HEIGHT,
  DASHBOARD_WIDTH,
  LEGACY_DEFAULT_WINDOWS,
} from "./constants";

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export const RESIZE_EDGES = ["n", "s", "e", "w", "ne", "nw", "se", "sw"] as const;
export type ResizeEdge = (typeof RESIZE_EDGES)[number];

export function isResizeEdge(value: string): value is ResizeEdge {
  return (RESIZE_EDGES as readonly string[]).includes(value);
}

export function defaultWindowPosition(
  workArea: Rect,
  windowSize: { width: number; height: number },
  margin = 24,
): { x: number; y: number } {
  return {
    x: Math.round(workArea.x + workArea.width - windowSize.width - margin),
    y: Math.round(workArea.y + workArea.height - windowSize.height - margin),
  };
}

const MIN_SCALE = 0.72;
const MAX_SCALE = 2.2;

export type WindowDensity = "widget" | "dashboard";

/** The lock-screen card while the window is small, and the full dashboard once both sides clear the break. */
export function windowDensity(width: number, height: number): WindowDensity {
  if (!Number.isFinite(width) || !Number.isFinite(height)) return "widget";
  if (width >= DASHBOARD_BREAK_WIDTH && height >= DASHBOARD_BREAK_HEIGHT) return "dashboard";
  return "widget";
}

/**
 * How large the dashboard rings, type, and spacing should be.
 * 1 matches 380×680. The three-ring card sizes itself with the container, so this stays 1 there.
 */
export function windowScale(width: number, height: number): number {
  if (windowDensity(width, height) === "widget") return 1;
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) return 1;
  const scale = Math.min(width / DASHBOARD_WIDTH, height / DASHBOARD_HEIGHT);
  return Math.min(MAX_SCALE, Math.max(MIN_SCALE, scale));
}

/** True when a saved size is one this app used to open at, before the lock-screen card became the default. */
export function isLegacyDefaultWindow(width: number, height: number): boolean {
  return LEGACY_DEFAULT_WINDOWS.some((size) => size.width === width && size.height === height);
}

/**
 * Puts a saved window back on a display. Size is kept when it fits, and pulled
 * in when it would hang off the screen. An off-screen position uses the default corner.
 */
export function restoreWindowRect(
  saved: { x: number | null; y: number | null; width: number | null; height: number | null },
  workAreas: Rect[],
  primary: Rect,
  defaults: { width: number; height: number },
  min: { width: number; height: number },
): Rect {
  const home = (saved.x != null && saved.y != null ? areaContaining(saved.x, saved.y, workAreas) : null) ?? primary;
  const width = clampSize(saved.width ?? defaults.width, min.width, home.width);
  const height = clampSize(saved.height ?? defaults.height, min.height, home.height);
  const fallback = defaultWindowPosition(primary, { width, height });
  const visible = saved.x != null && saved.y != null && positionIsVisible(saved.x, saved.y, workAreas.length ? workAreas : [primary]);
  let x = visible && saved.x != null ? saved.x : fallback.x;
  let y = visible && saved.y != null ? saved.y : fallback.y;
  const target = areaContaining(x, y, workAreas) ?? nearestArea(x, y, workAreas) ?? primary;
  const fittedWidth = Math.min(width, target.width);
  const fittedHeight = Math.min(height, target.height);
  if (x < target.x) x = target.x;
  if (y < target.y) y = target.y;
  if (x + fittedWidth > target.x + target.width) x = target.x + target.width - fittedWidth;
  if (y + fittedHeight > target.y + target.height) y = target.y + target.height - fittedHeight;
  return {
    x: Math.round(x),
    y: Math.round(y),
    width: Math.round(fittedWidth),
    height: Math.round(fittedHeight),
  };
}

/** New bounds while dragging a frameless edge or corner. The opposite edge stays put. */
export function resizeBounds(start: Rect, dx: number, dy: number, edge: ResizeEdge, min: { width: number; height: number }): Rect {
  let { x, y, width, height } = start;
  if (edge.includes("e")) width = start.width + dx;
  if (edge.includes("s")) height = start.height + dy;
  if (edge.includes("w")) {
    width = start.width - dx;
    x = start.x + dx;
  }
  if (edge.includes("n")) {
    height = start.height - dy;
    y = start.y + dy;
  }
  if (width < min.width) {
    if (edge.includes("w")) x = start.x + start.width - min.width;
    width = min.width;
  }
  if (height < min.height) {
    if (edge.includes("n")) y = start.y + start.height - min.height;
    height = min.height;
  }
  return {
    x: Math.round(x),
    y: Math.round(y),
    width: Math.round(width),
    height: Math.round(height),
  };
}

function clampSize(value: number, min: number, max: number): number {
  const upper = Math.max(min, max);
  return Math.min(upper, Math.max(min, value));
}

function areaContaining(x: number, y: number, areas: Rect[]): Rect | null {
  return areas.find((area) => x >= area.x && y >= area.y && x < area.x + area.width && y < area.y + area.height) ?? null;
}

function nearestArea(x: number, y: number, areas: Rect[]): Rect | null {
  let best: Rect | null = null;
  let bestDist = Infinity;
  for (const area of areas) {
    const cx = area.x + area.width / 2;
    const cy = area.y + area.height / 2;
    const dist = (cx - x) ** 2 + (cy - y) ** 2;
    if (dist < bestDist) {
      best = area;
      bestDist = dist;
    }
  }
  return best;
}

/** True when the window's top-left sits mostly inside some display's work area. */
export function positionIsVisible(x: number, y: number, workAreas: Rect[]): boolean {
  return workAreas.some((area) => {
    const minX = area.x - 40;
    const minY = area.y - 40;
    const maxX = area.x + area.width - 80;
    const maxY = area.y + area.height - 80;
    return x >= minX && y >= minY && x <= maxX && y <= maxY;
  });
}
