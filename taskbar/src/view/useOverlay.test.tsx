import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { useOverlay } from "./useOverlay";

function Harness({ expanded }: { expanded: boolean }) {
  useOverlay("bottom", 60, 7);
  return <><div data-bar="" />{expanded && <div data-ov="glass" data-radius="10" />}</>;
}

afterEach(() => { vi.unstubAllGlobals(); document.body.innerHTML = ""; });
it.each([false, true])("submits geometry atomically when expanded=%s", async expanded => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  const collapse = vi.fn(async () => ({ ok: true }));
  const expand = vi.fn(async () => ({ ok: true }));
  const backdrop = vi.fn(async () => ({ ok: true }));
  Object.assign(window, { halo: { edgebar: { collapse, expand, backdrop }, on: vi.fn(() => () => {}), log: vi.fn(), toast: vi.fn() } });
  const container = document.createElement("div"); document.body.append(container);
  const root = createRoot(container);
  await act(async () => root.render(<Harness expanded={expanded} />));
  const selected = expanded ? expand : collapse;
  expect(selected).toHaveBeenCalledTimes(1);
  expect(selected).toHaveBeenCalledWith(expect.objectContaining({ displayId: 7, backdrop: expect.any(Array) }));
  expect(expanded ? collapse : expand).not.toHaveBeenCalled();
  expect(backdrop).not.toHaveBeenCalled();
  await act(async () => root.unmount());
});
