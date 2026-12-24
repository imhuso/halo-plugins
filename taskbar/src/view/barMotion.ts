// 任务栏稳定性动效：块重新居中滑动（叠加 FLIP）+ 卡片出现/离场。只写 transform / opacity。
import { useLayoutEffect, useRef } from "react";
import type { RefObject } from "react";
import { flipScale, resolveMotion } from "../shared/motion";
import type { Position } from "../shared/types";

const animatable = (el: Element | null): el is HTMLElement => !!el && typeof (el as HTMLElement).animate === "function";

/** 本次提交是否有块在滑动：useOverlay 下一次 collapse 据此让宿主按同参数动画原生玻璃。 */
export const glide: { pending: boolean } = { pending: false };

/**
 * 栏块（[data-bar]）宽度变化后整组重新居中，块起点会瞬移。每次提交后测量各块主轴起点：
 * 有位移时让块的首个子节点（内容层）从旧屏幕位置滑回 0。composite:add 使连续变化的位移叠加，
 * 被打断时从当前在途值接续，不回跳。ready=false（首批数据未到）只记录不播放，避免启动时整栏滑开。
 * 宿主以同时长同缓动动画原生玻璃（useOverlay 在 expand/collapse 上带 animate）。
 */
export function useBlockGlide(edge: Position, ready: boolean): void {
  const last = useRef<{ edge: Position; main: number; starts: number[]; ready: boolean } | null>(null);
  useLayoutEffect(() => {
    const blocks = Array.from(document.querySelectorAll<HTMLElement>("[data-bar]"));
    const starts = blocks.map(el => { const r = el.getBoundingClientRect(); return edge === "bottom" ? r.left : r.top; });
    const main = edge === "bottom" ? innerWidth : innerHeight;
    const prev = last.current;
    last.current = { edge, main, starts, ready };
    // 首批数据到齐的那次提交也只记录：只有之后的变化才滑动。
    if (!prev?.ready || prev.edge !== edge || prev.main !== main || prev.starts.length !== starts.length) return;
    const slide = resolveMotion(document.documentElement.classList.contains("reduced-motion")).slide;
    if (!slide.ms) return;
    const axis = edge === "bottom" ? "X" : "Y";
    blocks.forEach((block, i) => {
      const delta = prev.starts[i] - starts[i];
      const inner = block.firstElementChild;
      if (Math.abs(delta) < 0.25 || !animatable(inner)) return;
      glide.pending = true;
      const timing = { duration: slide.ms, easing: slide.ease };
      inner.animate([{ transform: `translate${axis}(${delta}px)` }, { transform: `translate${axis}(0px)` }], { ...timing, composite: "add" });
      // 离场残像在屏幕上原地淡出：抵消内容层的滑动（translate 0 → delta）。
      block.querySelectorAll<HTMLElement>(".ghost").forEach(ghost => ghost.animate([{ transform: `translate${axis}(0px)` }, { transform: `translate${axis}(${delta}px)` }], { ...timing, composite: "add", fill: "forwards" }));
    });
  });
}

/**
 * 卡片出现缩放淡入；离场节点由视图框架卸载后作为不可交互的残像放回原位，缩小淡出后移除。
 * 节点按 data-rk 识别；首批数据到齐前后（启动加载）都不播放。
 */
export function useCardPresence(lane: RefObject<HTMLElement>, ready: boolean): void {
  const last = useRef<{ nodes: Map<string, HTMLElement>; ready: boolean }>({ nodes: new Map(), ready: false });
  useLayoutEffect(() => {
    const host = lane.current;
    if (!host) return;
    const current = new Map<string, HTMLElement>();
    host.querySelectorAll<HTMLElement>(":scope > [data-rk]").forEach(el => current.set(el.dataset.rk!, el));
    const { nodes: prev, ready: wasReady } = last.current;
    last.current = { nodes: current, ready };
    if (!wasReady) return;
    const reduced = document.documentElement.classList.contains("reduced-motion");
    const motion = resolveMotion(reduced);
    for (const [key, el] of current) {
      if (prev.has(key)) continue;
      const body = el.querySelector(".body");
      if (!motion.enter.ms) continue;
      if (animatable(body)) body.animate(reduced ? [{ opacity: 0 }, { opacity: 1 }] : [{ opacity: 0, transform: "scale(0.82)" }, { opacity: 1, transform: "scale(1)" }], { duration: motion.enter.ms, easing: motion.enter.ease, fill: "backwards" });
      else if (animatable(el)) el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: motion.enter.ms, fill: "backwards" });
    }
    for (const [key, el] of prev) {
      if (current.has(key) || el.isConnected || !motion.exit.ms || !animatable(el)) continue;
      // 残像不再参与命中、拖放与无障碍树。
      el.removeAttribute("data-card");
      el.removeAttribute("data-rk");
      el.removeAttribute("tabindex");
      el.setAttribute("aria-hidden", "true");
      el.classList.add("ghost");
      el.classList.remove("drop-hot", "menu-target");
      host.append(el);
      const out = el.animate([{ opacity: 1 }, { opacity: 0 }], { duration: motion.exit.ms, easing: motion.exit.ease, fill: "forwards" });
      const body = el.querySelector(".body");
      if (!reduced && animatable(body)) body.animate([{ transform: "scale(1)" }, { transform: "scale(0.86)" }], { duration: motion.exit.ms, easing: motion.exit.ease, fill: "forwards" });
      out.onfinish = () => el.remove();
      out.oncancel = () => el.remove();
    }
  });
}

