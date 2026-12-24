import { describe, expect, it } from "vitest";
import {
  buildCards, clampToSegment, displayTitle, fitLabels, foldersAdd, foldersRemove, foldersSetView, iconTier, isAway,
  fitLane, isPerDisplay, isVertical, layoutLane, layoutStrip, mergeOrder, metrics, morphPairs, normalizeFolders, normalizeState,
  orderKeyFor, panelHeight, reorder, routeFileDrop, saveOrder,
} from "./model";
import { editorA, editorB, hidden, mini, notes, otherSpace, reader, w } from "../test/fixtures";
import type { Card, WindowInfo } from "./types";

const windows = [reader, editorA, editorB, notes, otherSpace, mini, hidden];
const keysOf = (r: { cards: Card[] }) => r.cards.map((c) => c.key).join(",");

describe("buildCards：排卡", () => {
  it("固定 App 在前、相对顺序保留，分两段", () => {
    const { cards } = buildCards(windows, { orders: { "*": ["w:3", "w:1", "w:2", "w:4"] }, pins: ["com.apple.Notes", "com.example.Reader"], drawer: [] });
    const keys = cards.map((c) => c.key);
    expect(keys.slice(0, 2)).toEqual(["w:4", "w:1"]);
    expect(keys.slice(2).every((k) => !cards.find((c) => c.key === k)!.pinned)).toBe(true);
    expect(cards[0].zone).toBe("single");
    expect(cards[cards.length - 1].zone).toBe("multi");
  });

  it("单窗口 App 为图标卡，多窗口 App 为标题卡", () => {
    const { cards } = buildCards(windows, { pins: [], drawer: [] });
    expect(cards.find((c) => c.key === "w:1")!.compact).toBe(true);
    expect(cards.find((c) => c.key === "w:2")!.compact).toBe(false);
    expect(cards.find((c) => c.key === "w:3")!.compact).toBe(false);
  });

  it("沿用保存顺序", () => {
    const keys = buildCards(windows, { orders: { "*": ["w:7", "w:4", "w:1"] }, pins: [], drawer: [] }).cards.map((c) => c.key);
    expect(keys.slice(0, 3)).toEqual(["w:7", "w:4", "w:1"]);
  });

  it("旧版单条 order 迁移为共享键两段", () => {
    const st = normalizeState({ order: ["w:7", "w:4"], pins: [], drawer: [] });
    expect(st.orders["*"]).toEqual({ single: ["w:7", "w:4"], multi: ["w:7", "w:4"] });
    expect(buildCards(windows, { order: ["w:7", "w:4"] }).cards.map((c) => c.key).slice(0, 2)).toEqual(["w:7", "w:4"]);
  });

  it("同 App 卡相邻且多窗口组在右段末尾", () => {
    const keys = buildCards(windows, { orders: { "*": ["w:2", "w:1", "w:4", "w:3"] }, pins: [], drawer: [] }).cards.map((c) => c.key);
    expect(Math.abs(keys.indexOf("w:2") - keys.indexOf("w:3"))).toBe(1);
    expect(keys.indexOf("w:2")).toBe(keys.length - 2);
  });

  it("已知 App 的新窗口排在该 App 卡之后", () => {
    const editorC = w(8, { bundleId: "com.example.Editor", appName: "Editor", title: "C" });
    expect(keysOf(buildCards([reader, editorA, editorB, notes, editorC], { orders: { "*": ["w:2", "w:3", "w:1", "w:4"] }, pins: [], drawer: [] })))
      .toBe("w:1,w:4,w:2,w:3,w:8");
  });

  it("最小化窗口保留原位", () => {
    expect(keysOf(buildCards([reader, { ...mini }, notes], { orders: { "*": ["w:1", "w:6", "w:4"] }, pins: [], drawer: [] }))).toBe("w:1,w:6,w:4");
  });

  it("同 App 多窗口中最小化一窗仍在多窗口组并保留标记", () => {
    const minimized = { ...editorB, minimized: true, onScreen: false };
    const result = buildCards([editorA, minimized], { orders: { "*": ["w:2", "w:3"] }, pins: [], drawer: [] });
    expect(keysOf(result)).toBe("w:2,w:3");
    expect(result.cards.map(c => c.zone)).toEqual(["multi", "multi"]);
    expect(isAway(result.cards[1]!.window!)).toBe(true);
  });

  it("宿主保留的离屏/非前台同 App 窗口不被过滤，卡数稳定", () => {
    const away = { ...editorB, onScreen: false, spaceCurrent: false, focused: false };
    const before = buildCards([editorA, editorB], { orders: { "*": ["w:2", "w:3"] }, pins: [], drawer: [] });
    const after = buildCards([editorA, away], { orders: { "*": ["w:2", "w:3"] }, pins: [], drawer: [] });
    expect(keysOf(after)).toBe(keysOf(before));
    expect(after.cards.map(c => c.zone)).toEqual(["multi", "multi"]);
  });

  it("原生标签页按窗口合并：一窗一卡，代表取选中标签，卡片身份随组不随标签", () => {
    const tab = (id: number, selected: boolean) => ({ ...editorA, id, title: "t" + id, tabGroup: 2, tabSelected: selected, onScreen: selected });
    const first = buildCards([tab(2, false), tab(3, true), tab(4, false)], { pins: [], drawer: [] });
    expect(keysOf(first)).toBe("w:2");
    expect(first.cards[0]!.window!.id).toBe(3);
    expect(first.cards[0]!.window!.tabs!.map(t => t.id)).toEqual([2, 3, 4]);
    expect(first.cards[0]!.zone).toBe("single");
    const switched = buildCards([tab(2, true), tab(3, false), tab(4, false)], { pins: [], drawer: [] });
    expect(keysOf(switched)).toBe("w:2");
    expect(switched.cards[0]!.window!.id).toBe(2);
  });

  it("每屏一栏：只列本屏窗口，顺序按屏 uuid", () => {
    const ids = buildCards(windows, { pins: [], drawer: [] }, { displayId: "main" }).cards.map((c) => c.window && c.window.id);
    expect(ids).not.toContain(5);
    expect(ids).toEqual(expect.arrayContaining([1, 2]));
    const state = { orders: { "*": ["w:1", "w:4"], "UUID-A": ["w:4", "w:1"] }, pins: [], drawer: [] };
    expect(buildCards(windows, state, { displayId: "main", orderKey: "UUID-A" }).cards[0].key).toBe("w:4");
    expect(buildCards(windows, state, { displayId: "main" }).cards[0].key).toBe("w:1");
  });

  it("orderKeyFor / isPerDisplay / isAway", () => {
    expect(orderKeyFor(true, "UUID-A")).toBe("UUID-A");
    expect(orderKeyFor(false, "UUID-A")).toBe("*");
    expect(orderKeyFor(true, null)).toBe("*");
    expect([isPerDisplay("auto", 2), isPerDisplay("auto", 1), isPerDisplay("perDisplay", 1), isPerDisplay("pointer", 3)]).toEqual([true, false, true, false]);
    expect([isAway(mini), isAway(hidden), isAway(otherSpace)]).toEqual([true, true, false]);
  });

  it("无窗口的固定 App 为启动卡、仍在最前", () => {
    const c = buildCards(windows, { pins: ["com.example.Ghost"], drawer: [] }).cards[0];
    expect([c.kind, c.key, c.compact]).toEqual(["app", "a:com.example.Ghost", true]);
  });

  it("抽屉里的 App 离开任务条", () => {
    const { cards, drawer } = buildCards(windows, { pins: [], drawer: ["com.example.Editor"] });
    expect(cards.some((c) => c.bundleId === "com.example.Editor")).toBe(false);
    expect(drawer[0].windows).toHaveLength(2);
  });
});

