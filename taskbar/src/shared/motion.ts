// 任务栏动效：时长 / 缓动常量的唯一来源 + 纯函数几何（FLIP、三段式底板、扇形、网格）+ 可打断的出现 / 弹层状态机。
// 只产出 transform / opacity 的目标值，不碰布局属性。CSS 只引用 cssVars() 写出的 --m-* 变量。

export const EASE = {
  slide: "cubic-bezier(0.25, 0.9, 0.3, 1)", // 让位滑动：快起、软收
  spring: "cubic-bezier(0.32, 1.2, 0.6, 1)", // 入场 / 回弹：极轻过冲，避免“弹跳感”
  out: "cubic-bezier(0.4, 0, 1, 1)", // 退出：加速离场
  inOut: "cubic-bezier(0.42, 0, 0.58, 1)", // 堆栈展开 / 收回（同原生 easeInEaseOut）
  hover: "cubic-bezier(0.2, 0, 0, 1)",
} as const;

export interface MotionSpec {
  ms: number;
  ease?: string;
  delay?: number;
  stagger?: number;
  maxStagger?: number;
  scale?: number;
  rise?: number;
  maxMs?: number;
}

export type MotionKey =
  | "slide" | "enter" | "exit" | "hover" | "press" | "release" | "dot" | "label" | "float" | "floatOut"
  | "stack" | "stackOut" | "dropHot" | "absorb" | "gulp" | "swap" | "bounce";

export const MOTION: Record<MotionKey, MotionSpec> = {
  slide: { ms: 300, ease: EASE.slide }, // 卡片让位、底板伸缩、胶囊跟随
  enter: { ms: 260, ease: EASE.spring }, // 卡片 / 文件区项出现（缩放 + 淡入）
  exit: { ms: 180, ease: EASE.out }, // 卡片消失（缩放 + 淡出）
  hover: { ms: 120, ease: EASE.hover, scale: 1.04 }, // 悬停提亮 / 内层轻放大（命中区不变）
  press: { ms: 80, ease: EASE.out, scale: 0.93 }, // 按下回缩（只缩放内层，命中区不变）
  release: { ms: 220, ease: EASE.spring }, // 松手回弹
  dot: { ms: 180, ease: EASE.spring }, // 运行点出现 / 前台拉条
  label: { ms: 160, delay: 90, ease: EASE.hover }, // 标题在底板展开后淡入
  float: { ms: 200, ease: EASE.spring }, // 抽屉 / 中转站 / 引导浮层内容出现
  floatOut: { ms: 160, ease: EASE.out }, // 浮层内容收起
  stack: { ms: 250, ease: EASE.inOut, stagger: 16, maxStagger: 140 }, // 文件夹堆栈展开（扇形逐项错峰）
  stackOut: { ms: 200, ease: EASE.inOut, stagger: 10, maxStagger: 80 }, // 堆栈收回（反向错峰）
  dropHot: { ms: 160, ease: EASE.spring, scale: 1.14 }, // 拖入目标区放大高亮
  absorb: { ms: 320, ease: EASE.out }, // 文件落入废纸篓 / 中转站的吸入
  gulp: { ms: 280, ease: EASE.spring }, // 吸入后目标「咽下」回弹
  swap: { ms: 220, ease: EASE.hover }, // 废纸篓空 / 满图标交叉淡入
  bounce: { ms: 640, rise: 0.36, maxMs: 10000 }, // 启动中图标轻跳（高度 = 图标边长 × rise）
};

/** 减弱动态效果时的降级：位移 / 缩放全部瞬时，只保留短淡入淡出。 */
export function resolveMotion(reduced: boolean): Record<MotionKey, MotionSpec> {
  if (!reduced) return MOTION;
  const fade = (ms: number): MotionSpec => ({ ms, ease: "linear" });
  return {
    ...MOTION,
    slide: fade(0), enter: fade(140), exit: fade(120), dot: fade(120), release: fade(0),
    label: { ms: 120, delay: 0, ease: "linear" }, float: fade(140), floatOut: fade(120),
    stack: { ms: 160, ease: "linear", stagger: 0, maxStagger: 0 },
    stackOut: { ms: 120, ease: "linear", stagger: 0, maxStagger: 0 },
    dropHot: { ms: 120, ease: "linear", scale: 1 }, hover: { ...MOTION.hover, scale: 1 }, absorb: fade(0), gulp: fade(0),
    bounce: { ms: 0, rise: 0, maxMs: MOTION.bounce.maxMs },
  };
}

/** 常量 → CSS 变量（启动时写到 :root；CSS 只引用变量，不写死时长）。 */
export function cssVars(reduced: boolean): Record<string, string> {
  const mo = resolveMotion(reduced);
  const out: Record<string, string> = {};
  for (const k of Object.keys(mo) as MotionKey[]) {
    out["--m-" + k + "-ms"] = mo[k].ms + "ms";
    if (mo[k].ease) out["--m-" + k + "-ease"] = mo[k].ease as string;
    if (mo[k].delay != null) out["--m-" + k + "-delay"] = mo[k].delay + "ms";
  }
  out["--m-drop-scale"] = String(mo.dropHot.scale);
  out["--m-hover-scale"] = String(mo.hover.scale);
  out["--m-press-scale"] = String(mo.press.scale);
  return out;
}

