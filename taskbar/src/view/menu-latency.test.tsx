import { afterEach, describe, expect, it, vi } from "vitest";
import { labelText, menuOpen, openMenu, type MenuItem } from "./menu";

type Handler = (payload: unknown) => void;
let handlers: Record<string, Handler> = {};
function stubHalo(pick: (args: { items: Array<Record<string, unknown>> }) => Promise<{ id: string | null }>) {
  handlers = {};
  const popup = vi.fn(pick);
  const children = vi.fn(async () => ({ ok: true }));
  Object.assign(window, { halo: { on: vi.fn((ev: string, cb: Handler) => { handlers[ev] = cb; return () => { delete handlers[ev]; }; }), toast: vi.fn(), log: vi.fn(), menu: { popup, children } } });
  return { popup, children };
}
afterEach(() => { vi.useRealTimers(); });

describe("openMenu native bridge", () => {
  it("runs onSelect of the returned id and clears open state", async () => {
    const { popup } = stubHalo(async () => { expect(menuOpen.get()).toBe(true); return { id: "1" }; });
    const a = vi.fn(), b = vi.fn();
    await openMenu([{ id: "a", label: "A", onSelect: a }, { id: "b", label: "B", onSelect: b }], { x: 10, y: 20 });
    await Promise.resolve();
    expect(popup).toHaveBeenCalledWith(expect.objectContaining({ x: 10, y: 20, placement: "above" }));
    expect(a).not.toHaveBeenCalled();
    expect(b).toHaveBeenCalledTimes(1);
    expect(menuOpen.get()).toBe(false);
  });
  it("serializes ReactNode labels, flags and separators", async () => {
    const { popup } = stubHalo(async () => ({ id: null }));
    const items: MenuItem[] = [
      { id: "x", label: <span>Hello <b>World</b></span>, shortcut: "⌘K", checked: true, danger: true },
      { id: "sep", separator: true },
      { id: "y", label: "Off", disabled: true },
    ];
    await openMenu(items, { x: 0, y: 0, center: true });
    expect(labelText(<i>a{1}</i>)).toBe("a1");
    expect(popup.mock.calls[0]![0]).toMatchObject({ center: true, items: [
      { id: "0", label: "Hello World", shortcut: "⌘K", checked: true, danger: true },
      { id: "1", separator: true },
      { id: "2", label: "Off", disabled: true },
    ] });
  });
  it("cancel runs nothing", async () => {
    stubHalo(async () => ({ id: null }));
    const fn = vi.fn();
    await openMenu([{ id: "a", label: "A", onSelect: fn }], { x: 0, y: 0 });
    expect(fn).not.toHaveBeenCalled();
    expect(menuOpen.get()).toBe(false);
  });
  it("inlines lazy children that resolve within the prefetch window", async () => {
    const { popup } = stubHalo(async () => ({ id: null }));
    await openMenu([{ id: "f", label: "Folder", loadChildren: async () => [{ id: "c", label: "Child" }] }], { x: 0, y: 0 });
    expect(popup.mock.calls[0]![0].items[0]).toMatchObject({ id: "0", children: [{ id: "0.0", label: "Child" }] });
    expect(popup.mock.calls[0]![0].items[0]).not.toHaveProperty("lazy");
  });
  it("sends slow children as lazy and fills them on menu.loadChildren", async () => {
    let release: (items: MenuItem[]) => void = () => {};
    const slow = new Promise<MenuItem[]>(resolve => { release = resolve; });
    const pick = vi.fn();
    let filled: () => void = () => {};
    const done = new Promise<void>(resolve => { filled = resolve; });
    const { popup, children } = stubHalo(async args => {
      expect(args.items[0]).toMatchObject({ id: "0", lazy: true });
      handlers["menu.loadChildren"]!({ requestId: "r1", id: "0" });
      release([{ id: "c", label: "Child", onSelect: pick }]);
      await done;
      return { id: "0.0" };
    });
    children.mockImplementation(async () => { filled(); return { ok: true }; });
    await openMenu([{ id: "f", label: "Folder", loadChildren: () => slow }], { x: 0, y: 0 });
    await Promise.resolve();
    expect(popup).toHaveBeenCalledTimes(1);
    expect(children).toHaveBeenCalledWith({ requestId: "r1", items: [{ id: "0.0", label: "Child" }] });
    expect(pick).toHaveBeenCalledTimes(1);
  });
});