/**
 * 卡片主轴尺寸变化（标题卡变宽 / 变窄、图标卡⇄标题卡）不逐帧过渡布局：卡片宽度直接到终值，
 * 只让卡内不可交互的底板（.plate）从旧尺寸 scale 回 1，文字与图标不被拉伸。底板与相邻卡的让位滑动同时长同缓动，
 * 两侧边缘同步移动、不重叠。被打断时以底板当前在途缩放 × 上次布局尺寸作为起点，不回跳；
 * 图标卡变为标题卡时，新挂载的标题与标签页计数按 MOTION.label 在底板展开后淡入，避免先于底板越出边缘；
 * 已有标题只改字时不淡入，免得窗口标题频繁更新时闪烁。
 * 新出现的卡交给 useCardPresence；首批数据到齐前与减弱动态效果时不播放。
 */
export function useCardResize(lane: RefObject<HTMLElement>, edge: Position, ready: boolean): void {
  const last = useRef<{ sizes: Map<string, number>; ready: boolean; edge: Position }>({ sizes: new Map(), ready: false, edge });
  const running = useRef(new WeakMap<Element, Animation[]>());
  const seen = useRef(new WeakSet<Element>());
  useLayoutEffect(() => {
    const host = lane.current;
    if (!host) return;
    const vertical = edge !== "bottom";
    const { sizes: prev, ready: wasReady, edge: prevEdge } = last.current;
    const sizes = new Map<string, number>();
    const changes: Array<{ plate: HTMLElement; text: HTMLElement[]; scale: number }> = [];
    host.querySelectorAll<HTMLElement>(":scope > [data-rk]").forEach(el => {
      const body = el.querySelector<HTMLElement>(":scope > .body");
      if (!body) return;
      const size = vertical ? body.offsetHeight : body.offsetWidth;
      sizes.set(el.dataset.rk!, size);
      const before = prev.get(el.dataset.rk!);
      const plate = body.querySelector<HTMLElement>(":scope > .plate");
      if (before === undefined || Math.abs(before - size) < 0.5 || !plate || !animatable(plate)) return;
      // 在途缩放：底板与 .body 同框，两者外接矩形之比只剩底板自身的 scale（.body 的按下 / 拖入缩放被约掉）。
      const pr = plate.getBoundingClientRect(), br = body.getBoundingClientRect();
      const along = vertical ? [pr.height, br.height] : [pr.width, br.width];
      const inFlight = along[0] > 0 && along[1] > 0 ? along[0] / along[1] : 1;
      const text = Array.from(body.querySelectorAll<HTMLElement>(":scope > .label, :scope > .tab-count")).filter(t => !seen.current.has(t));
      changes.push({ plate, text, scale: flipScale(before * inFlight, size) });
    });
    host.querySelectorAll(":scope > [data-rk] > .body > .label, :scope > [data-rk] > .body > .tab-count").forEach(t => seen.current.add(t));
    last.current = { sizes, ready, edge };
    if (!wasReady || prevEdge !== edge || !changes.length) return;
    const motion = resolveMotion(document.documentElement.classList.contains("reduced-motion"));
    if (!motion.slide.ms) return;
    const axis = vertical ? "Y" : "X";
    for (const { plate, text, scale } of changes) {
      running.current.get(plate)?.forEach(a => a.cancel());
      const anims = [plate.animate([{ transform: `scale${axis}(${scale})` }, { transform: `scale${axis}(1)` }], { duration: motion.slide.ms, easing: motion.slide.ease })];
      if (motion.label.ms) for (const el of text) if (animatable(el)) anims.push(el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: motion.label.ms, delay: motion.label.delay, easing: motion.label.ease, fill: "backwards" }));
      running.current.set(plate, anims);
    }
  });
}
