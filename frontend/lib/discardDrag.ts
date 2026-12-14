import type { TableLayout } from "./tableLayout";

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Central play square minus the bottom hand band (where discards land). */
export function discardTargetRect(g: TableLayout): Rect {
  const x = g.cx - g.L / 2;
  const y = g.cy - g.L / 2;
  const handTop = g.H - g.handBlock;
  const bottom = Math.min(y + g.L, handTop);
  return { x, y, w: g.L, h: Math.max(0, bottom - y) };
}

export function intersectionArea(a: Rect, b: Rect): number {
  const left = Math.max(a.x, b.x);
  const top = Math.max(a.y, b.y);
  const right = Math.min(a.x + a.w, b.x + b.w);
  const bottom = Math.min(a.y + a.h, b.y + b.h);
  if (right <= left || bottom <= top) return 0;
  return (right - left) * (bottom - top);
}

/** Share of the tile's area lying over the discard target (0–1). */
export function tileOverlapFraction(tile: Rect, target: Rect): number {
  const area = tile.w * tile.h;
  if (area <= 0) return 0;
  return intersectionArea(tile, target) / area;
}

export const DISCARD_OVERLAP = 0.5;
export const DRAG_THRESHOLD_PX = 10;