describe("固定 App 形态（对齐原生 Dock）", () => {
  const T = "com.apple.Terminal";
  const st = { pins: [T, "com.example.Reader"], orders: {}, drawer: [] };
  const t1 = w(40, { bundleId: T, appName: "Terminal" });
  const t2 = w(41, { bundleId: T, appName: "Terminal" });
  const term = (r: { cards: Card[] }) => r.cards.find((c) => c.bundleId === T)!;

  it("0 窗口：App 卡，运行点 / 启动中来自宿主或本地", () => {
    const t0 = term(buildCards([], st, {}));
    expect([t0.kind, t0.key, t0.running, t0.launching]).toEqual(["app", "a:" + T, false, false]);
    expect(term(buildCards([], st, { running: [{ bundleId: T }] })).running).toBe(true);
    expect(term(buildCards([], st, { running: [{ bundleId: T, launching: true }] })).launching).toBe(true);
    expect(term(buildCards([], st, { launching: new Set([T]) })).launching).toBe(true);
  });

  it("1 窗口：固定位就是那张紧凑窗口卡", () => {
    const r = buildCards([t1], st, {});
    expect(keysOf(r)).toBe("w:40,a:com.example.Reader");
    expect([r.cards[0].compact, r.cards[0].pinned, r.cards[0].launching]).toEqual([true, true, false]);
  });

  it("多窗口移到右段，回到 1 窗口回原固定位", () => {
    let r = buildCards([t1, t2], st, {});
    expect(keysOf(r)).toBe("a:com.example.Reader,w:40,w:41");
    expect(r.cards.slice(1).every((c) => !c.compact && c.zone === "multi")).toBe(true);
    r = buildCards([t2], st, {});
    expect(keysOf(r)).toBe("w:41,a:com.example.Reader");
    expect(r.cards[0].zone).toBe("single");
    expect(buildCards([], st, {}).cards[0].key).toBe("a:" + T);
  });

  it("未固定：单窗口不拆，多窗口才拆", () => {
    const n1 = w(50, { bundleId: "com.x.Notes", appName: "Notes" });
    const n2 = w(51, { bundleId: "com.x.Notes", appName: "Notes" });
    const live = buildCards([n1], st, {}).cards.filter((c) => !c.pinned);
    expect(live).toHaveLength(1);
    expect([live[0].compact, live[0].kind, live[0].zone]).toEqual([true, "window", "single"]);
    const live2 = buildCards([n1, n2], st, {}).cards.filter((c) => !c.pinned);
    expect(live2).toHaveLength(2);
    expect(live2.every((c) => !c.compact && c.zone === "multi")).toBe(true);
  });

  it("顺序持久化与 pins 次序", () => {
    const n1 = w(50, { bundleId: "com.x.Notes", appName: "Notes" });
    const n2 = w(51, { bundleId: "com.x.Notes", appName: "Notes" });
    const saved = { pins: [], orders: { "*": ["w:51", "w:50"] }, drawer: [] };
    const r = buildCards([n1, n2, reader], saved, {});
    expect(keysOf(r)).toBe("w:1,w:51,w:50");
    const merged = mergeOrder(saved.orders["*"], r.cards.map((c) => c.key));
    expect(keysOf(buildCards([n1, n2, reader], { pins: [], orders: { "*": merged }, drawer: [] }, {}))).toBe(keysOf(r));
    expect(keysOf(buildCards([], { pins: ["com.example.Reader", T], orders: {}, drawer: [] }, {}))).toBe("a:com.example.Reader,a:" + T);
  });

  it("原地形变配对", () => {
    expect(morphPairs([{ key: "a:" + T, bundleId: T }], [{ key: "w:40", bundleId: T }]).get("a:" + T)).toBe("w:40");
    expect(morphPairs([{ key: "w:40", bundleId: T }], [{ key: "a:" + T, bundleId: T }]).get("w:40")).toBe("a:" + T);
    expect(morphPairs([{ key: "w:40", bundleId: T }], [{ key: "w:40", bundleId: T }, { key: "w:41", bundleId: T }]).size).toBe(0);
  });
});

