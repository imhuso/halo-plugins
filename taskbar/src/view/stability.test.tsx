// @vitest-environment jsdom
// r7 稳定性回归：块重新居中 FLIP 与宿主玻璃同参数、卡片出现/离场、卡片尺寸变化只缩放底板、玻璃浮层同帧消失、废纸篓图标不闪兜底线稿。
import { act, useLayoutEffect, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { glide, useBlockGlide, useCardPresence, useCardResize } from "./barMotion";
import { useOverlay } from "./useOverlay";
import { Float } from "./Float";
import { OverlayCtx } from "./OverlayContext";
import { TrashIcon } from "./files/TrashIcon";
import { useRef } from "react";

let root: Root, container: HTMLDivElement;
const animations: Array<{ el: Element; frames: Keyframe[]; options: KeyframeAnimationOptions }> = [];
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  animations.length = 0;
  glide.pending = false;
  Object.defineProperty(HTMLElement.prototype, "animate", { configurable: true, value: function (this: Element, frames: Keyframe[], options: KeyframeAnimationOptions) { animations.push({ el: this, frames, options }); return { onfinish: null, oncancel: null, cancel() {} }; } });
  container = document.createElement("div"); document.body.append(container); root = createRoot(container);
});
afterEach(() => { act(() => root.unmount()); container.remove(); vi.unstubAllGlobals(); delete (HTMLElement.prototype as { animate?: unknown }).animate; document.documentElement.className = ""; });

function rectAt(left: number, width: number): DOMRect { return { left, top: 0, width, height: 54, right: left + width, bottom: 54, x: left, y: 0, toJSON: () => ({}) } as DOMRect; }

function Bar({ start, ready }: { start: number; ready: boolean }) {
  useBlockGlide("bottom", ready);
  const invalidate = useOverlay("bottom", 60, 3);
  // 与 App 一致：布局变化后重报几何
  useLayoutEffect(() => invalidate(), [invalidate, start]);
  return <OverlayCtx.Provider value={invalidate}><div data-bar="" data-start={start} ref={el => { if (el) el.getBoundingClientRect = () => rectAt(Number(el.dataset.start), 100); }}><div className="track" /></div></OverlayCtx.Provider>;
}

it("re-centered bar block glides its content and asks the host to animate the glass with the same timing", async () => {
  const collapse = vi.fn(async () => ({ ok: true }));
  Object.assign(window, { halo: { edgebar: { collapse, expand: vi.fn(), backdrop: vi.fn() }, on: vi.fn(() => () => {}), log: vi.fn(), toast: vi.fn() } });
  await act(async () => root.render(<Bar start={500} ready={false} />));
  await act(async () => root.render(<Bar start={500} ready />));
  expect(animations).toHaveLength(0);
  await act(async () => root.render(<Bar start={480} ready />));
  const slide = animations.find(a => a.el.classList.contains("track"));
  expect(slide?.frames[0]).toEqual({ transform: "translateX(20px)" });
  expect(slide?.options).toMatchObject({ duration: 300, composite: "add" });
  // 之后的 collapse 带同参数 animate
  const [params] = collapse.mock.lastCall as unknown as [{ animate?: unknown }];
  expect(params.animate).toEqual({ ms: 300, ease: [0.25, 0.9, 0.3, 1] });
});

function Lane({ keys, ready }: { keys: string[]; ready: boolean }) {
  const lane = useRef<HTMLDivElement>(null);
  useCardPresence(lane, ready);
  return <div ref={lane}>{keys.map(k => <div key={k} data-rk={k} data-card={k} className="card"><div className="body" /></div>)}</div>;
}

it("new cards scale in, removed cards stay as non-interactive ghosts while fading out", async () => {
  await act(async () => root.render(<Lane keys={["a", "b"]} ready={false} />));
  await act(async () => root.render(<Lane keys={["a", "b"]} ready />));
  expect(animations).toHaveLength(0);
  await act(async () => root.render(<Lane keys={["a", "c"]} ready />));
  expect(animations.some(a => a.el.className === "body" && a.el.parentElement?.dataset.rk === "c")).toBe(true);
  const ghost = container.querySelector(".card.ghost");
  expect(ghost).not.toBeNull();
  expect(ghost!.hasAttribute("data-card")).toBe(false);
  expect(ghost!.getAttribute("aria-hidden")).toBe("true");
});

