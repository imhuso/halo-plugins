// 右键菜单走宿主原生 NSMenu（halo.menu.popup）：本地只保留菜单树与回调，序列化后交给宿主弹出，
// 按返回的 id 在本地树里找到 onSelect 执行；懒加载子菜单由宿主经 menu.loadChildren 回来取。
// 同时对外提供「是否有菜单打开」，悬停气泡与 Esc 逐层退出据此让位。
import { isValidElement, type ReactNode } from "react";
import type { HaloWeb } from "../../../.halo/app/sdk/web/halo";
import type { Position } from "../shared/types";
import { halo, quiet, run } from "./host";

export interface MenuItem {
  id: string;
  label?: ReactNode;
  shortcut?: string;
  danger?: boolean;
  disabled?: boolean;
  separator?: boolean;
  checked?: boolean;
  children?: MenuItem[];
  loadChildren?: () => Promise<MenuItem[]>;
  onSelect?: () => void | Promise<void>;
}

/** 弹出位置（视口 CSS px）。center 让菜单在主轴上以该点居中（组卡窗口列表对卡片居中）。 */
export interface MenuAnchor { x: number; y: number; center?: boolean }

/** 菜单从锚点朝屏幕内侧展开：底栏往上、左栏往右、右栏往左，不压住栏本身。 */
const PLACEMENT = { bottom: "above", left: "right", right: "left" } as const;

type WireItem = Parameters<HaloWeb["menu"]["popup"]>[0]["items"][number];

/** 预取懒加载子项的等待上限：期间就绪的直接内联，超时的交给宿主展开时再回填。 */
const PREFETCH_MS = 30;

let active: object | null = null;
const listeners = new Set<() => void>();
const setActive = (session: object | null): void => { active = session; listeners.forEach(fn => fn()); };

export const menuOpen = {
  subscribe(fn: () => void): () => void { listeners.add(fn); return () => listeners.delete(fn); },
  get: (): boolean => active !== null,
};

/** ReactNode 标签取纯文本：原生菜单只显示文字。 */
export function labelText(node: ReactNode): string {
  if (node === null || node === undefined || typeof node === "boolean") return "";
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(labelText).join("");
  if (isValidElement<{ children?: ReactNode }>(node)) return labelText(node.props.children);
  return "";
}

interface Session {
  /** 序列化 id → 本地项：id 按在树中的路径生成，不同层级重名的业务 id 也不会撞。 */
  index: Map<string, MenuItem>;
  /** 预取中的懒加载子项，宿主来取时复用同一次请求。 */
  pending: Map<string, Promise<MenuItem[]>>;
  /** 已在预取窗口内就绪的子项。 */
  ready: Map<string, MenuItem[]>;
}

function serialize(items: MenuItem[], prefix: string, session: Session): WireItem[] {
  return items.map((item, i) => {
    const id = prefix ? `${prefix}.${i}` : String(i);
    if (item.separator) return { id, separator: true };
    session.index.set(id, item);
    const wire: WireItem = { id, label: labelText(item.label) };
    if (item.shortcut) wire.shortcut = item.shortcut;
    if (item.checked) wire.checked = true;
    if (item.disabled) wire.disabled = true;
    if (item.danger) wire.danger = true;
    const loaded = item.children || session.ready.get(id);
    if (loaded) wire.children = serialize(loaded, id, session);
    else if (item.loadChildren) wire.lazy = true;
    return wire;
  });
}

/** 弹出前并发预取每个懒加载项，最多等 PREFETCH_MS；失败的不内联，展开时再试。 */
async function prefetch(items: MenuItem[], prefix: string, session: Session): Promise<void> {
  const loads: Promise<void>[] = [];
  items.forEach((item, i) => {
    const id = prefix ? `${prefix}.${i}` : String(i);
    if (item.separator) return;
    if (item.children) { loads.push(prefetch(item.children, id, session)); return; }
    if (!item.loadChildren) return;
    const load = item.loadChildren();
    session.pending.set(id, load);
    loads.push(load.then(children => { session.ready.set(id, children); }, () => { session.pending.delete(id); }));
  });
  if (!loads.length) return;
  await Promise.race([Promise.all(loads), new Promise(resolve => setTimeout(resolve, PREFETCH_MS))]);
}

/** 弹出原生菜单；菜单关闭、选中项已开始执行后 resolve。新菜单会顶掉仍开着的旧菜单（旧调用按取消结束）。 */
export async function openMenu(items: MenuItem[], anchor: MenuAnchor): Promise<void> {
  const session: Session = { index: new Map(), pending: new Map(), ready: new Map() };
  setActive(session);
  const h = halo();
  const off = h.on("menu.loadChildren", (event: { requestId?: string; id?: string }) => {
    const item = event?.id ? session.index.get(event.id) : undefined;
    if (!event?.requestId || !event.id || !item?.loadChildren) return;
    const id = event.id, requestId = event.requestId;
    void (session.pending.get(id) || item.loadChildren())
      .then(children => serialize(children, id, session), () => [])
      .then(children => quiet(h.menu.children({ requestId, items: children })));
  });
  try {
    await prefetch(items, "", session);
    if (active !== session) return;
    const edge = (document.documentElement.dataset.edge || "bottom") as Position;
    const result = await run(h.menu.popup({ items: serialize(items, "", session), x: anchor.x, y: anchor.y, placement: PLACEMENT[edge] || "above", ...(anchor.center ? { center: true } : {}) }));
    const picked = result?.id ? session.index.get(result.id) : undefined;
    if (picked?.onSelect && !picked.disabled) void run(Promise.resolve().then(picked.onSelect));
  } finally {
    off();
    if (active === session) setActive(null);
  }
}
