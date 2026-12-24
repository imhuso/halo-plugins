/**
 * Cross-display window drag identity travels in the *type name* of a private MIME, never as
 * text/plain, so dropping onto another app delivers no text. Type names are readable on
 * dragover/drop across WebViews; only digits are used because WebKit lowercases type names.
 */
export const WINDOW_DRAG_MIME_PREFIX = "application/x-halo-taskbar-window.";
export interface WindowDrag { id: number; sourceDisplayId: number }

export function windowDragType(payload: WindowDrag): string {
  return `${WINDOW_DRAG_MIME_PREFIX}${payload.id}.${payload.sourceDisplayId}`;
}

export function parseWindowDragTypes(types: readonly string[]): WindowDrag | null {
  for (const type of types) {
    const m = new RegExp(`^${WINDOW_DRAG_MIME_PREFIX.replace(/\./g, "\\.")}(\\d+)\\.(\\d+)$`).exec(type);
    if (!m) continue;
    const id = Number(m[1]), sourceDisplayId = Number(m[2]);
    if (Number.isSafeInteger(id) && Number.isSafeInteger(sourceDisplayId)) return { id, sourceDisplayId };
  }
  return null;
}
