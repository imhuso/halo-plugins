import { describe, expect, it } from "vitest";
import { applyStat, fileSlots, hitTest, mergeStash, normalizeFilesConfig, relTime, sortItems } from "./files";

describe("文件区纯函数", () => {
  it("hitTest 外扩命中、缝隙取最近中心", () => {
    const targets = [
      { id: "f:~/Downloads", rect: { left: 0, top: 0, width: 40, height: 40 } },
      { id: "stash", rect: { left: 46, top: 0, width: 40, height: 40 } },
      { id: "trash", rect: { left: 92, top: 0, width: 40, height: 40 } },
    ];
    expect(hitTest(targets, 20, 20)!.id).toBe("f:~/Downloads");
    expect(hitTest(targets, 66, 20)!.id).toBe("stash");
    expect(hitTest(targets, 112, 20)!.id).toBe("trash");
    expect(hitTest(targets, 300, 20)).toBeNull();
    expect(hitTest(targets, 43, 20)!.id).toBe("f:~/Downloads");
  });

  it("中转站去重追加与失效标记", () => {
    let m = mergeStash([], ["/a/x.txt", "/a/x.txt", "/b/y.png", ""]);
    expect(m.added).toEqual(["/a/x.txt", "/b/y.png"]);
    m = mergeStash(m.list, ["/b/y.png", "/c/z"]);
    expect(m.added).toEqual(["/c/z"]);
    expect(m.list).toHaveLength(3);
    expect(applyStat(m.list, [{ path: "/a/x.txt", exists: false }])).toBe(true);
    expect(m.list[0].exists).toBe(false);
    expect(applyStat(m.list, [{ path: "/a/x.txt", exists: false }])).toBe(false);
  });

  it("配置归一与项顺序", () => {
    const c = normalizeFilesConfig({});
    expect(c.pinnedFolders).toEqual([{ path: "~/Downloads", view: "auto" }]);
    expect([c.showShelf, c.showTrash]).toEqual([true, true]);
    expect(normalizeFilesConfig({ showTrash: false }).showTrash).toBe(false);
    expect(fileSlots(c).map((s) => s.key)).toEqual(["f:~/Downloads", "stash", "trash"]);
    expect(fileSlots({ ...c, showShelf: false, showTrash: false }).map((s) => s.key)).toEqual(["f:~/Downloads"]);
  });

  it("排序过滤隐藏 / 不存在项，相对日期", () => {
    const items = sortItems([
      { path: "/a", name: "a", exists: true, modified: 1 },
      { path: "/.b", name: ".b", exists: true, modified: 9 },
      { path: "/c", name: "c", exists: true, modified: 5 },
      { path: "/d", name: "d", exists: false, modified: 7 },
    ]);
    expect(items.map((i) => i.name)).toEqual(["c", "a"]);
    const now = new Date(2026, 9, 26, 12);
    expect(relTime(+new Date(2026, 9, 26, 8), now)).toBe("今天");
    expect(relTime(+new Date(2026, 9, 25, 8), now)).toBe("昨天");
    expect(relTime(undefined, now)).toBe("");
  });
});
