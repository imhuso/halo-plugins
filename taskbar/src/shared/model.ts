// 任务栏卡片模型与几何：后端（⌥N 切卡）、栏网页、单测共用同一套规则，保证「第 N 张卡」各处一致。纯函数、无 DOM。
import type { Card, DrawerApp, FolderView, PinnedFolder, Position, RunningApp, Segment, TaskbarState, WindowInfo, Zone } from "./types";

/** 「跟随指针 / 单栏」共用的顺序键；每屏一栏时用显示器 uuid 作键 */
export const SHARED_ORDER = "*";

const strList = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && !!x) : []);
const segOf = (v: unknown): Segment => {
  if (Array.isArray(v)) return { single: strList(v), multi: strList(v) };
  const o = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
  return { single: strList(o.single), multi: strList(o.multi) };
};

/**
 * 状态：orders = { 顺序键: { single, multi } }；pins = 固定 App；drawer = 收进抽屉的 App。
 * 记号：app:<bundleId>（App 级位置）或卡键 w:<id> / a:<bundleId>（旧版只存卡键，仍然识别）。
 * 旧版全局 order 数组、扁平 orders[k] 数组都展开为两段同序。
 */
export function normalizeState(raw: unknown): TaskbarState {
  const s = (raw && typeof raw === "object" ? raw : {}) as Record<string, any>;
  const orders: Record<string, Segment> = {};
  if (s.orders && typeof s.orders === "object") {
    for (const k of Object.keys(s.orders)) orders[k] = segOf(s.orders[k]);
  }
  if (!orders[SHARED_ORDER] && Array.isArray(s.order)) orders[SHARED_ORDER] = segOf(s.order);
  return { orders, pins: strList(s.pins), drawer: strList(s.drawer), launcher: strList(s.launcher) };
}

export const appToken = (bundleId: string): string => "app:" + bundleId;
// 标签组用组 id 作卡片身份：切换标签只换代表窗口，卡片不重排、不重挂载，保存的顺序也不失效。
export const windowKey = (w: { id: number | string; tabs?: unknown[]; tabGroup?: number }): string => "w:" + (w.tabs && w.tabGroup != null ? w.tabGroup : w.id);

/**
 * 原生标签页按窗口合并：同一 tabGroup 只留一个代表，取当前选中的标签（聚焦/最小化都作用于它），
 * 放在组内首个成员的位置；前台态取组内任一标签。
 */
export function collapseTabs(windows: WindowInfo[]): WindowInfo[] {
  const groups = new Map<number, WindowInfo[]>();
  for (const w of windows) if (w.tabGroup != null) groups.set(w.tabGroup, (groups.get(w.tabGroup) || []).concat(w));
  if (![...groups.values()].some(g => g.length > 1)) return windows;
  const out: WindowInfo[] = [];
  for (const w of windows) {
    const group = w.tabGroup == null ? undefined : groups.get(w.tabGroup);
    if (!group || group.length < 2) { out.push(w); continue; }
    if (group[0] !== w) continue;
    const lead = group.find(t => t.tabSelected) || group.find(t => t.onScreen) || group[0]!;
    out.push({ ...lead, focused: group.some(t => t.focused), tabs: group });
  }
  return out;
}
export const appKey = (bundleId: string): string => "a:" + bundleId;

/** 窗口是否「不在桌面」：最小化或 App 被隐藏（其它 Space 的窗口不算） */
export const isAway = (w: Pick<WindowInfo, "minimized" | "hidden">): boolean => !!(w.minimized || w.hidden);

/** 多屏模式解析：auto 在接了两块以上屏幕时按每屏一栏处理。 */
export function isPerDisplay(mode: string | undefined, displayCount: number): boolean {
  return mode === "perDisplay" || (mode === "auto" && displayCount > 1);
}