/** 第 i 项（共 n 项）的错峰延迟：展开自下而上，收回自上而下；总错峰不超过 maxStagger。 */
export function staggerDelay(i: number, n: number, closing: boolean, reduced?: boolean): number {
  const mo = resolveMotion(!!reduced)[closing ? "stackOut" : "stack"];
  if (n <= 1 || !mo.stagger) return 0;
  const step = Math.min(mo.stagger, (mo.maxStagger as number) / (n - 1));
  const order = closing ? n - 1 - i : i;
  return Math.round(order * step);
}

/** 启动轻跳的升高（px）：图标边长 × rise；减弱动态效果时为 0。 */
export function bounceRise(iconSide: number, reduced: boolean): number {
  return Math.round(Math.max(0, +iconSide || 0) * (resolveMotion(reduced).bounce.rise as number) * 10) / 10;
}

/* ---------- FLIP ---------- */

/** 位移反演：元素已在 last，先放回 first 再过渡到 0。 */
export const flipTranslate = (firstX: number, lastX: number): number => firstX - lastX;
/** 宽度变化用 scaleX 反演。 */
export function flipScale(firstW: number, lastW: number): number {
  if (!(lastW > 0)) return 1;
  return Math.max(0, firstW) / lastW;
}

function fmt(v: number, d = 2): string {
  const p = Math.pow(10, d);
  return String(Math.round(v * p) / p);
}

/** 三段式底板：左右端帽定宽（= 圆角），中段以 PLATE_BASE 为基准 scaleX；坐标取到 0.5px。 */
export const PLATE_BASE = 100;
export function plateParts(x: number, w: number, r: number): { cap: number; left: string; mid: string; right: string } {
  const half = (v: number) => Math.round(v * 2) / 2;
  const W = Math.max(0, half(w));
  const X = half(x);
  const cap = Math.max(0, Math.min(half(r), W / 2));
  const mid = Math.max(0, W - 2 * cap);
  return {
    cap,
    left: "translateX(" + fmt(X) + "px)",
    mid: "translateX(" + fmt(X + cap) + "px) scaleX(" + fmt(mid / PLATE_BASE, 5) + ")",
    right: "translateX(" + fmt(X + W - cap) + "px)",
  };
}

export interface Box { x: number; y: number; w: number; h: number }

/** 从锚点缩放展开：元素最终占 to 矩形，求起始 translate + 等比 scale（transform-origin 为元素中心）。 */
export function zoomFrom(from: Box, to: Box): { dx: number; dy: number; s: number; css: string } {
  if (!(to.w > 0 && to.h > 0)) return { dx: 0, dy: 0, s: 1, css: "none" };
  const s = Math.max(0.05, Math.min(1, Math.min(from.w / to.w, from.h / to.h)));
  const dx = (from.x + from.w / 2) - (to.x + to.w / 2);
  const dy = (from.y + from.h / 2) - (to.y + to.h / 2);
  return { dx, dy, s, css: "translate(" + fmt(dx) + "px, " + fmt(dy) + "px) scale(" + fmt(s, 4) + ")" };
}

/* ---------- 扇形：64pt 项沿半径 3000 的圆向上排开，每项顺着圆切向转一点 ---------- */

export const FAN = { item: 64, radius: 3000, labelFont: 13, labelPad: 13, labelMinH: 26, labelGap: 5, labelMaxW: 420 };

/** 第一项中心相对图标中心的升高，随图标边长线性变化。 */
export const fanRise = (iconSide: number): number => 67 + (iconSide - 25.5) * 0.867;

/** 各项相对图标中心的 { dx（偏离主轴）, dy（沿栏的法向，向屏内为正）, deg }。 */
export function fanLayout(n: number, iconSide: number): Array<{ dx: number; dy: number; deg: number }> {
  const rise = fanRise(iconSide);
  const R = FAN.radius;
  const out: Array<{ dx: number; dy: number; deg: number }> = [];
  for (let i = 0; i < n; i++) {
    const t = rise + FAN.item * i;
    out.push({ dx: R - Math.sqrt(R * R - t * t), dy: t, deg: Math.asin(t / R) * 180 / Math.PI });
  }
  return out;
}

/** 扇形最多可放的项数（含顶部「在 Finder 中打开 / 还有 N 项」）：舞台 = 0.8 ×（屏长 − 栏厚）。 */
export function fanSlots(screenH: number, barH: number): number {
  const stage = Math.floor(0.8 * Math.max(0, screenH - barH));
  return Math.max(1, Math.floor(stage / FAN.item));
}

export type StackView = "fan" | "grid" | "list";

