import type { WindowsSnapshot } from "./types";

/** A running app with no window on this bar's screen needs a new window. */
export function needsLocalWindow(bundleId: string, displayId: number | null, snapshot: Pick<WindowsSnapshot, "windows" | "runningApps">): boolean {
  if (displayId == null) return false;
  const windows = snapshot.windows.filter(window => window.bundleId === bundleId);
  const running = windows.length > 0 || snapshot.runningApps.some(app => app.bundleId === bundleId);
  return running && !windows.some(window => window.displayId === displayId);
}