/** 当前栏使用的顺序键：每屏一栏且知道本屏 uuid 时按屏，否则共享。 */
export function orderKeyFor(perDisplay: boolean, uuid: string | null | undefined): string {
  return perDisplay && uuid ? String(uuid) : SHARED_ORDER;
}

export interface BuildOptions {
  displayId?: number | string | null;
  orderKey?: string;
  running?: RunningApp[];
  launching?: Set<string> | string[];
  messagingApps?: string[];
}

/**
 * 生成卡片列表，分两段：
 *  左段 single：固定 App 按 pins 顺序在前（未运行 / 无窗口 = App 卡，单窗口 = 那张窗口卡），其后未固定的单窗口 App 按保存顺序；
 *  右段 multi：多窗口 App 每窗口一卡、同 App 相邻；组间按保存顺序，组内按保存顺序、新窗口按 id 追加。
 * windows 为全部窗口（同 App 窗口数按全局算）；displayId 非空时只列本屏窗口。
 */
export function buildCards(windows: WindowInfo[], state: unknown, opts?: BuildOptions): { cards: Card[]; drawer: DrawerApp[]; launcher: DrawerApp[] } {
  const o = opts || {};
  const st = normalizeState(state);
  // Residency belongs to config, never persisted into the user's pin/drawer state.
  const resident = new Set(o.messagingApps || []);
  st.pins = [...new Set([...st.pins, ...resident])];
  st.drawer = st.drawer.filter(bundleId => !resident.has(bundleId));
  const all = collapseTabs((windows || []).filter((w) => w && w.id != null));
  const visible = o.displayId == null ? all : all.filter((w) => w.displayId === o.displayId);
  const drawerSet = new Set(st.drawer);
  const pinSet = new Set(st.pins);
  const runningMap = new Map<string, RunningApp>();
  for (const r of o.running || []) if (r && r.bundleId) runningMap.set(r.bundleId, r);
  const launchingSet = o.launching instanceof Set ? o.launching : new Set(o.launching || []);

  const countByApp = new Map<string, number>();
  for (const w of all) countByApp.set(w.bundleId, (countByApp.get(w.bundleId) || 0) + 1);
  const visibleApps = new Set(visible.map((w) => w.bundleId));

  const launcher: DrawerApp[] = st.launcher.filter((b) => !drawerSet.has(b)).map((bundleId) => {
    const ws = all.filter((w) => w.bundleId === bundleId);
    const r = runningMap.get(bundleId);
    return { bundleId, appName: ws[0] ? ws[0].appName : (r && r.name) || bundleId, windows: ws, running: ws.length > 0 || !!r };
  });
  const drawer = st.drawer.map((bundleId) => {
    const ws = all.filter((w) => w.bundleId === bundleId);
    return { bundleId, appName: ws[0] ? ws[0].appName : bundleId, windows: ws };
  });

  const cards: Card[] = [];
  for (const w of visible) {
    if (drawerSet.has(w.bundleId)) continue;
    const compact = (countByApp.get(w.bundleId) || 0) <= 1;
    cards.push({
      key: windowKey(w), kind: "window", bundleId: w.bundleId, appName: w.appName, window: w,
      compact, pinned: pinSet.has(w.bundleId), zone: compact ? "single" : "multi", running: true, launching: false,
    });
  }
  for (const bundleId of st.pins) {
    if (drawerSet.has(bundleId) || visibleApps.has(bundleId)) continue;
    const r = runningMap.get(bundleId);
    const running = !!r || countByApp.has(bundleId);
    const launching = !countByApp.has(bundleId) && (launchingSet.has(bundleId) || !!(r && r.launching));
    cards.push({
      key: appKey(bundleId), kind: "app", bundleId, appName: (r && r.name) || "", compact: true, pinned: true, zone: "single",
      running, launching,
    });
  }

  const saved = st.orders[o.orderKey || SHARED_ORDER] || { single: [], multi: [] };
  const rankOf = (tokens: string[]) => { const m = new Map<string, number>(); tokens.forEach((t, i) => { if (!m.has(t)) m.set(t, i); }); return m; };
  const sRank = rankOf(saved.single);
  const mRank = rankOf(saved.multi);
  const INF = Number.MAX_SAFE_INTEGER;
  const rank = (m: Map<string, number>, k: string) => (m.has(k) ? (m.get(k) as number) : INF);
  const firstRank = (m: Map<string, number>, c: Card) => Math.min(rank(m, appToken(c.bundleId)), rank(m, c.key));
  const stable = <T,>(list: T[], keyFn: (x: T) => number): T[] =>
    list.map((c, i) => [c, keyFn(c), i] as const).sort((a, b) => (a[1] - b[1]) || (a[2] - b[2])).map((x) => x[0]);

  const pinRank = new Map(st.pins.map((b, i) => [b, i] as const));
  const singles = cards.filter((c) => c.zone === "single");
  const left = stable(singles.filter((c) => c.pinned), (c) => pinRank.get(c.bundleId) ?? INF)
    .concat(stable(singles.filter((c) => !c.pinned), (c) => firstRank(sRank, c)));

  const groups = new Map<string, Card[]>();
  for (const c of cards) if (c.zone === "multi") { if (!groups.has(c.bundleId)) groups.set(c.bundleId, []); groups.get(c.bundleId)!.push(c); }
  const groupRank = (b: string, g: Card[]) => Math.min(rank(mRank, appToken(b)), ...g.map((c) => rank(mRank, c.key)));
  const ordered = stable(Array.from(groups.entries()).map(([b, g]) => ({ b, g, r: groupRank(b, g) })), (x) => x.r);
  const right: Card[] = [];
  for (const { g } of ordered) {
    right.push(...g.map((c) => [c, rank(mRank, c.key), +(c.window?.id ?? 0) || 0] as const)
      .sort((a, b) => (a[1] - b[1]) || (a[2] - b[2])).map((x) => x[0]));
  }
  return { cards: left.concat(right), drawer, launcher };
}

