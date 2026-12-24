import { useCallback, useEffect, useLayoutEffect, useRef } from "react";
import { resolveMotion } from "../shared/motion";
import { glide } from "./barMotion";
import { overlayCommit, toEdge } from "./geometry";
import { halo, run } from "./host";
import { traceBridge } from "./latency";
import type { Position } from "../shared/types";

/** 气泡所需的额外高度（间距 8 + 气泡约 24 + 余量 12）：进栏即预留，气泡出现时面板已是终态尺寸。 */
const TIP_ROOM = 44;
/** 面板打开时额外预留的高度：约容纳一个 6 行右键菜单。 */
const PANEL_ROOM = 160;

/** ready 之前不上报：页面还在用默认配置、空快照渲染，此时的玻璃形状（甚至贴边方向）是错的，上报会先闪一帧错形再跳。 */
export function useOverlay(edge: Position, extent: number, displayId: number | null, ready = true): () => void {
  const signature = useRef("");
  const queued = useRef(false);
  // 指针在栏上期间保持的展开高度（见 overlayCommit 的 hold）。
  const hold = useRef(0);
  const lastExtent = useRef(0);
  // 面板/菜单打开期间高度只增不减：每次缩放 WKWebView 都可能画出一帧旧位置的内容（表现为右键、开菜单时布局跳一下）。
  const panelOpen = useRef(false);
  const inBar = useRef(false);
  const releaseTimer = useRef<number | undefined>(undefined);
  const latest = useRef<() => void>(() => {});
  // 弹层全部关闭且指针不在栏上时才收回高度。
  const scheduleRelease = useCallback(() => {
    if (releaseTimer.current !== undefined || panelOpen.current) return;
    releaseTimer.current = window.setTimeout(() => { releaseTimer.current = undefined; if (panelOpen.current || inBar.current) return; hold.current = 0; latest.current(); }, 280);
  }, []);
  const invalidate = useCallback(() => {
    if (queued.current) return;
    queued.current = true;
    // Coalesce the complete layout commit without waiting an animation frame.
    queueMicrotask(() => {
      queued.current = false;
      if (!ready) return;
      const collect = (selector: string) => Array.from(document.querySelectorAll<HTMLElement>(selector)).map(el => ({ g: toEdge(el.getBoundingClientRect(), edge, innerWidth, innerHeight), radius: Number(el.dataset.radius || 16), glass: el.dataset.ov !== "tip" && el.dataset.ov !== "click", clickable: el.dataset.ov !== "tip" }));
      const bar = collect("[data-bar]"), floats = collect("[data-ov]");
      const wasOpen = panelOpen.current;
      panelOpen.current = floats.some(f => f.clickable);
      let commit = overlayCommit(bar, floats, edge, extent, hold.current);
      if (panelOpen.current) {
        // 打开即一次性预留 PANEL_ROOM：其后弹出的右键菜单、子菜单多半落在预留区内，不必再扩。
        const limit = (edge === "bottom" ? screen.availHeight : screen.availWidth) || commit.extent;
        const peak = Math.min(limit, Math.max(hold.current, commit.extent + (wasOpen ? 0 : PANEL_ROOM)));
        if (peak > commit.extent) { hold.current = peak; commit = overlayCommit(bar, floats, edge, extent, peak); }
      } else if (wasOpen && hold.current && !inBar.current) scheduleRelease();
      if (hold.current) hold.current = Math.max(hold.current, commit.extent);
      lastExtent.current = commit.extent;
      const next = JSON.stringify(commit);
      const glided = glide.pending;
      glide.pending = false;
      if (next === signature.current) return;
      signature.current = next;
      const target = displayId === null ? {} : { displayId };
      // 栏块重新居中时网页内容在做 FLIP：让宿主以同时长同缓动滑动原生玻璃，两者逐帧一致（悬停气泡期间面板处于上扩态，同样需要）。
      const slide = resolveMotion(document.documentElement.classList.contains("reduced-motion")).slide;
      const ease = slide.ease?.match(/-?[\d.]+/g)?.map(Number);
      const animate = glided && slide.ms && ease?.length === 4 ? { animate: { ms: slide.ms, ease: ease as [number, number, number, number] } } : {};
      if (commit.mode === "expand") void run(traceBridge("edgebar.expand.rtt", () => halo().edgebar.expand({ ...target, height: commit.extent, rects: commit.rects, backdrop: commit.backdrop, keyboard: commit.keyboard, ...animate })));
      else void run(traceBridge("edgebar.collapse.rtt", () => halo().edgebar.collapse({ ...target, backdrop: commit.backdrop, ...animate })));
    });
  }, [edge, extent, displayId, ready, scheduleRelease]);
  useEffect(() => { latest.current = invalidate; }, [invalidate]);
  useLayoutEffect(() => {
    signature.current = "";
    const observer = new ResizeObserver(invalidate);
    observer.observe(document.body);
    document.querySelectorAll("[data-bar]").forEach(el => observer.observe(el));
    invalidate();
    // 进入栏：锁住当前（或之后出现的气泡撑开的）高度；离开栏一小段时间后再收回，划出又划回不抖。
    const over = (e: PointerEvent) => {
      inBar.current = !!(e.target as Element | null)?.closest?.("[data-bar]");
      if (inBar.current) { window.clearTimeout(releaseTimer.current); releaseTimer.current = undefined; if (!hold.current) { hold.current = Math.max(lastExtent.current, extent + TIP_ROOM); invalidate(); } return; }
      if (hold.current) scheduleRelease();
    };
    const leave = () => { inBar.current = false; if (hold.current) scheduleRelease(); };
    document.addEventListener("pointerover", over);
    const offExit = halo().on("edgebar.pointerExit", leave);
    document.documentElement.addEventListener("pointerleave", leave);
    return () => { offExit(); observer.disconnect(); window.clearTimeout(releaseTimer.current); releaseTimer.current = undefined; document.removeEventListener("pointerover", over); document.documentElement.removeEventListener("pointerleave", leave); };
  }, [invalidate, extent, scheduleRelease]);
  return invalidate;
}
