export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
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