export interface OrderCard { key: string; bundleId: string; zone: Zone; pinned: boolean }

/** 卡片序列 → 两段保存记号：左段只记未固定 App（固定 App 次序由 pins 决定），右段记组次序 + 窗口次序。 */
export function orderTokens(cards: OrderCard[]): Segment {
  const single: string[] = [];
  const multi: string[] = [];
  for (const c of cards) {
    if (c.zone === "multi") {
      if (!multi.includes(appToken(c.bundleId))) multi.push(appToken(c.bundleId));
      multi.push(c.key);
    } else if (!c.pinned && !single.includes(appToken(c.bundleId))) single.push(appToken(c.bundleId));
  }
  return { single, multi };
}

/** 合并保存顺序且保留「暂时不在本段」的旧记号的原位置：每个缺席记号插回它在旧顺序里前一个记号之后。 */
export function mergeKeep(oldOrder: string[] | undefined, next: string[]): string[] {
  const out = next.slice();
  const shown = new Set(next);
  let anchor: string | null = null;
  for (const tok of oldOrder || []) {
    if (shown.has(tok)) { anchor = tok; continue; }
    const at = anchor == null ? 0 : out.indexOf(anchor) + 1;
    out.splice(at, 0, tok);
    anchor = tok;
  }
  return out;
}

/** 把本栏两段记号合并回保存顺序：本栏没出现的旧记号保留相对位置。 */
export function saveOrder(state: unknown, orderKey: string | undefined, cards: OrderCard[]): TaskbarState {
  const st = normalizeState(state);
  const k = orderKey || SHARED_ORDER;
  const old = st.orders[k] || { single: [], multi: [] };
  const t = orderTokens(cards);
  st.orders[k] = { single: mergeKeep(old.single, t.single), multi: mergeKeep(old.multi, t.multi) };
  return st;
}

