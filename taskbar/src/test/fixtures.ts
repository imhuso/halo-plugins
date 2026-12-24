// 单测夹具：displayId 缺省为字符串 "main"，按原样比较。
import type { WindowInfo } from "../shared/types";

export const w = (id: number, extra: Partial<Omit<WindowInfo, "displayId">> & { bundleId: string; displayId?: number | string }): WindowInfo => ({
  id,
  bundleId: extra.bundleId,
  appName: extra.appName || extra.bundleId,
  title: extra.title || "t" + id,
  displayId: (extra.displayId ?? "main") as number,
  minimized: !!extra.minimized,
  hidden: !!extra.hidden,
  focused: !!extra.focused,
});

export const reader = w(1, { bundleId: "com.example.Reader", appName: "Reader" });
export const editorA = w(2, { bundleId: "com.example.Editor", appName: "Editor", title: "A" });
export const editorB = w(3, { bundleId: "com.example.Editor", appName: "Editor", title: "B" });
export const notes = w(4, { bundleId: "com.apple.Notes", appName: "Notes" });
export const otherSpace = w(5, { bundleId: "com.apple.TextEdit", appName: "TextEdit", displayId: "ext" });
export const mini = w(6, { bundleId: "com.apple.Mail", appName: "Mail", minimized: true });
export const hidden = w(7, { bundleId: "com.apple.Finder", appName: "Finder", hidden: true });
