import { describe, expect, it } from "vitest";
import { barParams, migrateWindowAvoid, normalizeConfig } from "./config";
import { panelHeight } from "./model";

describe("配置归一", () => {
  it("默认值", () => {
    const c = normalizeConfig(undefined);
    expect(c.position).toBe("bottom");
    expect(c.windowAvoid).toBe("maximized");
    expect(c.mode).toBe("auto");
    expect(c.pinnedFolders).toEqual([{ path: "~/Downloads", view: "auto" }]);
  });

  it("windowAvoid 迁移：显式值优先，旧 avoidMaximized=false → overlay，其余 → maximized", () => {
    expect(migrateWindowAvoid({})).toBe("maximized");
    expect(migrateWindowAvoid({ avoidMaximized: true })).toBe("maximized");
    expect(migrateWindowAvoid({ avoidMaximized: false })).toBe("overlay");
    expect(migrateWindowAvoid({ avoidMaximized: false, windowAvoid: "all" })).toBe("all");
    expect(migrateWindowAvoid({ windowAvoid: "bogus", avoidMaximized: false })).toBe("overlay");
    expect(normalizeConfig({ avoidMaximized: false }).windowAvoid).toBe("overlay");
  });

  it("非法值回落默认、数值夹紧", () => {
    const c = normalizeConfig({ position: "top", mode: "x", height: 999, autoHideDelay: -3, showTitles: "no" });
    expect([c.position, c.mode, c.height, c.autoHideDelay, c.showTitles]).toEqual(["bottom", "auto", 120, 0, true]);
    expect(normalizeConfig({ position: "right" }).position).toBe("right");
    expect(normalizeConfig({ pinnedFolders: [] }).pinnedFolders).toEqual([]);
  });
});

describe("贴边栏参数", () => {
  it("edge / windowAvoid 下发，不再带旧宿主的 avoidMaximized", () => {
    const p = barParams(normalizeConfig({ position: "left", windowAvoid: "overlay" }), true);
    expect(p).toMatchObject({ view: "bar", edge: "left", windowAvoid: "overlay", autoHide: true, height: panelHeight(54) });
    expect(barParams(normalizeConfig({ windowAvoid: "all" }), false)).not.toHaveProperty("avoidMaximized");
  });

  it("固定屏才带 pinnedDisplayUUID", () => {
    expect(barParams(normalizeConfig({ mode: "pinned", pinnedDisplayUUID: "U" }), false).pinnedDisplayUUID).toBe("U");
    expect(barParams(normalizeConfig({ mode: "auto", pinnedDisplayUUID: "U" }), false).pinnedDisplayUUID).toBeUndefined();
  });
});