/** 段内拖放：index 为「去掉被拖卡后」的插入下标，夹到被拖卡所在段。 */
export function clampToSegment(keys: string[], zoneOf: (k: string) => string, dragKey: string, index: number): number {
  const rest = keys.filter((k) => k !== dragKey);
  const z = zoneOf(dragKey);
  let lo = -1;
  let hi = -1;
  rest.forEach((k, i) => { if (zoneOf(k) === z) { if (lo < 0) lo = i; hi = i; } });
  if (lo < 0) return Math.max(0, keys.indexOf(dragKey));
  return Math.max(lo, Math.min(hi + 1, index | 0));
}

/** 同 App 卡相邻：按 App 首次出现位置排组，组内保持原次序。 */
export function groupByApp<T extends { bundleId: string }>(list: T[], appOf?: (c: T) => string): T[] {
  const of = appOf || ((c: T) => c.bundleId);
  const groups = new Map<string, T[]>();
  for (const c of list) {
    const a = of(c);
    if (!groups.has(a)) groups.set(a, []);
    groups.get(a)!.push(c);
  }
  const out: T[] = [];
  for (const g of groups.values()) out.push(...g);
  return out;
}

/** 拖拽落位：落点在同组跨度内 → 组内换位；落在组外 → 整组搬到落点。 */
export function reorder(keys: string[], appOf: (k: string) => string, dragKey: string, index: number): string[] {
  const app = appOf(dragKey);
  const rest = keys.filter((k) => k !== dragKey);
  const at = Math.max(0, Math.min(rest.length, index | 0));
  const matePos: number[] = [];
  rest.forEach((k, i) => { if (appOf(k) === app) matePos.push(i); });
  if (!matePos.length || (at >= matePos[0] && at <= matePos[matePos.length - 1] + 1)) {
    rest.splice(at, 0, dragKey);
    return rest;
  }
  const group = keys.filter((k) => appOf(k) === app);
  const others = rest.filter((k) => appOf(k) !== app);
  const before = matePos.filter((p) => p < at).length;
  others.splice(at - before, 0, ...group);
  return others;
}

/** 当前卡片顺序合并回某条保存顺序：保留不在本栏的旧键；liveKeys 给出时丢掉已不存在的键。 */
export function mergeOrder(oldOrder: string[] | undefined, newKeys: string[], liveKeys?: string[]): string[] {
  const live = liveKeys ? new Set(liveKeys) : null;
  const shown = new Set(newKeys);
  const kept = (oldOrder || []).filter((k) => !shown.has(k) && (!live || live.has(k)));
  return newKeys.concat(kept);
}

/** 卡片标题：去掉结尾的「 - 应用名」等后缀，空则回落应用名。 */
export function displayTitle(title: string | undefined, appName: string | undefined): string {
  let t = String(title || "").trim();
  const name = String(appName || "").trim();
  if (name && t.length > name.length) {
    for (const sep of [" - ", " — ", " – ", " | "]) {
      if (t.endsWith(sep + name)) { t = t.slice(0, -(sep.length + name.length)).trim(); break; }
    }
  }
  return t || name;
}

/* ---------- 几何：以原生 Dock 54pt 为基线，所有尺寸 × scale ---------- */

export const NATIVE_HEIGHT = 54;
const EDGE_GAP = 6;
const CAPSULE_GAP = 8;
const OUTER_MARGIN = 12;

const clampHeight = (h: unknown) => Math.min(120, Math.max(32, Math.round(Number.isFinite(+(h as number)) && +(h as number) > 0 ? +(h as number) : NATIVE_HEIGHT)));

export interface Metrics {
  h: number; s: number; pad: number; gap: number; dividerW: number; dividerH: number; chipW: number; icon: number;
  inset: number; pillH: number; pillPad: number; pillIcon: number; pillIconGap: number; pillRadius: number; font: number;
  labelMax: number; labelMin: number; radius: number; dot: number; dotPad: number; frontW: number; frontH: number;
  capsuleW: number; capsuleGap: number; outer: number; bottomGap: number; panelHeight: number;
}

