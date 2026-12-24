import { useOverlayState, overlayOwner } from "./overlayOwner";
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import clsx from "clsx";
import { buildCards, clampToSegment, displayTitle, fitLane, type FitTier, isAway, isPerDisplay, metrics, normalizeState, orderKeyFor, reorder, saveOrder } from "../shared/model";
import { DEFAULT_CONFIG, normalizeConfig } from "../shared/config";
import { cssVars } from "../shared/motion";
import type { Card, TaskbarState, WindowInfo, WindowsSnapshot } from "../shared/types";
import { halo, initialBarContext, run } from "./host";
import { Float } from "./Float";
import { OverlayCtx } from "./OverlayContext";
import { cardTip } from "./cardTipStore";
import { openMenu, menuOpen, type MenuItem, type MenuAnchor } from "./menu";
import { Onboarding } from "./Onboarding";
import { useOverlay } from "./useOverlay";
import { FilesZone } from "./files/FilesZone";
import type { FilesZoneHandle } from "./files/FilesZone";
import { DRAWER_SVG } from "./icons";
import { logLatency } from "./latency";
import { barMenuAnchor, drawerPlace, toEdge } from "./geometry";
import { useBlockGlide, useCardPresence, useCardResize } from "./barMotion";
import { CardTip } from "./CardTip";
import { tipIntent } from "./tipIntent";
import { UnreadBadge } from "./UnreadBadge";
import { useDockBadges } from "./useDockBadges";
import { useWindowDrag } from "./useWindowDrag";
import "./styles.css";
import { superMenu } from "./superMenu";
import { newWindowOnDisplay } from "./newWindow";
import { needsLocalWindow } from "../shared/activation";
import { activationLog } from "./activationLog";

// 悬停气泡走独立 store（CardTip）：hover 不重渲染整棵任务栏。
const setTip = cardTip.set;

// 图标在 decode 完成后才交给视图：挂载时命中缓存同步出图，加载中保持透明占位，失败才显示字母，避免「字母块 → 空白 → 图标」闪烁。
const iconCache = new Map<string, Promise<string>>();
const iconResolved = new Map<string, string>();
function AppIcon({ bundleId, name }: { bundleId: string; name: string }): JSX.Element {
  const [icon, setIcon] = useState(() => ({ bundleId, src: iconResolved.get(bundleId) }));
  // 挂载时尚未缓存的图标，加载完淡入而不是硬切出现。
  const [fresh] = useState(() => !iconResolved.has(bundleId));
  const src = icon.bundleId === bundleId ? icon.src : iconResolved.get(bundleId);
  useEffect(() => {
    if (iconResolved.has(bundleId)) return;
    let active = true;
    let promise = iconCache.get(bundleId);
    if (!promise) {
      promise = halo().app.icon({ bundleId, size: 128 }).then(r => r.src || (r.file ? halo().data(r.file) : ""))
        .then(async value => { if (value) { const image = new Image(); image.src = value; if (typeof image.decode === "function") await image.decode().catch(() => {}); } return value; })
        .catch(() => "")
        .then(value => { iconResolved.set(bundleId, value); return value; });
      iconCache.set(bundleId, promise);
    }
    void promise.then(value => { if (active) setIcon({ bundleId, src: value }); });
    return () => { active = false; };
  }, [bundleId]);
  if (src === undefined) return <span className="icon" />;
  return src ? <img className={clsx("icon", fresh && "fresh")} src={src} alt="" /> : <span className="icon letter">{(name || bundleId.split(".").slice(-1)[0] || "?").slice(0, 1).toUpperCase()}</span>;
}

// 抽屉里未运行的应用拿不到窗口/进程名，模型只能回落 bundleId；这里按 bundleId 向宿主取一次本地化显示名并缓存。
const nameCache = new Map<string, Promise<string>>();
function AppName({ bundleId, name }: { bundleId: string; name: string }): JSX.Element {
  const [resolved, setResolved] = useState<{ bundleId: string; name: string } | null>(null);
  const fallback = name !== bundleId;
  useEffect(() => {
    if (fallback) return;
    let active = true;
    let promise = nameCache.get(bundleId);
    if (!promise) {
      promise = halo().app.resolve({ bundleId }).then(r => r.name || bundleId, () => bundleId);
      nameCache.set(bundleId, promise);
    }
    void promise.then(value => { if (active) setResolved({ bundleId, name: value }); });
    return () => { active = false; };
  }, [bundleId, fallback]);
  return <span className="name">{fallback ? name : resolved?.bundleId === bundleId ? resolved.name : bundleId.split(".").slice(-1)[0]}</span>;
}

