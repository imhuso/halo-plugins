import { afterEach, describe, expect, it } from "vitest";
import type { ClipboardItem } from "../../shared/types";
import { iconAccent, titleColor } from "./itemVisual";

function withIcon(iconColor: string | null): ClipboardItem {
  return {
    source: iconColor ? { name: "X", bundleId: "x", iconFile: "x.png", iconColor } : null,
  } as ClipboardItem;
}

describe("iconAccent", () => {
  it("无来源色 → null", () => {
    expect(iconAccent(withIcon(null))).toBeNull();
  });
  it("灰阶 / 近黑图标 → null（不染色，修复黑图标标题发灰）", () => {
    expect(iconAccent(withIcon("#3b3b3b"))).toBeNull(); // 近黑图标平均色
    expect(iconAccent(withIcon("#000000"))).toBeNull();
    expect(iconAccent(withIcon("#888888"))).toBeNull(); // 中灰，饱和度 0
    expect(iconAccent(withIcon("#0a0a0a"))).toBeNull(); // 近黑
  });
  it("彩色图标 → { hex, h }，色相落在合理区间", () => {
    const blue = iconAccent(withIcon("#3b7bd4"));
    expect(blue?.hex).toBe("#3b7bd4");
    expect(blue?.h).toBeGreaterThan(190);
    expect(blue?.h).toBeLessThan(230);

    const red = iconAccent(withIcon("#c0392b"));
    expect(red?.h).toBeLessThan(20);
  });
});

describe("titleColor", () => {
  afterEach(() => {
    document.documentElement.className = "";
  });

  it("灰图标 → undefined（回落默认文字色）", () => {
    expect(titleColor(withIcon("#3b3b3b"))).toBeUndefined();
  });

  it("深色主题：彩色图标 → 亮而饱和的 hsl(71% 明度)", () => {
    const style = titleColor(withIcon("#3b7bd4"));
    expect(style?.color).toMatch(/^hsl\(\d+ 62% 71%\)$/);
  });

  it("浅色主题：彩色图标 → 深而饱和的 hsl(34% 明度)", () => {
    document.documentElement.classList.add("scheme-light");
    const style = titleColor(withIcon("#3b7bd4"));
    expect(style?.color).toMatch(/^hsl\(\d+ 58% 34%\)$/);
  });
});