type Spec = { w: number; title?: string };
function Sized({ cards, ready }: { cards: Record<string, Spec>; ready: boolean }) {
  const lane = useRef<HTMLDivElement>(null);
  useCardResize(lane, "bottom", ready);
  // jsdom 不做布局：用 data-w 充当 .body 的布局宽度
  return <div ref={lane}>{Object.entries(cards).map(([k, c]) => <div key={k} data-rk={k} className="card" style={{ width: c.w }}><div className="body" data-w={c.w} ref={el => { if (el) Object.defineProperty(el, "offsetWidth", { configurable: true, get: () => Number(el.dataset.w) }); }}><span className="plate" />{c.title && <span className="label">{c.title}</span>}</div></div>)}</div>;
}
const animOf = (cls: string, rk: string) => animations.find(a => a.el.classList.contains(cls) && a.el.closest<HTMLElement>("[data-rk]")?.dataset.rk === rk);

it("card size changes jump the layout and only scale the plate back from the old size with the slide timing", async () => {
  await act(async () => root.render(<Sized cards={{ a: { w: 100, title: "x" }, b: { w: 40 } }} ready={false} />));
  await act(async () => root.render(<Sized cards={{ a: { w: 100, title: "x" }, b: { w: 40 } }} ready />));
  expect(animations).toHaveLength(0);
  await act(async () => root.render(<Sized cards={{ a: { w: 120, title: "xy" }, b: { w: 120, title: "y" } }} ready />));
  const grow = animOf("plate", "a");
  expect(grow?.frames[1]).toEqual({ transform: "scaleX(1)" });
  expect(parseFloat(/scaleX\(([^)]+)\)/.exec(String(grow?.frames[0]?.transform))![1]!)).toBeCloseTo(100 / 120);
  expect(grow?.options).toMatchObject({ duration: 300 });
  // 已有标题只改字不淡入；图标卡变标题卡时新标题在底板展开后淡入
  expect(animOf("label", "a")).toBeUndefined();
  expect(animOf("plate", "b")).toBeDefined();
  expect(animOf("label", "b")?.frames[0]).toEqual({ opacity: 0 });
});

it("card size changes do not animate under reduced motion", async () => {
  document.documentElement.classList.add("reduced-motion");
  await act(async () => root.render(<Sized cards={{ a: { w: 100, title: "x" } }} ready />));
  await act(async () => root.render(<Sized cards={{ a: { w: 100, title: "x" } }} ready />));
  await act(async () => root.render(<Sized cards={{ a: { w: 140, title: "x" } }} ready />));
  expect(animations).toHaveLength(0);
});

function Overlay({ open, kind }: { open: boolean; kind: "glass" | "tip" }) {
  return <Float open={open} edge="bottom" kind={kind} radius={10} className="probe" place={() => ({ a: 10, c: 70 })}>x</Float>;
}

it("glass floats stop reporting geometry in the same commit and leave only an inert fading ghost, tips fade", async () => {
  await act(async () => root.render(<Overlay open kind="glass" />));
  expect(document.querySelector(".probe[data-ov]")).not.toBeNull();
  await act(async () => root.render(<Overlay open={false} kind="glass" />));
  expect(document.querySelector(".probe[data-ov]")).toBeNull();
  const ghost = document.querySelector(".probe");
  if (ghost) { expect(ghost.getAttribute("aria-hidden")).toBe("true"); expect((ghost as HTMLElement).style.pointerEvents).toBe("none"); ghost.remove(); }
  await act(async () => root.render(<Overlay open kind="tip" />));
  await act(async () => root.render(<Overlay open={false} kind="tip" />));
  expect(document.querySelector(".probe")).not.toBeNull();
});

function Trash() {
  const [empty, setEmpty] = useState(true);
  return <><button onClick={() => setEmpty(e => !e)}>t</button><TrashIcon empty={empty} src={empty ? "data:empty" : "data:full"} /></>;
}

it("trash keeps the previous system icon until the next one is decoded, never flashing the fallback glyph", async () => {
  let release: () => void = () => {};
  const pending = new Promise<void>(r => { release = r; });
  vi.stubGlobal("Image", class { src = ""; decode() { return this.src === "data:full" ? pending : Promise.resolve(); } });
  await act(async () => root.render(<Trash />));
  expect(container.querySelector("svg")).toBeNull();
  expect(container.querySelector("img")?.getAttribute("src")).toBe("data:empty");
  await act(async () => container.querySelector("button")!.click());
  const visible = () => Array.from(container.querySelectorAll<HTMLElement>(".fz-trash-layer")).filter(el => el.style.opacity === "1");
  expect(visible()).toHaveLength(1);
  expect(visible()[0].querySelector("img")?.getAttribute("src")).toBe("data:empty");
  await act(async () => { release(); await pending; });
  expect(visible()[0].querySelector("img")?.getAttribute("src")).toBe("data:full");
  expect(container.querySelector("svg")).toBeNull();
});