// 标题按真实字形测宽（中文约 1em、西文约 0.55em，按字数估会把中文标题压得过短）；按「字号|文本」缓存。
const labelWidths = new Map<string, number>();
let measureCtx: CanvasRenderingContext2D | null | undefined;
function measureLabel(text: string, font: number): number {
  const key = font + "|" + text;
  const hit = labelWidths.get(key);
  if (hit !== undefined) return hit;
  if (measureCtx === undefined) { try { measureCtx = document.createElement("canvas").getContext("2d"); } catch { measureCtx = null; } }
  let width = 0;
  if (measureCtx) { measureCtx.font = `500 ${font}px ui-rounded, -apple-system, BlinkMacSystemFont, system-ui, sans-serif`; width = measureCtx.measureText(text).width; }
  else for (const ch of text) width += (ch.codePointAt(0) || 0) > 0x2e80 ? font : font * .58;
  const value = Math.ceil(width) + 1;
  if (labelWidths.size > 2000) labelWidths.clear();
  labelWidths.set(key, value);
  return value;
}

// 标题宽度去抖：标题（终端、下载进度、浏览器标签）频繁变几个 px，卡宽跟着变会让右侧卡滑动、整栏重新居中。
// 按 12px 档位取整；变宽立即生效，变窄须在上次变宽 1.5s 后才收，避免来回漂移。
const widthMemo = new Map<string, { w: number; at: number }>();
function stableWidth(key: string, width: number): number {
  const q = Math.ceil(width / 12) * 12, now = performance.now(), prev = widthMemo.get(key);
  if (!prev || q >= prev.w || now - prev.at > 1500) { widthMemo.set(key, { w: q, at: q > (prev?.w ?? 0) ? now : prev?.at ?? now }); return q; }
  return prev.w;
}

// 「首卡」渲染键的持有者（bundle → card.key）：同 App 卡数在 1↔多之间迁段时复用节点平滑滑动；
// 多窗口时关掉首卡不把键转交给剩余卡（否则被关卡的节点会瞬间换成别的标题滑过去，像标题闪变）。
const primaryHolder = new Map<string, string>();
function renderKeys(cards: Card[]): string[] {
  const count = new Map<string, number>();
  for (const c of cards) count.set(c.bundleId, (count.get(c.bundleId) || 0) + 1);
  return cards.map(card => {
    const holder = primaryHolder.get(card.bundleId);
    const holderAlive = holder !== undefined && cards.some(c => c.key === holder);
    if (!holderAlive && count.get(card.bundleId) === 1) primaryHolder.set(card.bundleId, card.key);
    return primaryHolder.get(card.bundleId) === card.key ? "primary:" + card.bundleId : card.key;
  });
}
let dividerWasShown = false;

