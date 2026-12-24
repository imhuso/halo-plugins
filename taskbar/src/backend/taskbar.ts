// 任务栏后端（常驻）逻辑。依赖注入 halo，便于单测用假宿主驱动：
// - 启动即 edgebar.show 打开贴边栏（网页视图 bar），配置变更即 edgebar.update；
// - 订阅 windows.changed，缓存窗口列表供 ⌥N 切卡与搜索；
// - 命令式注册热键（⌥1…⌥9 可按配置开关）；
// - 搜索 provider：窗口按使用频率排序，末尾给出「任务栏设置」入口（打开插件中心本插件配置页）。
// 栏状态（顺序 / 固定 / 抽屉）存 storage「state」，与网页共享；使用频率存「usage」。
import type haloSdk from "halo";
import { barParams, normalizeConfig, PLUGIN } from "../shared/config";
import { buildCards, isPerDisplay, normalizeState, orderKeyFor } from "../shared/model";
import type { Card, Display, TaskbarConfig, WindowInfo } from "../shared/types";
import { registerSelection } from "./selection";

type Halo = typeof haloSdk;

const usageKey = (w: Pick<WindowInfo, "bundleId" | "title">) => w.bundleId + "\u0001" + (w.title || "");
const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** 注册全部钩子并同步调用 halo.run()；返回的 Promise 在启动序列（show → subscribe → list → 热键）结束时完成。 */
export function startTaskbarBackend(halo: Halo): Promise<void> {
  let config: TaskbarConfig = normalizeConfig(null);
  let autoHideOverride: boolean | null = null; // ⌥⇧⌘D 临时切换值（null = 跟随配置），持久化在 storage
  let windows: WindowInfo[] = [];
  let displays: Display[] = [];
  let shown = false;
  registerSelection(halo);

  const effectiveAutoHide = () => (autoHideOverride == null ? config.autoHide : autoHideOverride);

  // 栏网页右键菜单「自动隐藏」勾选用：记录含临时切换在内的实际值
  const publishAutoHide = () => halo.storage.set({ key: "autoHideEffective", value: effectiveAutoHide() }).catch(() => {});

  async function applyBar() {
    try {
      const params = barParams(config, effectiveAutoHide());
      if (shown) await halo.edgebar.update(params);
      else { await halo.edgebar.show(params); shown = true; }
    } catch (e) {
      halo.warn("贴边栏失败：" + message(e));
    }
  }

  async function getStorage<T>(key: string, fallback: T): Promise<T> {
    try {
      const v = (await halo.storage.get({ key })).value;
      return v == null ? fallback : (v as T);
    } catch {
      return fallback;
    }
  }

  async function applyHotkeys() {
    await halo.hotkey.unregister().catch(() => {});
    const reg = (token: string, modifiers: string[], key: string, action: string, params: Record<string, unknown>) =>
      halo.hotkey.register({ token, modifiers, key, action, params }).catch((e) => halo.warn("注册 " + token + " 失败：" + message(e)));
    if (config.nthHotkeys) {
      for (let n = 1; n <= 9; n++) await reg("nth-" + n, ["option"], String(n), "focus-nth", { n });
    }
    await reg("toggle-autohide", ["option", "shift", "command"], "D", "toggle-autohide", {});
  }

  async function refreshWindows() {
    try {
      const res = await halo.windows.list({});
      if (res && Array.isArray(res.windows)) windows = res.windows;
      if (res && Array.isArray(res.displays)) displays = res.displays;
    } catch (e) {
      halo.warn("读取窗口失败：" + message(e));
    }
  }

  // 宿主下发全量窗口与显示器
  halo.on("windows.changed", (p) => {
    if (!p) return;
    const all = p.windows;
    if (Array.isArray(all)) windows = all;
    const ds = p.displays;
    if (Array.isArray(ds)) displays = ds;
  });

  async function bumpUsage(id: number) {
    const usage = await getStorage<Record<string, number>>("usage", {});
    const w = windows.find((x) => x.id === id);
    if (!w) return;
    // 频率按 App + 标题聚合：窗口 id 重开会变
    const k = usageKey(w);
    usage[k] = (usage[k] || 0) + 1;
    await halo.storage.set({ key: "usage", value: usage }).catch(() => {});
  }

  // 点击语义与栏一致：非前台 → focus，已前台 → minimize；App 卡 → 启动
  async function activate(card: Card) {
    if (card.kind === "app") return halo.app.launch({ bundleId: card.bundleId });
    const w = card.window as WindowInfo;
    if (w.focused && !w.minimized && !w.hidden) return halo.windows.minimize({ id: w.id });
    await bumpUsage(w.id);
    return halo.windows.focus({ id: w.id });
  }

  halo.command("focus-nth", async (params) => {
    const n = Math.floor(+(params || {}).n) || 0;
    if (n < 1) return {};
    await refreshWindows();
    const state = normalizeState(await getStorage("state", null));
    // 每屏一栏时按前台窗口所在屏（无前台窗口则主屏）的那条栏计数，顺序键用该屏 uuid
    let displayId: number | null = null;
    let uuid: string | null = null;
    if (isPerDisplay(config.mode, displays.length)) {
      const f = windows.find((w) => w.focused);
      const d = f ? displays.find((x) => x.id === f.displayId) : displays.find((x) => x.isMain);
      if (d) { displayId = d.id; uuid = d.uuid || null; }
      else if (f && f.displayId != null) displayId = f.displayId;
    }
    const card = buildCards(windows, state, { displayId: config.windowScope === "all" ? null : displayId, orderKey: orderKeyFor(displayId != null, uuid), messagingApps: config.messagingApps }).cards[n - 1];
    if (card) await activate(card).catch((e) => halo.warn("切卡失败：" + message(e)));
    return {};
  });

  halo.command("toggle-autohide", async () => {
    autoHideOverride = !effectiveAutoHide();
    await halo.storage.set({ key: "autoHideOverride", value: autoHideOverride }).catch(() => {});
    await applyBar();
    await publishAutoHide();
    return { toast: { style: "info", message: autoHideOverride ? "任务栏：自动隐藏" : "任务栏：常显" } };
  });

  halo.command("focus-window", async (params) => {
    const id = +(params || {}).id;
    await bumpUsage(id);
    const res = await halo.windows.focus({ id }).catch((e) => ({ ok: false, error: message(e) }));
    if (res && res.ok) return {};
    return { toast: { style: "error", message: (res && res.error) || "切换失败" } };
  });

  // 栏网页点击切窗口时上报，用于搜索的频率排序
  halo.command("use-window", async (params) => {
    await bumpUsage(+(params || {}).id);
    return {};
  });

  halo.onQuery(async (raw, { keyword }) => {
    const text = (raw || "").trim().toLowerCase();
    if (!keyword && !text) return [];
    await refreshWindows();
    const usage = await getStorage<Record<string, number>>("usage", {});
    const score = (w: WindowInfo) => usage[usageKey(w)] || 0;
    const list: Array<Record<string, unknown>> = windows
      .filter((w) => !text || (w.title || "").toLowerCase().includes(text) || (w.appName || "").toLowerCase().includes(text))
      .sort((a, b) => score(b) - score(a))
      .slice(0, 30)
      .map((w) => ({
        title: w.title || w.appName,
        subtitle: w.appName + (w.minimized ? " · 已最小化" : w.hidden ? " · 已隐藏" : "") + " · 回车切换",
        icon: "app:" + w.bundleId,
        action: { type: "capability", value: "actions.focus-window", params: { id: w.id } },
        kind: "action",
      }));
    // 宿主框架动作：打开插件中心并定位到本插件的配置页（由 plugin.json config schema 渲染）
    list.push({
      title: "任务栏设置",
      subtitle: "位置 · 显示模式 · 自动隐藏 · 避让窗口 · 大小 · 热键",
      action: { type: "plugin-settings", value: PLUGIN },
      kind: "command",
    });
    return list as never;
  });

  halo.onConfigure(async (params) => {
    const prevNth = config.nthHotkeys;
    const prevAutoHide = config.autoHide;
    config = normalizeConfig(params);
    // 用户在设置里改了自动隐藏 → 以设置为准，清掉热键临时切换
    if (prevAutoHide !== config.autoHide && autoHideOverride != null) {
      autoHideOverride = null;
      await halo.storage.remove({ key: "autoHideOverride" }).catch(() => {});
    }
    await applyBar();
    await publishAutoHide();
    if (prevNth !== config.nthHotkeys) await applyHotkeys();
  });

  const boot = (async () => {
    const stored = await getStorage<unknown>("autoHideOverride", null);
    autoHideOverride = typeof stored === "boolean" ? stored : null;
    await applyBar();
    await publishAutoHide();
    await halo.windows.subscribe({}).catch((e) => halo.warn("订阅窗口失败：" + message(e)));
    await refreshWindows();
    await applyHotkeys();
  })().catch((e) => halo.warn("初始化失败：" + message(e)));

  halo.run();
  return boot;
}
