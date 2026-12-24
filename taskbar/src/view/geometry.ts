// 栏坐标系（edge space）：a = 沿栏主轴的起点，la = 主轴长度；c = 离屏幕边的距离，lc = 法向厚度。
// 栏与浮层都锚定在屏幕边一侧，所以无论面板是否扩展，DOM 矩形换算出的 edge space 都不变。
import type { Position } from "../shared/types";

export interface EdgeRect { a: number; la: number; c: number; lc: number }
export interface PanelRect { x: number; y: number; w: number; h: number }

export interface OverlayEntry {
  g: EdgeRect;
  radius: number;
  /** 宿主在此画原生玻璃 + hairline */
  glass: boolean;
  /** 鼠标可点（悬停气泡不可点） */
  clickable: boolean;
}

/** 0.5px 取整：宿主再按设备像素对齐，这里避免小数抖动。 */
export const half = (v: number): number => Math.round(v * 2) / 2;

/** DOM 矩形（视口坐标）→ edge space。 */
export function toEdge(r: { left: number; top: number; width: number; height: number }, edge: Position, vw: number, vh: number): EdgeRect {
  if (edge === "left") return { a: r.top, la: r.height, c: r.left, lc: r.width };
  if (edge === "right") return { a: r.top, la: r.height, c: vw - (r.left + r.width), lc: r.width };
  return { a: r.left, la: r.width, c: vh - (r.top + r.height), lc: r.height };
}

/** edge space → 面板坐标（左上原点、y 向下），extent 为面板法向厚度。 */
export function toPanel(g: EdgeRect, edge: Position, extent: number): PanelRect {
  const r = edge === "left"
    ? { x: g.c, y: g.a, w: g.lc, h: g.la }
    : edge === "right"
      ? { x: extent - (g.c + g.lc), y: g.a, w: g.lc, h: g.la }
      : { x: g.a, y: extent - (g.c + g.lc), w: g.la, h: g.lc };
  return { x: half(r.x), y: half(r.y), w: half(r.w), h: half(r.h) };
}

/** 浮层定位样式：主轴起点 + 离边距离。 */
export function floatStyle(edge: Position, a: number, c: number): Record<string, number> {
  if (edge === "left") return { top: half(a), left: half(c) };
  if (edge === "right") return { top: half(a), right: half(c) };
  return { left: half(a), bottom: half(c) };
}

/** 主轴居中锚定并夹在视口内。 */
export function clampMain(center: number, len: number, mainLen: number, margin = 8): number {
  return Math.max(margin, Math.min(mainLen - len - margin, center - len / 2));
}

export interface OverlayCommit {
  mode: "collapse" | "expand";
  extent: number;
  backdrop: Array<PanelRect & { radius: number; kind: "bar" | "popup" }>;
  rects: PanelRect[];
  /** 有可交互浮层时才让宿主接管 Esc/方向键；只有悬停气泡时不接管，否则会吞掉前台应用的按键 */
  keyboard: boolean;
}

const MAX_RECTS = 16;
const FLOAT_MARGIN = 24;

/**
 * 栏块 + 浮层 → 一次宿主提交。无浮层：collapse 并上报栏块玻璃；有浮层：面板向内扩到最远浮层 + 12，
 * 玻璃 = 栏块 + 玻璃浮层，可点区 = 栏块 + 可点浮层。
 */
export function overlayCommit(bar: OverlayEntry[], floats: OverlayEntry[], edge: Position, collapsedExtent: number, hold = 0): OverlayCommit {
  // hold：指针仍在栏上时保持的最小展开高度。气泡出现/消失、点击关闭气泡都不再改面板尺寸——
  // 面板每次缩放 WKWebView 都可能画出一帧旧内容，表现为点击、划过卡片时闪烁。
  const open = floats.length > 0 || hold > collapsedExtent;
  // 浮层外再留 FLOAT_MARGIN：弹层投影朝屏幕内侧扩散，余量不够会被面板边缘切成直线。
  const extent = open ? Math.ceil(Math.max(collapsedExtent, hold - FLOAT_MARGIN, ...floats.map((f) => f.g.c + f.g.lc)) + FLOAT_MARGIN) : collapsedExtent;
  const conv = (e: OverlayEntry, kind: "bar" | "popup") => ({ ...toPanel(e.g, edge, extent), radius: Math.min(e.radius, Math.min(e.g.la, e.g.lc) / 2), kind });
  const backdrop = bar.filter(e => e.g.la > 0 && e.g.lc > 0).map(e => conv(e, "bar")).concat(floats.filter(e => e.glass && e.g.la > 0 && e.g.lc > 0).map(e => conv(e, "popup"))).slice(0, MAX_RECTS);
  const rects = bar.concat(floats.filter((f) => f.clickable)).filter((e) => e.g.la > 0).map((e) => toPanel(e.g, edge, extent)).slice(0, MAX_RECTS);
  return { mode: open ? "expand" : "collapse", extent, backdrop, rects, keyboard: floats.some((f) => f.clickable) };
}

/**
 * 栏上的右键菜单锚点：从栏块朝屏幕内侧的外缘弹出（同原生 Dock），主轴取指针位置；
 * 若在指针处弹出，菜单会压住栏里的图标与角标。
 */
export function barMenuAnchor(target: Element | null, clientX: number, clientY: number, edge: Position): { x: number; y: number } {
  const bar = (target?.closest("[data-bar]") || document.querySelector("[data-bar]"))?.getBoundingClientRect();
  if (!bar) return { x: clientX, y: clientY };
  const gap = 6;
  return edge === "left" ? { x: bar.right + gap, y: clientY } : edge === "right" ? { x: bar.left - gap, y: clientY } : { x: clientX, y: bar.top - gap };
}

/** 抽屉弹层：主轴对胶囊居中，只在屏幕两端夹紧；离边距离取胶囊外缘再留 12px。 */
export function drawerPlace(anchor: EdgeRect, size: { main: number; cross: number }, mainLength: number): { a: number; c: number } {
  return { a: clampMain(anchor.a + anchor.la / 2, size.main, mainLength), c: anchor.c + anchor.lc + 12 };
}