describe("两段顺序", () => {
  const A1 = w(60, { bundleId: "a.A" }), A2 = w(61, { bundleId: "a.A" });
  const B1 = w(62, { bundleId: "b.B" }), B2 = w(63, { bundleId: "b.B" }), B3 = w(64, { bundleId: "b.B" });
  const S1 = w(65, { bundleId: "s.S" }), S2 = w(66, { bundleId: "s.T" });
  const all2 = [A1, B1, S1, A2, B2, S2, B3];

  it("单窗口在左、多窗口在右，段界有分隔线", () => {
    const rr = buildCards(all2, { pins: ["s.T"], orders: {}, drawer: [] }, {});
    expect(keysOf(rr)).toBe("w:66,w:65,w:60,w:61,w:62,w:63,w:64");
    expect(rr.cards.map((c) => c.zone).join()).toBe("single,single,multi,multi,multi,multi,multi");
    const lay = layoutStrip(rr.cards.map((c) => ({ key: c.key, compact: c.compact, zone: c.zone, natural: 40 })), metrics(54), 4000);
    expect(lay.dividerX).not.toBeNull();
    expect(lay.dividerX!).toBeGreaterThan(lay.items[1].x);
    expect(lay.dividerX!).toBeLessThan(lay.items[2].x);
  });

  it("组间按保存顺序、组内按保存再按首次出现", () => {
    const rr = buildCards(all2, { pins: [], orders: { "*": { single: [], multi: ["app:b.B", "w:64", "app:a.A"] } }, drawer: [] }, {});
    expect(rr.cards.map((c) => c.key).slice(2).join()).toBe("w:64,w:62,w:63,w:60,w:61");
  });

  it("1→2→1 窗口往返回到左段原位", () => {
    const X = w(70, { bundleId: "x.X" }), Y = w(71, { bundleId: "y.Y" }), Z = w(72, { bundleId: "z.Z" });
    let state = saveOrder({ pins: [], orders: {}, drawer: [] }, "*",
      buildCards([X, Y, Z], { pins: [], orders: { "*": { single: ["app:z.Z", "app:x.X", "app:y.Y"], multi: [] } }, drawer: [] }, {}).cards);
    expect(keysOf(buildCards([X, Y, Z], state, {}))).toBe("w:72,w:70,w:71");
    const X2 = w(73, { bundleId: "x.X" });
    const rr = buildCards([X, Y, Z, X2], state, {});
    expect(keysOf(rr)).toBe("w:72,w:71,w:70,w:73");
    state = saveOrder(state, "*", rr.cards);
    expect(keysOf(buildCards([Y, Z, X2], state, {}))).toBe("w:72,w:73,w:71");
  });

  it("固定 App 在左段按 pins 顺序、在未固定之前", () => {
    const X = w(70, { bundleId: "x.X" }), Y = w(71, { bundleId: "y.Y" });
    expect(keysOf(buildCards([X, Y], { pins: ["q.Q", "y.Y", "p.P"], orders: {}, drawer: [] }, {}))).toBe("a:q.Q,w:71,a:p.P,w:70");
  });

  it("段内拖放夹到原段；旧版扁平顺序迁移为两段同序", () => {
    const zoneOf = (k: string) => (k.startsWith("m") ? "multi" : "single");
    expect(clampToSegment(["s1", "s2", "m1", "m2"], zoneOf, "s1", 3)).toBe(1);
    expect(clampToSegment(["s1", "s2", "m1", "m2"], zoneOf, "m2", 0)).toBe(2);
    expect(clampToSegment(["s1", "m1"], zoneOf, "m1", 0)).toBe(1);
    expect(normalizeState({ orders: { "*": ["w:1", "w:2"] } }).orders["*"]).toEqual({ single: ["w:1", "w:2"], multi: ["w:1", "w:2"] });
  });
});