/** 栏厚 → 全部尺寸。h 为任务条本身的厚度（底边时为高，左右边时为宽），32…120。 */
export function metrics(h: unknown): Metrics {
  const H = clampHeight(h);
  const s = H / NATIVE_HEIGHT;
  return {
    h: H, s,
    pad: 8 * s, gap: 2 * s, dividerW: 9 * s, dividerH: 20 * s, chipW: 40 * s, icon: 40 * s, inset: 4 * s,
    pillH: 34 * s, pillPad: 10 * s, pillIcon: 22 * s, pillIconGap: 6 * s, pillRadius: 10 * s,
    font: Math.max(10, 12 * s), labelMax: 140 * s, labelMin: 56 * s, radius: 16 * s,
    dot: 4 * s, dotPad: 4 * s, frontW: 12 * s, frontH: 3 * s,
    capsuleW: H, capsuleGap: CAPSULE_GAP, outer: OUTER_MARGIN, bottomGap: EDGE_GAP, panelHeight: H + EDGE_GAP,
  };
}

/** 贴边面板厚度（宿主 edgebar height）：任务条厚 + 到屏幕边的空隙。 */
export const panelHeight = (h: unknown): number => metrics(h).panelHeight;

/** 标题自适应压缩（注水法）：求统一上限 cap 使 Σ min(n_i, cap) ≤ budget；cap 低于 min 时 fits=false。 */
export function fitLabels(naturals: number[], budget: number, min: number): { cap: number; fits: boolean } {
  const ns = naturals.slice().sort((a, b) => a - b);
  const total = ns.reduce((a, b) => a + b, 0);
  if (total <= budget) return { cap: ns.length ? ns[ns.length - 1] : 0, fits: true };
  let remaining = budget;
  for (let i = 0; i < ns.length; i++) {
    const left = ns.length - i;
    if (ns[i] * left <= remaining) { remaining -= ns[i]; continue; }
    const cap = Math.floor(remaining / left);
    return cap >= min ? { cap, fits: true } : { cap: min, fits: false };
  }
  return { cap: ns[ns.length - 1], fits: true };
}

export interface StripItem { key: string; compact: boolean; zone: string; natural?: number }
export interface StripLayout {
  items: Array<{ key: string; x: number; w: number; labelW: number }>;
  contentW: number; width: number; scroll: boolean; dividerX: number | null; cap: number;
}

/**
 * 任务条布局（沿栏的主轴）。段连续排列，两段都有卡时在段界处画一道分隔线。
 * x 为相对任务条起点的主轴坐标；scroll=true 时内容比 width 长，需滚动。
 */
export function layoutStrip(items: StripItem[], m: Metrics, available: number): StripLayout {
  const titledBase = 2 * m.inset + 2 * m.pillPad + m.pillIcon + m.pillIconGap;
  const firstZone = items.length ? items[0].zone : null;
  const hasDivider = items.some((c) => c.zone !== firstZone);
  let fixed = 2 * m.pad + Math.max(0, items.length - 1) * m.gap + (hasDivider ? m.dividerW + m.gap : 0);
  const naturals: number[] = [];
  for (const c of items) {
    if (c.compact) fixed += m.chipW;
    else { fixed += titledBase; naturals.push(Math.min(m.labelMax, Math.ceil(c.natural || 0))); }
  }
  const fit = fitLabels(naturals, Math.max(0, available - fixed), m.labelMin);
  const out: StripLayout["items"] = [];
  let x = m.pad;
  let dividerX: number | null = null;
  let prevZone: string | null = null;
  for (const c of items) {
    if (hasDivider && dividerX == null && prevZone === firstZone && c.zone !== firstZone) {
      dividerX = x + m.dividerW / 2;
      x += m.dividerW + m.gap;
    }
    const labelW = c.compact ? 0 : Math.min(Math.min(m.labelMax, Math.ceil(c.natural || 0)), fit.cap);
    const w = c.compact ? m.chipW : titledBase + labelW;
    out.push({ key: c.key, x, w, labelW });
    x += w + m.gap;
    prevZone = c.zone;
  }
  const contentW = items.length ? x - m.gap + m.pad : 2 * m.pad + m.chipW;
  const width = Math.min(contentW, Math.max(available, 0));
  return { items: out, contentW, width, scroll: (!fit.fits || naturals.length === 0) && contentW > available, dividerX, cap: fit.cap };
}

