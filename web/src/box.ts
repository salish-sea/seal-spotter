import type { Box } from "./types.ts";

export type Handle = "move" | "nw" | "ne" | "sw" | "se";

const MIN = 0.04;
const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));

export const START: Box = { left: 0.2, top: 0.2, right: 0.8, bottom: 0.8 };

/** The box after dragging one handle by (dx, dy), kept inside the photo and never inside out. */
export function drag(box: Box, handle: Handle, dx: number, dy: number): Box {
  if (handle === "move") {
    const x = clamp(dx, -box.left, 1 - box.right);
    const y = clamp(dy, -box.top, 1 - box.bottom);
    return { left: box.left + x, right: box.right + x, top: box.top + y, bottom: box.bottom + y };
  }
  const next = { ...box };
  if (handle.includes("w")) next.left = clamp(box.left + dx, 0, box.right - MIN);
  if (handle.includes("e")) next.right = clamp(box.right + dx, box.left + MIN, 1);
  if (handle.includes("n")) next.top = clamp(box.top + dy, 0, box.bottom - MIN);
  if (handle.includes("s")) next.bottom = clamp(box.bottom + dy, box.top + MIN, 1);
  return next;
}

/** A box drawn from one corner to the opposite one, in any direction. */
export function between(x0: number, y0: number, x1: number, y1: number): Box {
  const [left, right] = [clamp(Math.min(x0, x1), 0, 1), clamp(Math.max(x0, x1), 0, 1)];
  const [top, bottom] = [clamp(Math.min(y0, y1), 0, 1), clamp(Math.max(y0, y1), 0, 1)];
  return { left, top, right, bottom };
}

export const bigEnough = (box: Box) => box.right - box.left >= MIN && box.bottom - box.top >= MIN;