describe("合并 / 拖拽重排", () => {
  it("mergeOrder 保留其它屏的键", () => {
    expect(mergeOrder(["w:5", "w:1", "w:9"], ["w:1", "w:2"], ["w:1", "w:2", "w:5", "w:9"]).join()).toBe("w:1,w:2,w:5,w:9");
  });
  it("reorder 同 App 卡整组搬动", () => {
    const app = (k: string) => k[0];
    expect(reorder(["a1", "b1", "c1"], app, "c1", 0).join()).toBe("c1,a1,b1");
    expect(reorder(["a1", "a2", "b1", "c1"], app, "a1", 3).join()).toBe("b1,c1,a1,a2");
    expect(reorder(["a1", "a2", "b1"], app, "a2", 0).join()).toBe("a2,a1,b1");
  });
});

describe("布局与尺寸", () => {
  const m54 = metrics(54);
  const items = Array.from({ length: 8 }, (_, i) => ({ key: "k" + i, compact: false, zone: "live", natural: 200 }));

  it("fitLabels 注水压缩", () => {
    expect(fitLabels([140, 140, 50], 200, 28)).toEqual({ fits: true, cap: 75 });
    expect(fitLabels([140, 140], 20, 28)).toEqual({ fits: false, cap: 28 });
  });

  it("标题先压缩再滚动", () => {
    const wide = layoutStrip(items, m54, 4000);
    expect(wide.items.every((x) => x.labelW === 140)).toBe(true);
    expect(wide.scroll).toBe(false);
    const narrow = layoutStrip(items, m54, 1000);
    expect(narrow.width).toBeLessThanOrEqual(1000);
    expect(narrow.scroll).toBe(false);
    expect(narrow.items[0].labelW).toBeLessThan(140);
    const tiny = layoutStrip(items, m54, 300);
    expect([tiny.scroll, tiny.width]).toEqual([true, 300]);
    expect(tiny.contentW).toBeGreaterThan(300);
    expect(layoutStrip(items.map((x) => ({ ...x, natural: 30 })), m54, 900).items.every((x) => x.labelW === 30)).toBe(true);
  });

  it("卡片过多时逐级降级：压缩标题 → 图标 → 同 App 合组 → 滚动", () => {
    const win = (id: number, bundleId: string): WindowInfo => ({ id, bundleId, appName: bundleId, title: "窗口标题很长很长" + id, onScreen: true });
    const ws = [win(1, "a"), win(2, "a"), win(3, "a"), win(4, "b"), win(5, "b"), win(6, "c")];
    const { cards } = buildCards(ws, { pins: [], drawer: [] });
    const fitAt = (w: number) => fitLane(cards, m54, w, "bottom", true, () => 120);
    expect(fitAt(4000).tier).toBe("titled");
    const icons = fitAt(320);
    expect(icons.tier).toBe("icons");
    expect(icons.cards.every(c => c.compact)).toBe(true);
    const grouped = fitAt(200);
    expect(grouped.tier).toBe("grouped");
    expect(grouped.cards.map(c => c.key).sort()).toEqual(["g:a", "g:b", "w:6"]);
    expect(grouped.cards.find(c => c.key === "g:a")!.windows!.map(w => w.id)).toEqual([1, 2, 3]);
    expect(fitAt(60).tier).toBe("scroll");
    // 回差：刚好放得下更宽松的档时，若上一次是更紧的档则保持不动，避免临界抖动
    const iconsW = fitLane(cards, m54, 4000, "bottom", false, () => 0).layout.contentW;
    expect(fitLane(cards, m54, iconsW, "bottom", false, () => 0, "grouped").tier).toBe("grouped");
    expect(fitLane(cards, m54, iconsW + 40, "bottom", false, () => 0, "grouped").tier).toBe("icons");
  });

  it("段界分隔线占位 = 2×gap + dividerW", () => {
    const mixed = layoutStrip([{ key: "p", compact: true, zone: "pinned" }, { key: "q", compact: true, zone: "live" }], m54, 1000);
    expect(mixed.dividerX).not.toBeNull();
    expect(mixed.items[1].x - (mixed.items[0].x + mixed.items[0].w)).toBe(m54.gap * 2 + m54.dividerW);
  });

  it("metrics 随栏厚缩放，54 = 原生", () => {
    const a = metrics(54), b = metrics(108), c = metrics(10);
    expect([a.chipW, a.radius, a.pillH, a.font, a.gap]).toEqual([40, 16, 34, 12, 2]);
    expect([b.chipW, b.radius, b.font, b.labelMax]).toEqual([80, 32, 24, 280]);
    expect([c.h, c.font]).toEqual([32, 10]);
    expect(panelHeight(54)).toBe(54 + a.bottomGap);
  });

  it("Retina 图标档位与标题清理", () => {
    expect([iconTier(40, 2), iconTier(22, 1), iconTier(48, 2), iconTier(200, 2)]).toEqual([128, 32, 128, 256]);
    expect(displayTitle("Document - Example Editor", "Example Editor")).toBe("Document");
    expect(displayTitle("", "Notes")).toBe("Notes");
    expect(displayTitle("Example Editor", "Example Editor")).toBe("Example Editor");
  });
});