/** 栏方向：底边横排；左右边竖排。 */
export const isVertical = (edge: Position | undefined): boolean => edge === "left" || edge === "right";

/**
 * 竖排（左 / 右边）布局：没有横向空间放标题，所有卡一律图标卡（多窗口 App 每窗口一个图标，仍按组相邻），
 * 主轴改为 y；名称靠悬停气泡显示。超出可用高度时纵向滚动。
 */
export function layoutLane(items: StripItem[], m: Metrics, available: number, edge: Position | undefined): StripLayout {
  if (!isVertical(edge)) return layoutStrip(items, m, available);
  return layoutStrip(items.map((c) => ({ ...c, compact: true, natural: 0 })), m, available);
}

export type FitTier = "titled" | "icons" | "grouped" | "scroll";
export interface LaneFit { cards: Card[]; layout: StripLayout; tier: FitTier }

/** 同 App 的多窗口卡合成一张组卡（保持该 App 首张卡的位置）；单窗口、App 卡原样。 */
export function groupByWindows(cards: Card[]): Card[] {
  const byApp = new Map<string, Card[]>();
  for (const c of cards) if (c.kind === "window" && c.zone === "multi") byApp.set(c.bundleId, (byApp.get(c.bundleId) || []).concat(c));
  const out: Card[] = [];
  for (const c of cards) {
    const list = c.kind === "window" && c.zone === "multi" ? byApp.get(c.bundleId) : undefined;
    if (!list || list.length < 2) { out.push(c); continue; }
    if (list[0] !== c) continue;
    const windows = list.map(x => x.window!);
    out.push({ key: "g:" + c.bundleId, kind: "group", bundleId: c.bundleId, appName: c.appName, windows,
      window: windows.find(w => w.focused), compact: true, pinned: c.pinned, zone: "multi", running: true, launching: false });
  }
  return out;
}

/**
 * 卡片太多时逐级降级，而不是一上来就把标题压成两三个字或直接滚动：
 *   titled  标题压缩到仍可读的 labelMin；
 *   icons   全部改图标卡；
 *   grouped 同 App 多窗口合成一张带计数的组卡；
 *   scroll  仍放不下才滚动（两端渐隐）。
 * natural 为标题自然宽度（px），由视图测量。
 */
/** 升档回差（px）：标题长度会持续抖动（终端转圈字符、焦点切换），没有回差会在临界宽度来回跳档——卡片数忽多忽少、胶囊与图标交替闪烁。 */
export const FIT_HYSTERESIS = 40;
const TIER_RANK: Record<FitTier, number> = { titled: 0, icons: 1, grouped: 2, scroll: 3 };

export function fitLane(cards: Card[], m: Metrics, available: number, edge: Position | undefined, showTitles: boolean,
  natural: (c: Card) => number, previous?: FitTier): LaneFit {
  const lay = (list: Card[], titles: boolean) => layoutLane(list.map(c => ({ key: c.key, zone: c.zone, compact: !titles || c.compact, natural: titles && !c.compact ? natural(c) : 0 })), m, available, edge);
  // 比上一次更宽松的档位要多留回差才升；降档（放不下）立即生效。
  const room = (tier: FitTier) => available - (previous && TIER_RANK[tier] < TIER_RANK[previous] ? FIT_HYSTERESIS : 0);
  const titles = showTitles && !isVertical(edge) && cards.some(c => !c.compact);
  if (titles) { const layout = lay(cards, true); if (!layout.scroll && layout.contentW <= room("titled")) return { cards, layout, tier: "titled" }; }
  const icons = lay(cards, false);
  if (icons.contentW <= room("icons")) return { cards: titles ? cards.map(c => ({ ...c, compact: true })) : cards, layout: icons, tier: "icons" };
  const grouped = groupByWindows(cards).map(c => ({ ...c, compact: true }));
  const layout = lay(grouped, false);
  return { cards: grouped, layout, tier: layout.contentW <= room("grouped") ? "grouped" : "scroll" };
}

