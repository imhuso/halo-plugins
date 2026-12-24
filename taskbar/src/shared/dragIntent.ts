export interface Rect { left: number; top: number; right: number; bottom: number }
export type DragIntent = "stay" | "unpin";

/** Distance (px) the pointer must leave the bar before release means "unpin" (Dock-like). */
export const UNPIN_DISTANCE = 56;
/** Pointer must come back within this distance to cancel the intent (hysteresis avoids flicker). */
export const UNPIN_CANCEL_DISTANCE = 40;

/** Euclidean distance from a point to the rect; 0 when inside. */
export function distanceOutside(rect: Rect, x: number, y: number): number {
  const dx = Math.max(rect.left - x, 0, x - rect.right);
  const dy = Math.max(rect.top - y, 0, y - rect.bottom);
  return Math.hypot(dx, dy);
}

export function nextIntent(prev: DragIntent, distance: number): DragIntent {
  if (prev === "unpin") return distance <= UNPIN_CANCEL_DISTANCE ? "stay" : "unpin";
  return distance >= UNPIN_DISTANCE ? "unpin" : "stay";
}

/** Only a pinned, non-protected app may be unpinned by dragging out. Running-only windows revert. */
export function shouldUnpinOnRelease(intent: DragIntent, pinned: boolean, protectedApp: boolean): boolean {
  return intent === "unpin" && pinned && !protectedApp;
}
