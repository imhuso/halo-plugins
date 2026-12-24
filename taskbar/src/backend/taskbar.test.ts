import { beforeAll, describe, expect, it } from "vitest";
import type haloSdk from "halo";
import { PLUGIN } from "../shared/config";
import { panelHeight } from "../shared/model";
import { editorA, editorB, notes, reader } from "../test/fixtures";
import { startTaskbarBackend } from "./taskbar";

type Args = Record<string, unknown>;
type Call = { name: string; args: Args };
type Item = { title: string; action: Args };
type Handlers = {
  configure: (config: Args) => Promise<void>;
  query: (text: string, ctx: { keyword?: string }) => Promise<Item[]>;
  windowsChanged: (payload: Args) => void;
  commands: Record<string, (params?: Args) => Promise<Args>>;
};

const calls: Call[] = [];
const h = { commands: {} } as Handlers;
const store: Args = {
  state: { orders: { "*": ["w:1"] }, pins: [], drawer: [] },
  usage: { "com.example.Editor\u0001A": 4 },
};
const displays = [{ id: 1, uuid: "UUID-MAIN", isMain: true }, { id: 2, uuid: "UUID-EXT", isMain: false }];
const defaultList = { windows: [reader, editorA, editorB], displays };
let listResult: Args = defaultList;

const rec = (name: string, result?: (args: Args) => unknown) => async (args: Args = {}) => {
  calls.push({ name, args });
  return result ? result(args) : { ok: true };
};
const key = (a: Args) => String(a.key);

const fakeHalo = {
  on(ev: string, fn: Handlers["windowsChanged"]) { if (ev === "windows.changed") h.windowsChanged = fn; },
  command(name: string, fn: Handlers["commands"][string]) { h.commands[name] = fn; },
  onQuery(fn: Handlers["query"]) { h.query = fn; },
  onSelection() {},
  onConfigure(fn: Handlers["configure"]) { h.configure = fn; },
  run() { calls.push({ name: "run", args: {} }); },
  warn(m: unknown) { calls.push({ name: "warn", args: { m } }); },
  edgebar: { show: rec("edgebar.show"), update: rec("edgebar.update") },
  hotkey: { register: rec("hotkey.register"), unregister: rec("hotkey.unregister") },
  windows: {
    list: rec("windows.list", () => listResult),
    subscribe: rec("windows.subscribe"),
    focus: rec("windows.focus"),
    minimize: rec("windows.minimize"),
  },
  storage: {
    get: rec("storage.get", (a) => ({ value: store[key(a)] ?? null })),
    set: rec("storage.set", (a) => { store[key(a)] = a.value; return { ok: true }; }),
    remove: rec("storage.remove", (a) => { delete store[key(a)]; return { ok: true }; }),
  },
  app: { launch: rec("app.launch") },
};

const named = (name: string, from = 0) => calls.slice(from).filter((c) => c.name === name).map((c) => c.args);
const lastUpdate = () => named("edgebar.update").slice(-1)[0];

// 测试宿主只实现后端用到的子集；结构与 HaloSDK 对应命名空间一致
beforeAll(() => startTaskbarBackend(fakeHalo as unknown as typeof haloSdk));

describe("后端启动", () => {
  it("run 同步先于 show；show → subscribe → list → 热键", () => {
    const names = calls.map((c) => c.name);
    const at = (n: string) => names.indexOf(n);
    expect(at("run")).toBeGreaterThanOrEqual(0);
    expect(at("run")).toBeLessThan(at("edgebar.show"));
    expect(at("windows.subscribe")).toBeGreaterThan(at("edgebar.show"));
    expect(at("windows.list")).toBeGreaterThan(at("windows.subscribe"));
    expect(at("hotkey.unregister")).toBeGreaterThan(at("windows.list"));
    expect(at("hotkey.register")).toBeGreaterThan(at("hotkey.unregister"));
  });

  it("热键 ⌥1…⌥9 与 ⌥⇧⌘D", () => {
    const regs = named("hotkey.register");
    const nth = regs.filter((a) => String(a.token).startsWith("nth-"));
    expect(nth).toHaveLength(9);
    expect(nth[0]).toMatchObject({ modifiers: ["option"], key: "1", action: "focus-nth", params: { n: 1 } });
    expect(regs.find((a) => a.token === "toggle-autohide")).toMatchObject({ modifiers: ["option", "shift", "command"], key: "D" });
  });

  it("show 参数：auto、面板厚度、bottom、避让最大化（兼容旧参数）", () => {
    expect(named("edgebar.show")[0]).toMatchObject({ mode: "auto", height: panelHeight(54), edge: "bottom", windowAvoid: "maximized" });
    expect(store.autoHideEffective).toBe(false);
  });
});