export function App(): JSX.Element {
  const [config, setConfig] = useState(DEFAULT_CONFIG);
  const badges = useDockBadges(config.showBadges);
  const [state, setState] = useState<TaskbarState>(() => normalizeState(null));
  const [snapshot, setSnapshot] = useState<WindowsSnapshot>({ windows: [], displays: [], runningApps: [] });
  const [context, setContext] = useState(initialBarContext);
  const [viewport, setViewport] = useState({ w: innerWidth, h: innerHeight });
  const [menu, setMenu] = useOverlayState<{ items: MenuItem[]; anchor: MenuAnchor; target?: string } | null>("app-menu", null);
  const [drawerOpen, setDrawerOpen] = useOverlayState("drawer", false);
  const [guide, setGuide] = useOverlayState("guide", false);
  // 抽屉内右键菜单是抽屉的子层：局部状态，不顶掉抽屉；抽屉关闭时一并清掉。
  const [drawerMenu, setDrawerMenu] = useState<{ items: MenuItem[]; anchor: MenuAnchor; target: string } | null>(null);
  if (!drawerOpen && drawerMenu) setDrawerMenu(null);
  // 两种菜单状态只记录哪一项的菜单开着（.menu-target 高亮、气泡让位）；菜单本身由宿主原生弹出，关闭后清除。
  const showMenu = (next: { items: MenuItem[]; anchor: MenuAnchor; target?: string }) => {
    setMenu(next);
    void openMenu(next.items, next.anchor).finally(() => { if (overlayOwner.get()?.value === next) setMenu(null); });
  };
  const showDrawerMenu = (next: { items: MenuItem[]; anchor: MenuAnchor; target: string }) => {
    setDrawerMenu(next);
    void openMenu(next.items, next.anchor).finally(() => setDrawerMenu(cur => (cur === next ? null : cur)));
  };
  const launchDrag = useRef("");
  const [dropHot, setDropHot] = useState("");
  const [launching, setLaunching] = useState<string[]>([]);
  const [ready, setReady] = useState(false);
  const dragging = useRef("");
  const files = useRef<FilesZoneHandle>(null);
  const lane = useRef<HTMLDivElement>(null);
  const mutation = useRef(Promise.resolve());
  const edge = config.position;
  const vertical = edge !== "bottom";
  const m = metrics(config.height);
  const invalidate = useOverlay(edge, m.panelHeight, context.displayId, ready);
  const perDisplay = isPerDisplay(config.mode, snapshot.displays.length);
  const orderKey = orderKeyFor(perDisplay, context.displayUUID);
  const { cards: built, drawer, launcher } = buildCards(snapshot.windows, state, { displayId: perDisplay && config.windowScope !== "all" ? context.displayId : null, orderKey, running: snapshot.runningApps, launching, messagingApps: config.messagingApps });
  const fileSlotCount = config.pinnedFolders.length + Number(config.showShelf) + Number(config.showTrash);
  const hasFiles = fileSlotCount > 0;
  // 文件区为空时不渲染其玻璃块（否则留一条约 10px 的空玻璃），主轴预算也不再给它留位。
  const fileLength = hasFiles ? fileSlotCount * (m.chipW + 8) + 16 : 0;
  const [capsuleDrop, setCapsuleDrop] = useState(false);
  const [dragKey, setDragKey] = useState("");
  const [unpinIntent, setUnpinIntent] = useState(false);
  const [tier, setTier] = useState<FitTier | undefined>(undefined);
  const available = (vertical ? viewport.h : viewport.w) - 100 - fileLength;
  const fit = fitLane(built, m, available, edge, config.showTitles,
    c => stableWidth(c.key, measureLabel(displayTitle(c.window?.title, c.appName), m.font) + (c.window?.tabs ? 14 + 7 * String(c.window.tabs.length).length : 0)), tier);
  if (fit.tier !== tier) setTier(fit.tier);
  useEffect(() => { if (tier) logLatency("lane.tier", performance.now(), `${tier} cards=${fit.cards.length} windows=${snapshot.windows.length} available=${Math.round(available)}`); }, [tier]); // eslint-disable-line react-hooks/exhaustive-deps
  const { cards, layout } = fit;
  useWindowDrag(cards, context.displayId, {
    isProtected: card => config.messagingApps.includes(card.bundleId),
    onUnpin: card => mutate(s => ({ ...s, pins: s.pins.filter(b => b !== card.bundleId) })),
    onIntent: setUnpinIntent,
  });
  // 渲染 key：同 App 的首张卡沿用 primary 键，1↔多迁段时节点复用并滑动。
  // DOM 按 key 稳定排序、视觉位置只由 transform 决定：视图框架不会 insertBefore 移动已有节点（WebKit 移动节点会打断进行中的 transition，卡片直接跳到终点）。
  const keys = renderKeys(cards);
  const rendered = cards.map((card, index) => ({ card, index, rk: keys[index]! })).sort((a, b) => (a.rk < b.rk ? -1 : a.rk > b.rk ? 1 : 0));
  // 分隔线常驻：两段消失时只淡出并停在原位，出现时从原位滑到新位置，不挂载/卸载闪现。
  const [dividerAt, setDividerAt] = useState(layout.dividerX ?? 0);
  if (layout.dividerX !== null && layout.dividerX !== dividerAt) setDividerAt(layout.dividerX);
  // 滚动档：竖向滚轮映射到横向主轴（WebKit 横向滚动条不吃纵向滚轮），触控板横扫原样。
  useEffect(() => {
    const track = lane.current?.parentElement;
    if (!track || !layout.scroll || vertical) return;
    const wheel = (e: WheelEvent) => { if (Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return; e.preventDefault(); track.scrollLeft += e.deltaY; };
    track.addEventListener("wheel", wheel, { passive: false });
    return () => track.removeEventListener("wheel", wheel);
  }, [layout.scroll, vertical]);
  // 前台窗口换了且其卡片在滚动区外：平滑滚到可见（留出渐隐边），否则用户看不到当前窗口在哪。
  const frontIndex = cards.findIndex(c => c.window?.focused);
  const frontX = frontIndex >= 0 ? layout.items[frontIndex]?.x : undefined, frontW = frontIndex >= 0 ? layout.items[frontIndex]?.w ?? 0 : 0;
  useEffect(() => {
    const track = lane.current?.parentElement;
    if (!track || !layout.scroll || frontX === undefined) return;
    const view = vertical ? track.clientHeight : track.clientWidth, at = vertical ? track.scrollTop : track.scrollLeft, fade = 18;
    let next = at;
    if (frontX - fade < at) next = frontX - fade;
    else if (frontX + frontW + fade > at + view) next = frontX + frontW + fade - view;
    if (next !== at) track.scrollTo({ [vertical ? "top" : "left"]: Math.max(0, next), behavior: document.documentElement.classList.contains("reduced-motion") ? "auto" : "smooth" });
  }, [frontX, frontW, layout.scroll, vertical]);
  // 分隔线从隐藏到出现：直接落位只淡入，不从上次位置（或 0）一路滑过来。
  const dividerAppearing = layout.dividerX !== null && !dividerWasShown;
  useEffect(() => { dividerWasShown = layout.dividerX !== null; });
  const tipTitles = new Map(cards.map(c => [c.key, c.kind === "group" ? `${c.appName} · ${(c.windows || []).length} 个窗口` : displayTitle(c.window?.title, c.appName) || c.bundleId]));
  // 悬停中的卡片被外部关闭（节点卸载不会触发 pointerleave）：气泡随之收起，不悬在空位上。
  useEffect(() => { const t = cardTip.get(); if (t?.key && !cards.some(c => c.key === t.key)) setTip(null); });
  useBlockGlide(edge, ready);
  useCardPresence(lane, ready);
  useCardResize(lane, edge, ready);
  useEffect(() => {
    const h = halo();
    activationLog(h, "view.ready", { displayId: initialBarContext().displayId, version: "local-window-3" });
    // 首批配置/状态/窗口都到齐后才开启出现、离场与重新居中动画，启动时不整栏滑动。
    void Promise.all([
      run(h.config.get()).then(v => { if (v) setConfig(normalizeConfig(v)); }),
      run(h.storage.get({ key: "state" })).then(v => { if (v) setState(normalizeState(v.value)); }),
      run(h.windows.list()).then(v => { if (v) setSnapshot(v); }),
    ]).then(() => setReady(true));
    void run(h.windows.subscribe());
    const dismiss = overlayOwner.close;
    const off = [h.on("windows.changed", setSnapshot), h.on("config.changed", v => { setConfig(normalizeConfig(v?.config)); dismiss(); }), h.on("storage.changed", v => { if (v.key === "state") setState(normalizeState(v.value)); }), h.on("container.change", v => { setContext(c => ({ ...c, ...v })); dismiss(); }), h.on("edgebar.dismiss", dismiss), h.on("edgebar.pointerExit", () => tipIntent.hide(() => setTip(null))), h.on("edgebar.outsidePointerDown", dismiss), h.on("edgebar.keyDown", v => { if ((v.key === "Escape" || v.keyCode === 53) && !menuOpen.get()) dismiss(); })];
    const screenSize = () => document.documentElement.style.setProperty("--screen-h", `${screen.availHeight || 900}px`);
    screenSize();
    const resize = () => { setViewport({ w: innerWidth, h: innerHeight }); screenSize(); };
    const prevent = (e: Event) => e.preventDefault();
    const outside = (e: PointerEvent) => { if (!(e.target as Element).closest(".float,.capsule,.fz-zone,[data-card]")) overlayOwner.close(); };
    window.addEventListener("resize", resize);
    // 捕获阶段统一阻断 WebView 原生菜单：子元素 stopPropagation 也拦不住，任何位置都不会出现「重新加载」。
    document.addEventListener("contextmenu", prevent, true);
    document.addEventListener("pointerdown", outside);
    return () => { off.forEach(fn => fn()); window.removeEventListener("resize", resize); document.removeEventListener("contextmenu", prevent, true); document.removeEventListener("pointerdown", outside); };
  }, []);
  // 首次引导每个会话只检查一次：windows.changed 每次都带新的 displays 数组，按它重跑会让「点外面关掉」的引导立刻再弹出来。
  const mainDisplayId = snapshot.displays.find(d => d.isMain)?.id;
  const guideChecked = useRef(false);
  useEffect(() => {
    if (guideChecked.current || mainDisplayId === undefined || (perDisplay && mainDisplayId !== context.displayId)) return;
    guideChecked.current = true;
    void run(halo().storage.get({ key: "guideDone" })).then(v => { if (v && !v.value && !overlayOwner.get()) setGuide(true); });
  }, [mainDisplayId, perDisplay, context.displayId, setGuide]);
  // 「自动隐藏」勾选取后端发布的生效值：菜单与 ⌥⇧⌘D 切换的是覆盖层，不改 config.autoHide。
  const [autoHideOn, setAutoHideOn] = useState<boolean | null>(null);
  useEffect(() => {
    const h = halo();
    void run(h.storage.get({ key: "autoHideEffective" })).then(v => { if (v && typeof v.value === "boolean") setAutoHideOn(v.value); });
    return h.on("storage.changed", v => { if (v.key === "autoHideEffective" && typeof v.value === "boolean") setAutoHideOn(v.value); });
  }, []);
  useLayoutEffect(() => {
    document.documentElement.setAttribute("data-edge", edge);
    const values: Record<string, number> = { h: m.h, "chip-w": m.chipW, "pill-h": m.pillH, "pill-pad": m.pillPad, "pill-icon": m.pillIcon, "pill-gap": m.pillIconGap, "pill-radius": m.pillRadius, inset: m.inset, font: m.font, dot: m.dot, "dot-pad": m.dotPad, "divider-h": m.dividerH, "capsule-w": m.capsuleW, radius: m.radius };
    Object.entries(values).forEach(([k, v]) => document.documentElement.style.setProperty("--" + k, v + "px"));
    invalidate();
  }, [edge, config.height, layout.width, layout.contentW, invalidate, m.h, m.chipW, m.pillH, m.pillPad, m.pillIcon, m.pillIconGap, m.pillRadius, m.inset, m.font, m.dot, m.dotPad, m.dividerH, m.capsuleW, m.radius]);
  useEffect(() => {
    const query = matchMedia("(prefers-reduced-motion: reduce)");
    const apply = () => { document.documentElement.classList.toggle("reduced-motion", query.matches); Object.entries(cssVars(query.matches)).forEach(([k, v]) => document.documentElement.style.setProperty(k, v)); };
    apply(); query.addEventListener("change", apply);
    return () => query.removeEventListener("change", apply);
  }, []);
  const mutate = (fn: (s: TaskbarState) => TaskbarState) => {
    mutation.current = mutation.current.then(async () => {
      const stored = await halo().storage.get({ key: "state" });
      const next = fn(normalizeState(stored.value));
      await halo().storage.set({ key: "state", value: next });
      setState(next);
    }).catch(e => { void run(Promise.reject(e)); });
  };
  // 组卡锚点：贴卡片朝屏幕内侧的边，窗口列表像原生 Dock 一样从卡片上方（侧边）弹出。
  const cardAnchor = (el: Element): MenuAnchor => {
    const r = el.getBoundingClientRect();
    return { ...barMenuAnchor(el, r.left + r.width / 2, r.top + r.height / 2, edge), center: true };
  };
  const windowItems = (windows: WindowInfo[]): MenuItem[] => windows.map(w => ({ id: "win:" + w.id, label: displayTitle(w.title, w.appName) + (isAway(w) ? "（已最小化）" : ""), checked: !!w.focused, onSelect: () => { void run(halo().windows.focus({ id: w.id })); void run(halo().plugin.request("actions.use-window", { id: w.id })); } }));
  const activate = (card: Card, el?: Element) => {
    const createLocal = needsLocalWindow(card.bundleId, context.displayId, snapshot);
    activationLog(halo(), "click", { bundleId: card.bundleId, displayId: context.displayId, kind: card.kind, localCount: snapshot.windows.filter(w => w.bundleId === card.bundleId && w.displayId === context.displayId).length, windows: snapshot.windows.filter(w => w.bundleId === card.bundleId).map(w => ({ id: w.id, displayId: w.displayId, tabGroup: w.tabGroup })), branch: createLocal ? "new-local-window" : card.kind === "group" ? "group-menu" : card.window ? "focus-or-minimize" : "launch" });
    if (createLocal) {
      overlayOwner.close();
      void run(newWindowOnDisplay(halo(), card.bundleId, context.displayId));
      return;
    }
    if (card.kind === "group") {
      if (el) showMenu({ items: windowItems(card.windows || []), anchor: cardAnchor(el), target: card.key });
      return;
    }
    overlayOwner.close();
    if (card.window) {
      void run(card.window.focused ? halo().windows.minimize({ id: card.window.id }) : halo().windows.focus({ id: card.window.id }));
      void run(halo().plugin.request("actions.use-window", { id: card.window.id }));
    } else {
      setLaunching(list => list.concat(card.bundleId));
      void run(halo().app.launch({ bundleId: card.bundleId })).finally(() => setTimeout(() => setLaunching(list => list.filter(b => b !== card.bundleId)), 1800));
    }
  };
  const newWindowItem = (card: Card): MenuItem => ({
    id: "new-window", label: "在此屏幕新建窗口（独立实例）", onSelect: () => {
      overlayOwner.close();
      void run(newWindowOnDisplay(halo(), card.bundleId, initialBarContext().displayId));
    },
  });
  const appMenu = (card: Card): MenuItem[] => card.kind === "group" ? [
    ...windowItems(card.windows || []), { id: "sep", separator: true },
    newWindowItem(card),
    { id: "pin", label: config.messagingApps.includes(card.bundleId) ? "消息应用常驻（在设置中修改）" : card.pinned ? "取消固定" : "固定到任务栏", disabled: config.messagingApps.includes(card.bundleId), checked: card.pinned, onSelect: () => mutate(s => ({ ...s, pins: s.pins.includes(card.bundleId) ? s.pins.filter(b => b !== card.bundleId) : s.pins.concat(card.bundleId) })) },
    { id: "drawer", label: "收进抽屉", disabled: config.messagingApps.includes(card.bundleId), onSelect: () => mutate(s => ({ ...s, drawer: Array.from(new Set(s.drawer.concat(card.bundleId))) })) },
    { id: "launcher", label: state.launcher.includes(card.bundleId) ? "从抽屉移除固定" : "固定到抽屉", checked: state.launcher.includes(card.bundleId), onSelect: () => mutate(s => ({ ...s, launcher: s.launcher.includes(card.bundleId) ? s.launcher.filter(b => b !== card.bundleId) : s.launcher.concat(card.bundleId) })) },
  ] : [
    { id: "activate", label: card.window ? "显示窗口" : "打开应用", onSelect: () => activate(card) },
    newWindowItem(card),
    { id: "pin", label: config.messagingApps.includes(card.bundleId) ? "消息应用常驻（在设置中修改）" : card.pinned ? "取消固定" : "固定到任务栏", disabled: config.messagingApps.includes(card.bundleId), checked: card.pinned, onSelect: () => mutate(s => ({ ...s, pins: s.pins.includes(card.bundleId) ? s.pins.filter(b => b !== card.bundleId) : s.pins.concat(card.bundleId) })) },
    { id: "drawer", label: "收进抽屉", disabled: config.messagingApps.includes(card.bundleId), onSelect: () => mutate(s => ({ ...s, drawer: Array.from(new Set(s.drawer.concat(card.bundleId))) })) },
    { id: "launcher", label: state.launcher.includes(card.bundleId) ? "从抽屉移除固定" : "固定到抽屉", checked: state.launcher.includes(card.bundleId), onSelect: () => mutate(s => ({ ...s, launcher: s.launcher.includes(card.bundleId) ? s.launcher.filter(b => b !== card.bundleId) : s.launcher.concat(card.bundleId) })) },
    ...(card.window?.tabs ? [{ id: "tabs", label: "标签页", children: card.window.tabs.map(t => ({ id: "tab:" + t.id, label: displayTitle(t.title, t.appName), checked: t.id === card.window!.id, onSelect: () => { void run(halo().windows.focus({ id: t.id })); } })) }] : []),
    ...(card.window ? [{ id: "snap", label: "排列窗口", children: [["leftHalf", "左半屏"], ["rightHalf", "右半屏"], ["maximize", "最大化"], ["center", "居中"]].map(([position, label]) => ({ id: position, label, onSelect: () => { void run(halo().window.snap({ id: card.window!.id, position })); } })) }, { id: "display", label: "移到显示器", children: snapshot.displays.map(d => ({ id: d.uuid, label: d.name, checked: d.id === card.window!.displayId, onSelect: () => { void run(halo().windows.moveToDisplay({ id: card.window!.id, displayId: d.id })); } })) }, { id: "sep", separator: true }, { id: "close", label: "关闭窗口", danger: true, onSelect: () => { void run(halo().windows.close({ id: card.window!.id })); } }] : []),
  ];
  const barMenu: MenuItem[] = [
    { id: "position", label: "位置", children: [["bottom", "底部"], ["left", "左侧"], ["right", "右侧"]].map(([position, label]) => ({ id: position, label, checked: edge === position, onSelect: () => { void run(halo().config.update({ values: { position } })); } })) },
    { id: "avoid", label: "避让窗口", children: [["overlay", "覆盖窗口"], ["maximized", "仅避让最大化窗口"], ["all", "避让所有窗口"]].map(([windowAvoid, label]) => ({ id: windowAvoid, label, checked: config.windowAvoid === windowAvoid, onSelect: () => { void run(halo().config.update({ values: { windowAvoid } })); } })) },
    { id: "displays", label: "多显示器", children: [["auto", "自动"], ["pointer", "跟随指针"], ["perDisplay", "每屏一栏"], ["pinned", "固定在此屏幕"]].map(([mode, label]) => ({ id: mode, label, checked: config.mode === mode, onSelect: () => { void run(halo().config.update({ values: { mode, ...(mode === "pinned" ? { pinnedDisplayUUID: context.displayUUID } : {}) } })); } })) },
    { id: "hide", label: "自动隐藏", checked: autoHideOn ?? config.autoHide, onSelect: () => { void run(halo().plugin.request("actions.toggle-autohide")); } },
    { id: "sep", separator: true }, { id: "reset", label: "重置卡片顺序", onSelect: () => mutate(s => ({ ...s, orders: { ...s.orders, [orderKey]: { single: [], multi: [] } } })) },
    { id: "dock", label: "系统 Dock 与最小化…", onSelect: () => setGuide(true) },
    { id: "sep2", separator: true },
    ...superMenu({ config, autoHide: autoHideOn ?? config.autoHide }),
  ];
  useEffect(() => {
    const handle = (event: { phase: string; x: number; y: number; paths?: string[]; displayId?: number }) => {
    if (event.displayId !== undefined && context.displayId !== null && event.displayId !== context.displayId) return;
    const node = document.elementFromPoint(event.x, event.y)?.closest<HTMLElement>("[data-card]");
    const card = cards.find(c => c.key === node?.dataset.card);
    setDropHot(event.phase === "exit" || event.phase === "drop" ? "" : card?.key || "");
    if (card && event.phase === "drop" && event.paths?.length) void run(halo().fs.openWith({ paths: event.paths, bundleId: card.bundleId }));
    if (!card || event.phase === "exit") files.current?.handleFileDrag(event);
    else files.current?.handleFileDrag({ ...event, phase: "exit" });
    };
    const off = [halo().on("files.dragOver", event => handle({ ...event, phase: "update" })), halo().on("files.dragExit", event => handle({ ...event, phase: "exit" })), halo().on("files.drop", event => handle({ ...event, phase: "drop" }))];
    return () => off.forEach(fn => fn());
  }, [cards, context.displayId]);
  return <OverlayCtx.Provider value={invalidate}><div className={clsx("stage", !ready && "booting")} onPointerLeave={() => tipIntent.hide(() => setTip(null))} onContextMenu={e => { e.preventDefault(); setTip(null); showMenu({ items: barMenu, anchor: barMenuAnchor(e.target as Element, e.clientX, e.clientY, edge) }); }}>
    <div className={clsx("glass strip", layout.scroll && "scroll")} data-bar="" style={vertical ? { height: layout.width } : { width: layout.width }}><div className="track"><div className="lane" ref={lane} style={vertical ? { height: layout.contentW } : { width: layout.contentW }}>
      <div className="divider" style={{ transform: `translate${vertical ? "Y" : "X"}(${layout.dividerX ?? dividerAt}px)`, opacity: layout.dividerX === null ? 0 : 1, ...(dividerAppearing ? { transition: "opacity var(--m-enter-ms) ease" } : {}) }} />
      {rendered.map(({ card, index, rk }) => {
        const p = layout.items[index]; const compact = vertical || card.compact || !config.showTitles;
        const group = card.kind === "group" ? card.windows || [] : null;
        const title = group ? `${card.appName} · ${group.length} 个窗口` : displayTitle(card.window?.title, card.appName) || card.bundleId;
        const away = group ? group.every(isAway) : !!card.window && isAway(card.window);
        return <div role="button" tabIndex={0} aria-label={title} aria-haspopup={group ? "menu" : undefined} key={rk} data-rk={rk} data-card={card.key} draggable={!group} className={clsx("card", group && "group", compact ? "compact" : "titled", card.kind === "app" && "launcher", card.running && "running", card.launching && "launching", card.window?.focused && "front", away && "away", menu?.target === card.key && "menu-target", dragKey === card.key && "drag-source", dragKey === card.key && unpinIntent && card.pinned && "drag-unpin", dropHot === card.key && "drop-hot")} style={{ transform: `translate${vertical ? "Y" : "X"}(${p.x}px)`, ...(vertical ? { height: p.w } : { width: p.w }) }} onClick={e => activate(card, e.currentTarget)} onKeyDown={e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); activate(card, e.currentTarget); } }} onAuxClick={e => { if (e.button === 1 && card.window && !group) setTip(null); if (e.button === 1 && card.window && !group) void run(halo().windows.close({ id: card.window.id })); }} onPointerEnter={e => { if (menu || drawerOpen || guide) return; const r = e.currentTarget.getBoundingClientRect(); // 标题已完整显示的标题卡不弹同文气泡；图标卡、组卡与被截断的标题才需要。
          if (!compact && !group && measureLabel(displayTitle(card.window?.title, card.appName), m.font) <= p.labelW) return;
          tipIntent.show(() => setTip({ key: card.key, title, center: vertical ? r.top + r.height / 2 : r.left + r.width / 2 })); }} onPointerLeave={() => tipIntent.hide(() => setTip(null))} onPointerDown={() => tipIntent.cancel(() => setTip(null))} onContextMenu={e => { e.preventDefault(); e.stopPropagation(); setTip(null); showMenu({ items: appMenu(card), anchor: barMenuAnchor(e.currentTarget, e.clientX, e.clientY, edge), target: card.key }); }} onDragStart={e => { dragging.current = card.key; setDragKey(card.key); setTip(null); e.dataTransfer.setData("application/x-halo-taskbar", card.bundleId); e.dataTransfer.effectAllowed = "move"; }} onDragEnd={() => { dragging.current = ""; setDragKey(""); setCapsuleDrop(false); }} onDragOver={e => { if (dragging.current) e.preventDefault(); }} onDrop={e => {
          e.preventDefault(); const source = cards.find(c => c.key === dragging.current); if (!source || group || source.zone !== card.zone) return;
          const keys = cards.map(c => c.key); const target = clampToSegment(keys, key => cards.find(c => c.key === key)!.zone, source.key, index);
          const ordered = reorder(keys, key => cards.find(c => c.key === key)!.bundleId, source.key, target).map(key => cards.find(c => c.key === key)!);
          mutate(s => { const next = saveOrder(s, orderKey, ordered); if (source.pinned && source.zone === "single") next.pins = ordered.filter(c => s.pins.includes(c.bundleId) && c.zone === "single").map(c => c.bundleId).concat(s.pins.filter(b => !ordered.some(c => c.bundleId === b && c.zone === "single"))); return next; }); dragging.current = "";
        }}><div className="body"><span className="plate" aria-hidden="true" /><AppIcon bundleId={card.bundleId} name={card.appName} />{group && <span className="group-count" aria-hidden="true">{group.length > 9 ? "9+" : group.length}</span>}{!compact && <span className="label">{displayTitle(card.window?.title, card.appName)}</span>}{!compact && card.window?.tabs && <span className="tab-count" aria-label={`${card.window.tabs.length} 个标签页`}>{card.window.tabs.length}</span>}</div><span className="dot" /><UnreadBadge label={badges[card.bundleId]} /></div>;
      })}
    </div></div></div>
    <button className={clsx("glass capsule", drawerOpen && "open", capsuleDrop && "dropping")} data-bar="" aria-label="应用抽屉" onDragEnter={e => { if (e.dataTransfer.types.includes("application/x-halo-taskbar")) setCapsuleDrop(true); }} onPointerEnter={e => { if (menu || drawerOpen || guide) return; const r = e.currentTarget.getBoundingClientRect(); tipIntent.show(() => setTip({ title: drawer.length ? `应用抽屉 · ${drawer.length} 个应用` : "应用抽屉", center: vertical ? r.top + r.height / 2 : r.left + r.width / 2 })); }} onPointerLeave={() => tipIntent.hide(() => setTip(null))} onPointerDown={() => tipIntent.cancel(() => setTip(null))} onDragLeave={() => setCapsuleDrop(false)} onClick={() => { setDrawerOpen(!drawerOpen); setTip(null); }} onDragOver={e => e.preventDefault()} onDrop={e => { e.preventDefault(); const bundleId = e.dataTransfer.getData("application/x-halo-taskbar"); setCapsuleDrop(false); if (bundleId) mutate(s => ({ ...s, drawer: Array.from(new Set(s.drawer.concat(bundleId))) })); }}><div className="drawer-mark">{drawer.length ? <><AppIcon key={drawer[0].bundleId} bundleId={drawer[0].bundleId} name={drawer[0].appName} />{drawer.length > 1 && <span className="group-count" aria-hidden="true">{drawer.length > 9 ? "9+" : drawer.length}</span>}</> : <span className="drawer-empty-mark" dangerouslySetInnerHTML={{ __html: DRAWER_SVG }} />}</div></button>
    {hasFiles && <div className="glass files-zone-glass" data-bar=""><FilesZone key={context.displayId} ref={files} halo={halo()} displayId={context.displayId} edge={edge} config={config} onExpand={invalidate} onCollapse={invalidate} /></div>}
  </div>
  <CardTip edge={edge} offset={m.panelHeight + 8} suppressed={!!menu || !config.hoverTips} titles={tipTitles} />
  <Float open={drawerOpen} edge={edge} kind="glass" radius={16} className="drawer-pop" place={size => { const anchor = document.querySelector(".capsule")!.getBoundingClientRect(); return drawerPlace(toEdge(anchor, edge, innerWidth, innerHeight), size, vertical ? innerHeight : innerWidth); }}><div className="title">应用抽屉<small>拖入应用即可收纳</small></div>{launcher.length > 0 && <div className="drawer-grid launcher-grid" style={{ "--cols": Math.max(1, Math.min(4, launcher.length)) } as CSSProperties}>{launcher.map(d => <div className={clsx("drawer-cell", drawerMenu?.target === d.bundleId && "menu-target")} key={d.bundleId} draggable onDragStart={e => { launchDrag.current = d.bundleId; e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("application/x-halo-launcher", d.bundleId); }} onDragOver={e => { if (launchDrag.current) e.preventDefault(); }} onDrop={e => { e.preventDefault(); const from = launchDrag.current; launchDrag.current = ""; if (!from || from === d.bundleId) return; mutate(s => { const list = s.launcher.filter(b => b !== from); list.splice(list.indexOf(d.bundleId) + (s.launcher.indexOf(from) < s.launcher.indexOf(d.bundleId) ? 1 : 0), 0, from); return { ...s, launcher: list }; }); }} onDragEnd={() => { launchDrag.current = ""; }} onClick={() => { activate({ key: d.bundleId, kind: d.windows[0] ? "window" : "app", bundleId: d.bundleId, appName: d.appName, window: d.windows.find(w => w.displayId === context.displayId) || d.windows[0], compact: true, pinned: false, zone: "single", running: !!d.running, launching: false }); setDrawerOpen(false); }} onContextMenu={e => { e.preventDefault(); e.stopPropagation(); showDrawerMenu({ target: d.bundleId, anchor: { x: e.clientX, y: e.clientY }, items: [{ id: "unpin", label: "从抽屉移除", onSelect: () => mutate(s => ({ ...s, launcher: s.launcher.filter(b => b !== d.bundleId) })) }, ...d.windows.map(w => ({ id: String(w.id), label: displayTitle(w.title, w.appName), onSelect: () => { void run(halo().windows.focus({ id: w.id })); setDrawerOpen(false); } }))] }); }}><AppIcon bundleId={d.bundleId} name={d.appName} /><AppName bundleId={d.bundleId} name={d.appName} />{d.running && <span className="run" />}</div>)}</div>}{drawer.length ? <div className="drawer-grid drawer-stash" style={{ "--cols": Math.max(1, Math.min(4, drawer.length)) } as CSSProperties}>{drawer.map(d => <div className={clsx("drawer-cell", drawerMenu?.target === d.bundleId && "menu-target")} key={d.bundleId} onClick={() => { activate({ key: d.bundleId, kind: d.windows[0] ? "window" : "app", bundleId: d.bundleId, appName: d.appName, window: d.windows.find(w => w.displayId === context.displayId) || d.windows[0], compact: true, pinned: false, zone: "single", running: !!d.running, launching: false }); setDrawerOpen(false); }} onContextMenu={e => { e.preventDefault(); e.stopPropagation(); showDrawerMenu({ target: d.bundleId, anchor: { x: e.clientX, y: e.clientY }, items: [{ id: "restore", label: "移回任务栏", onSelect: () => mutate(s => ({ ...s, drawer: s.drawer.filter(b => b !== d.bundleId) })) }, ...d.windows.map(w => ({ id: String(w.id), label: displayTitle(w.title, w.appName), onSelect: () => { void run(halo().windows.focus({ id: w.id })); setDrawerOpen(false); } }))] }); }}><AppIcon bundleId={d.bundleId} name={d.appName} /><AppName bundleId={d.bundleId} name={d.appName} />{d.windows.length > 0 && <span className="run" />}</div>)}</div> : <div className="drawer-empty">将不常用的应用拖到这里，让任务栏保持清爽。右键可移回任务栏。</div>}</Float>
  {guide && <Onboarding edge={edge} height={m.panelHeight} onClose={() => setGuide(false)} />}
  </OverlayCtx.Provider>;
}