/** Retina 图标档位：CSS 尺寸 × 像素比向上取到宿主缓存档 32/64/128/256。 */
export function iconTier(cssPx: number, dpr: number): number {
  const need = Math.ceil((+cssPx || 0) * (+dpr || 1));
  for (const t of [32, 64, 128, 256]) if (t >= need) return t;
  return 256;
}

/* ---------- 文件区：固定文件夹 / 中转站 / 废纸篓 ---------- */

export const FOLDER_VIEWS: FolderView[] = ["auto", "fan", "grid", "list"];
export const DEFAULT_FOLDER = "~/Downloads";

/** 文件区状态（storage「files」）：从未保存过（null）默认固定「下载」；用户删光的空数组照原样。 */
export function normalizeFiles(raw: unknown): { folders: PinnedFolder[]; shelf: string[] } {
  if (raw == null || typeof raw !== "object") return { folders: [{ path: DEFAULT_FOLDER, view: "auto" }], shelf: [] };
  const r = raw as Record<string, unknown>;
  const seen = new Set<string>();
  const folders: PinnedFolder[] = [];
  for (const f of Array.isArray(r.folders) ? r.folders : []) {
    const p = f && typeof f.path === "string" ? f.path : "";
    if (!p || seen.has(p)) continue;
    seen.add(p);
    folders.push({ path: p, view: FOLDER_VIEWS.includes(f.view) ? f.view : "auto" });
  }
  const shelf: string[] = [];
  for (const p of Array.isArray(r.shelf) ? r.shelf : []) if (typeof p === "string" && p && !shelf.includes(p)) shelf.push(p);
  return { folders, shelf };
}

/** 中转站加入：新来的排最前，已有的挪到最前，不重复。 */
export function shelfAdd(shelf: string[] | undefined, paths: string[] | undefined): string[] {
  const uniq: string[] = [];
  for (const p of paths || []) if (typeof p === "string" && p && !uniq.includes(p)) uniq.push(p);
  return uniq.concat((shelf || []).filter((p) => !uniq.includes(p)));
}

/** 固定文件夹（配置 pinnedFolders）：null = 从未配置 → 默认「下载」；空数组照原样。 */
export function normalizeFolders(raw: unknown): PinnedFolder[] {
  if (raw == null) return [{ path: DEFAULT_FOLDER, view: "auto" }];
  return normalizeFiles({ folders: Array.isArray(raw) ? raw : [] }).folders;
}
export function foldersAdd(list: unknown, p: unknown): PinnedFolder[] {
  const cur = normalizeFolders(list || []);
  if (typeof p !== "string" || !p || cur.some((f) => f.path === p)) return cur;
  return cur.concat({ path: p, view: "auto" });
}
export function foldersRemove(list: unknown, p: string): PinnedFolder[] {
  return normalizeFolders(list || []).filter((f) => f.path !== p);
}
export function foldersSetView(list: unknown, p: string, view: string): PinnedFolder[] {
  const v: FolderView = (FOLDER_VIEWS as string[]).includes(view) ? (view as FolderView) : "auto";
  return normalizeFolders(list || []).map((f) => (f.path === p ? { path: f.path, view: v } : f));
}

export interface FileAreaItem { key: string; kind: "folder" | "shelf" | "trash" | string }

