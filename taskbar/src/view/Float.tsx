// 浮层外壳：挂 body、贴屏幕边一侧锚定（面板向内扩展时不位移）、只淡入淡出内容层（玻璃元素自身不做 transform）。
// data-ov 让 App 收集几何上报宿主：glass = 原生玻璃 + 可点；click = 只可点；tip = 只占扩展区。
import { useEffect, useLayoutEffect, useReducer, useRef, useState } from "react";
import type { CSSProperties, ReactNode } from "react";
import { createPortal } from "react-dom";
import clsx from "clsx";
import type { Position } from "../shared/types";
import { MOTION } from "../shared/motion";
import { floatStyle } from "./geometry";

import { useInvalidate } from "./OverlayContext";
import { logLatency } from "./latency";
import { useSyncExternalStore } from "react";
import { overlayOwner } from "./overlayOwner";

export interface FloatSize { main: number; cross: number }
export interface FloatPlace { a: number; c: number }

export interface FloatProps {
  open: boolean;
  edge: Position;
  kind: "glass" | "click" | "tip";
  radius: number;
  className: string;
  place: (size: FloatSize) => FloatPlace;
  children: ReactNode;
  filesFloat?: boolean;
  style?: CSSProperties;
  onMouseLeave?: () => void;
}

function fadeGhost(el: HTMLElement, ms: number): void {
  const ghost = el.cloneNode(true) as HTMLElement;
  ghost.removeAttribute("data-ov");
  ghost.setAttribute("aria-hidden", "true");
  ghost.style.pointerEvents = "none";
  document.body.append(ghost);
  if (typeof ghost.animate !== "function" || !ms) { ghost.remove(); return; }
  const anim = ghost.animate([{ opacity: 1 }, { opacity: 0 }], { duration: ms, easing: "ease-out", fill: "forwards" });
  anim.onfinish = () => ghost.remove();
  anim.oncancel = () => ghost.remove();
}

export function Float(props: FloatProps): JSX.Element | null {
  const { open, edge } = props;
  const owner = useSyncExternalStore(overlayOwner.subscribe, overlayOwner.get);
  const [mounted, setMounted] = useState(open);
  const [pos, setPos] = useState<FloatPlace | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  const invalidate = useInvalidate();
  const outMs = MOTION.floatOut.ms;
  const [, remeasure] = useReducer((n: number) => n + 1, 0);

  useEffect(() => {
    if (open) return;
    const t = setTimeout(() => setMounted(false), outMs);
    return () => clearTimeout(t);
  }, [open, outMs]);

  // 内容异步变化（文件夹读完、列表加载）不会让 Float 重渲染：自观察尺寸，重新定位并重报玻璃 / 命中区 / 展开高度，
  // 否则宿主沿用加载态的小几何——玻璃比内容小、顶部被裁、玻璃外的滚轮穿透到下层应用。
  const live = open || mounted;
  useEffect(() => {
    const el = ref.current;
    if (!live || !el || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => { remeasure(); invalidate(); });
    observer.observe(el);
    return () => observer.disconnect();
  }, [ref, live, invalidate]);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const size = edge === "bottom" ? { main: el.offsetWidth, cross: el.offsetHeight } : { main: el.offsetHeight, cross: el.offsetWidth };
    const next = props.place(size);
    if (!pos || pos.a !== next.a || pos.c !== next.c) setPos(next);
  }, [ref, edge, props, pos]);

  useLayoutEffect(() => {
    invalidate();
    if (open && pos) logLatency("float.local-visible-commit", performance.now(), props.className);
    return invalidate;
  }, [open, mounted, pos, invalidate, props.className]);

  // 玻璃浮层：DOM 当帧移除，而宿主的原生材质要等下一次桥接事务才撤，中间会露一帧「空玻璃」。
  // 移除时留一个不上报几何（无 data-ov）、不可点的残影淡出，自带 CSS 底盖住那一帧；气泡仍走自身淡出。
  const rendered = !(!open && props.kind === "tip" && owner) && !(!open && (!mounted || props.kind !== "tip"));
  const lastEl = useRef<HTMLDivElement | null>(null);
  useLayoutEffect(() => { if (rendered) lastEl.current = ref.current; });
  useLayoutEffect(() => {
    if (!rendered || props.kind !== "glass") return;
    return () => { if (lastEl.current) fadeGhost(lastEl.current, outMs); };
  }, [rendered]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!rendered) return null;
  const style: CSSProperties = { borderRadius: props.radius, ...props.style, ...(pos ? floatStyle(edge, pos.a, pos.c) : { left: 0, bottom: 0, visibility: "hidden" }) };
  return createPortal(
    <div
      ref={ref}
      className={clsx("float", props.className, props.kind === "glass" && "glassy", props.kind === "tip" && "tipf", open && "show")}
      style={style}
      data-ov={pos ? props.kind : undefined}
      data-radius={props.radius}
      data-files-float={props.filesFloat ? "" : undefined}
      onMouseLeave={props.onMouseLeave}
      onContextMenu={(e) => e.preventDefault()}
    >
      <div className="fc">{props.children}</div>
    </div>,
    document.body,
  );
}