describe("配置与命令", () => {
  it("固定屏下发 pinnedDisplayUUID", async () => {
    await h.configure({ mode: "pinned", pinnedDisplayUUID: "UUID-EXT" });
    expect(lastUpdate()).toMatchObject({ mode: "pinned", pinnedDisplayUUID: "UUID-EXT" });
    await h.configure({});
  });

  it("旧 avoidMaximized=false 迁移为 overlay；position 下发为 edge", async () => {
    await h.configure({ avoidMaximized: false });
    expect(lastUpdate()).toMatchObject({ windowAvoid: "overlay" });
    await h.configure({ position: "left", windowAvoid: "all" });
    expect(lastUpdate()).toMatchObject({ edge: "left", windowAvoid: "all" });
    await h.configure({});
  });

  it("toggle-autohide 发布实际值并 toast", async () => {
    const res = await h.commands["toggle-autohide"]();
    expect(store.autoHideEffective).toBe(true);
    expect(res).toEqual({ toast: { style: "info", message: "任务栏：自动隐藏" } });
    expect(lastUpdate()).toMatchObject({ autoHide: true });
  });

  it("配置里改自动隐藏会清掉热键临时切换", async () => {
    await h.configure({ autoHide: true });
    expect(store).not.toHaveProperty("autoHideOverride");
    expect(named("storage.remove").some((a) => a.key === "autoHideOverride")).toBe(true);
    await h.configure({});
    expect(store.autoHideEffective).toBe(false);
  });

  it("focus-nth：每屏一栏按前台窗口所在屏与其 uuid 顺序计数", async () => {
    const fa = { ...reader, displayId: 2, focused: true };
    const fb = { ...notes, displayId: 2 };
    const fc = { ...editorA, displayId: 1 };
    h.windowsChanged({ windows: [fa, fb, fc], displays });
    store.state = { orders: { "*": ["w:1", "w:4"], "UUID-EXT": ["w:4", "w:1"] }, pins: [], drawer: [] };
    await h.configure({ mode: "perDisplay", messagingApps: [] });
    listResult = { windows: [fa, fb, fc], displays };
    const before = calls.length;
    await h.commands["focus-nth"]({ n: 1 });
    listResult = defaultList;
    expect(named("windows.focus", before)[0]).toEqual({ id: 4 });
    await h.configure({});
  });

  it("focus-nth 对已前台窗口最小化", async () => {
    await h.configure({ messagingApps: [] });
    listResult = { windows: [{ ...reader, focused: true }], displays: [displays[0]] };
    store.state = { orders: {}, pins: [], drawer: [] };
    const before = calls.length;
    await h.commands["focus-nth"]({ n: 1 });
    listResult = defaultList;
    expect(named("windows.minimize", before)[0]).toEqual({ id: 1 });
  });
});

describe("搜索 provider", () => {
  it("按频率排序，末尾为插件中心设置入口", async () => {
    const results = await h.query("edit", { keyword: "taskbar" });
    expect(results).toHaveLength(3);
    expect(results[0].title).toBe("A");
    expect(results[0].action).toMatchObject({ type: "capability", value: "actions.focus-window" });
    expect(results[results.length - 1]).toMatchObject({ title: "任务栏设置", action: { type: "plugin-settings", value: PLUGIN } });
  });

  it("无关键字且无文本返回空", async () => {
    expect(await h.query("", {})).toEqual([]);
  });
});