describe("位置：竖排（左 / 右边）", () => {
  const m = metrics(54);
  const items = [
    { key: "a", compact: true, zone: "single", natural: 0 },
    { key: "b", compact: false, zone: "multi", natural: 120 },
    { key: "c", compact: false, zone: "multi", natural: 120 },
  ];

  it("isVertical 只对左右边为真", () => {
    expect([isVertical("bottom"), isVertical("left"), isVertical("right"), isVertical(undefined)]).toEqual([false, true, true, false]);
  });

  it("左右边一律图标卡，沿 y 主轴排列，段界分隔线保留", () => {
    for (const edge of ["left", "right"] as const) {
      const lay = layoutLane(items, m, 1000, edge);
      expect(lay.items.every((x) => x.w === m.chipW && x.labelW === 0)).toBe(true);
      expect(lay.items[0].x).toBe(m.pad);
      expect(lay.dividerX).not.toBeNull();
      expect(lay.items[1].x - (lay.items[0].x + m.chipW)).toBe(2 * m.gap + m.dividerW);
      expect(lay.contentW).toBe(2 * m.pad + 3 * m.chipW + 3 * m.gap + m.dividerW);
      expect(lay.scroll).toBe(false);
    }
  });

  it("底边沿用横排标题卡", () => {
    const lay = layoutLane(items, m, 1000, "bottom");
    expect(lay.items[1].labelW).toBe(120);
  });

  it("竖排超出可用高度时滚动", () => {
    const many = Array.from({ length: 30 }, (_, i) => ({ key: "k" + i, compact: false, zone: "multi", natural: 100 }));
    const lay = layoutLane(many, m, 400, "left");
    expect([lay.scroll, lay.width]).toEqual([true, 400]);
    expect(lay.contentW).toBeGreaterThan(400);
  });
});