/** 视图形式解析：auto 在「项数 + 1 ≤ 槽数」时扇形，否则网格；扇形放不下时截断。 */
export function resolveStackView(mode: string, count: number, slots: number): { view: StackView; shown: number; hidden: number } {
  const n = Math.max(0, count | 0);
  if (mode === "grid" || mode === "list") return { view: mode, shown: n, hidden: 0 };
  if (mode !== "fan" && n + 1 > slots) return { view: "grid", shown: n, hidden: 0 };
  if (n + 1 <= slots) return { view: "fan", shown: n, hidden: 0 };
  const shown = Math.max(0, slots - 1);
  return { view: "fan", shown, hidden: n - shown };
}

/* ---------- 网格：128 格、100 图标、两侧 17、标题行 32、底 12、圆角 26 ---------- */

export const GRID = { cell: 128, icon: 100, iconTop: 6, label: 13, labelW: 120, labelH: 16, side: 17, header: 32, bottom: 12, radius: 26, margin: 31, maxCols: 7, maxRows: 4 };

export function gridDims(count: number, viewportW: number, stageH: number): { cols: number; rows: number; visibleRows: number; scroll: boolean; width: number; height: number } {
  const n = Math.max(0, count | 0);
  const fit = Math.floor((viewportW - 2 * GRID.margin - 2 * GRID.side) / GRID.cell);
  const share = Math.floor((0.7 * viewportW - 2 * GRID.side) / GRID.cell);
  const maxCols = Math.max(1, Math.min(GRID.maxCols, fit, Math.max(3, share)));
  const cols = Math.max(1, Math.min(maxCols, n <= 3 ? n : Math.max(3, Math.ceil(Math.sqrt(n)))));
  const rows = Math.max(1, Math.ceil(n / cols));
  const fitRows = Math.max(1, Math.floor((stageH - GRID.header - GRID.bottom) / GRID.cell));
  const visibleRows = Math.min(rows, GRID.maxRows, fitRows);
  return {
    cols, rows, visibleRows, scroll: rows > visibleRows,
    width: 2 * GRID.side + cols * GRID.cell,
    height: GRID.header + visibleRows * GRID.cell + GRID.bottom,
  };
}

/* ---------- 状态机：离场中被重新需要时立即复活；弹层开合可被反向打断 ---------- */

export interface Timers {
  set(fn: () => void, ms: number): unknown;
  clear(id: unknown): void;
}
const realTimers: Timers = {
  set: (fn, ms) => setTimeout(fn, ms),
  clear: (id) => clearTimeout(id as ReturnType<typeof setTimeout>),
};

export interface Presence {
  readonly state: "present" | "leaving" | "gone";
  show(): boolean;
  leave(onGone?: () => void): void;
}

/** 单个节点的出现 / 离场：present → leaving →(exitMs 后) gone；leaving 中 show() 取消移除并回到 present。 */
export function createPresence(exitMs: number, timers?: Timers): Presence {
  const t = timers || realTimers;
  let state: Presence["state"] = "present";
  let timer: unknown = null;
  return {
    get state() { return state; },
    show() {
      if (state === "gone") return false;
      if (timer != null) { t.clear(timer); timer = null; }
      const revived = state === "leaving";
      state = "present";
      return revived;
    },
    leave(onGone) {
      if (state !== "present") return;
      state = "leaving";
      timer = t.set(() => { timer = null; if (state === "leaving") { state = "gone"; if (onGone) onGone(); } }, exitMs);
    },
  };
}

export interface PopoverHooks {
  onOpenStart?(resumed: boolean): void;
  onOpened?(): void;
  onCloseStart?(): void;
  onClosed?(): void;
}
export interface Popover {
  readonly state: "closed" | "opening" | "open" | "closing";
  readonly visible: boolean;
  open(): boolean;
  close(): boolean;
  toggle(): boolean;
}

/** 弹层开合：closed → opening → open → closing → closed；过渡中被反向打断时直接切换并作废上一段的完成回调。 */
export function createPopover(openMs: number, closeMs: number, hooks?: PopoverHooks, timers?: Timers): Popover {
  const t = timers || realTimers;
  const h = hooks || {};
  let state: Popover["state"] = "closed";
  let timer: unknown = null;
  let epoch = 0;
  const settle = (next: Popover["state"], ms: number, done?: () => void) => {
    if (timer != null) t.clear(timer);
    const my = ++epoch;
    timer = t.set(() => { if (my !== epoch) return; timer = null; state = next; if (done) done(); }, ms);
  };
  const api: Popover = {
    get state() { return state; },
    get visible() { return state === "opening" || state === "open"; },
    open() {
      if (state === "open" || state === "opening") return false;
      const resumed = state === "closing";
      state = "opening";
      h.onOpenStart?.(resumed);
      settle("open", openMs, h.onOpened);
      return true;
    },
    close() {
      if (state === "closed" || state === "closing") return false;
      state = "closing";
      h.onCloseStart?.();
      settle("closed", closeMs, h.onClosed);
      return true;
    },
    toggle() { return api.visible ? api.close() : api.open(); },
  };
  return api;
}