/** 文件区布局：文件夹组与「中转站 / 废纸篓」之间一道分隔线；无项时 width = 0。 */
export function layoutFiles(items: FileAreaItem[], m: Metrics): { items: Array<{ key: string; x: number; w: number }>; width: number; dividerX: number | null } {
  if (!items.length) return { items: [], width: 0, dividerX: null };
  const hasDivider = items.some((c) => c.kind === "folder") && items.some((c) => c.kind !== "folder");
  const out: Array<{ key: string; x: number; w: number }> = [];
  let x = m.pad;
  let dividerX: number | null = null;
  let prev: string | null = null;
  for (const c of items) {
    if (hasDivider && prev === "folder" && c.kind !== "folder") {
      dividerX = x + m.dividerW / 2;
      x += m.dividerW + m.gap;
    }
    out.push({ key: c.key, x, w: m.chipW });
    x += m.chipW + m.gap;
    prev = c.kind;
  }
  return { items: out, width: x - m.gap + m.pad, dividerX };
}

/** 任务条可用长度（主轴）：视口主轴长减两端留白、胶囊、文件区。 */
export function rowAvailable(viewportMain: number, m: Metrics, filesW: number): number {
  return viewportMain - 2 * m.outer - m.capsuleW - m.capsuleGap - (filesW > 0 ? filesW + m.capsuleGap : 0);
}

/** 整行居中：任务条 + 抽屉胶囊 + 文件区，返回各块主轴起点。 */
export function placeRow(viewportMain: number, m: Metrics, stripW: number, filesW: number): { stripX: number; capsuleX: number; filesX: number; total: number } {
  const total = stripW + m.capsuleGap + m.capsuleW + (filesW > 0 ? m.capsuleGap + filesW : 0);
  const stripX = Math.max(m.outer, (viewportMain - total) / 2);
  const capsuleX = stripX + stripW + m.capsuleGap;
  const filesX = capsuleX + m.capsuleW + m.capsuleGap;
  return { stripX, capsuleX, filesX, total };
}

export interface DropZone { kind: string; id: string; x: number; w: number; accepts?: boolean }

/** 外部文件拖放落区（主轴坐标）：两侧各放宽 slack，多个命中取中心最近的。 */
export function routeFileDrop(x: number, zones: DropZone[], slack?: number): { kind: string; id: string } | null {
  const s = slack || 0;
  let best: DropZone | null = null;
  let bestD = Infinity;
  for (const z of zones || []) {
    if (!z || z.accepts === false) continue;
    if (x < z.x - s || x > z.x + z.w + s) continue;
    const d = Math.abs(x - (z.x + z.w / 2));
    if (d < bestD) { best = z; bestD = d; }
  }
  return best ? { kind: best.kind, id: best.id } : null;
}

/** 原地形变配对：同一 App 的 App 卡（a:）与窗口卡（w:）一出一进时复用同一节点。返回 Map(旧键 → 新键)。 */
export function morphPairs(prev: Array<{ key: string; bundleId: string }>, next: Array<{ key: string; bundleId: string }>): Map<string, string> {
  const nextKeys = new Set(next.map((c) => c.key));
  const prevKeys = new Set(prev.map((c) => c.key));
  const bucket = (map: Map<string, string[]>, c: { key: string; bundleId: string }) => {
    if (!map.has(c.bundleId)) map.set(c.bundleId, []);
    map.get(c.bundleId)!.push(c.key);
  };
  const gone = new Map<string, string[]>();
  const born = new Map<string, string[]>();
  for (const c of prev) if (!nextKeys.has(c.key)) bucket(gone, c);
  for (const c of next) if (!prevKeys.has(c.key)) bucket(born, c);
  const out = new Map<string, string>();
  for (const [b, g] of gone) {
    const n = born.get(b);
    if (g.length === 1 && n && n.length === 1 && (g[0][0] === "a" || n[0][0] === "a")) out.set(g[0], n[0]);
  }
  return out;
}