describe("文件区落区与固定文件夹", () => {
  it("routeFileDrop 取中心最近、拒收区跳过", () => {
    const zones = [{ kind: "card", id: "a", x: 0, w: 40 }, { kind: "card", id: "b", x: 42, w: 40 }, { kind: "trash", id: "t", x: 200, w: 40, accepts: false }];
    expect(routeFileDrop(60, zones, 1)!.id).toBe("b");
    expect(routeFileDrop(40.5, zones, 1)!.id).toBe("a");
    expect(routeFileDrop(210, zones, 1)).toBeNull();
  });

  it("固定文件夹增删 / 视图 / 归一", () => {
    expect(foldersAdd([{ path: "~/Downloads", view: "auto" }], "/x")).toEqual([{ path: "~/Downloads", view: "auto" }, { path: "/x", view: "auto" }]);
    expect(foldersAdd([{ path: "/x", view: "grid" }], "/x")).toHaveLength(1);
    expect(foldersRemove([{ path: "/x", view: "auto" }, { path: "/y", view: "auto" }], "/x").map((f) => f.path)).toEqual(["/y"]);
    expect(foldersSetView([{ path: "/x", view: "auto" }], "/x", "list")[0].view).toBe("list");
    expect(foldersSetView([{ path: "/x", view: "auto" }], "/x", "bogus")[0].view).toBe("auto");
    expect([normalizeFolders(null).length, normalizeFolders([]).length, normalizeFolders([{ path: "/a" }, { path: "/a" }, { view: "grid" }]).length]).toEqual([1, 0, 1]);
  });
});
