import type { HaloWeb } from "../../../.halo/app/sdk/web/halo";
import { activationLog } from "./activationLog";

/** Launch Services creates a fresh instance without synthesizing keyboard input.
 * Only windows absent from the pre-launch snapshot may be moved. */
export async function newWindowOnDisplay(host: HaloWeb, bundleId: string, displayId: number | null,
  pause: () => Promise<void> = () => new Promise(resolve => setTimeout(resolve, 200)),
): Promise<void> {
  activationLog(host, "new-window.begin", { bundleId, displayId });
  if (displayId == null) throw new Error("无法确定任务栏所在显示器");
  const before = await host.windows.list({});
  if (!before.displays.some(display => display.id === displayId)) throw new Error("目标显示器已断开");
  const ids = new Set(before.windows.map(window => window.id));
  activationLog(host, "launch.request", { bundleId, displayId, newInstance: true, beforeIds: [...ids] });
  const launched = await host.app.launch({ bundleId, newInstance: true });
  activationLog(host, "launch.result", { bundleId, displayId, result: launched });
  if (!launched.ok) throw new Error("应用启动失败");
  for (let attempt = 0; attempt < 40; attempt++) {
    const snapshot = await host.windows.list({});
    const created = snapshot.windows.find(window => window.bundleId === bundleId && !ids.has(window.id));
    if (created || attempt === 0 || attempt === 39) activationLog(host, "new-window.diff", { bundleId, displayId, attempt, windows: snapshot.windows.filter(window => window.bundleId === bundleId).map(window => ({ id: window.id, pid: window.pid, displayId: window.displayId, isNew: !ids.has(window.id) })) });
    if (created) {
      const moved = await host.windows.moveToDisplay({ id: created.id, displayId });
      activationLog(host, "move.result", { bundleId, displayId, id: created.id, result: moved });
      if (!moved.ok) throw new Error(moved.error || "新窗口移动失败");
      const focused = await host.windows.focus({ id: created.id });
      activationLog(host, "focus.result", { bundleId, displayId, id: created.id, result: focused });
      if (!focused.ok) throw new Error(focused.error || "新窗口聚焦失败");
      return;
    }
    await pause();
  }
  throw new Error("应用未创建可管理的新窗口（可能不支持独立实例），未移动已有窗口");
}
