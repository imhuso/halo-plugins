import { describe, expect, it, vi } from "vitest";
import type { HaloWeb } from "../../../.halo/app/sdk/web/halo";
import { newWindowOnDisplay } from "./newWindow";

function fixture(snapshots: Array<Array<{ id: number; bundleId: string }>>) {
  let index = 0;
  const host = {
    app: { launch: vi.fn().mockResolvedValue({ ok: true }) },
    windows: {
      list: vi.fn(async () => ({ windows: snapshots[Math.min(index++, snapshots.length - 1)], displays: [{ id: 2 }] })),
      moveToDisplay: vi.fn().mockResolvedValue({ ok: true }),
      focus: vi.fn().mockResolvedValue({ ok: true }),
    },
  };
  return { host, sdk: host as unknown as HaloWeb };
}

describe("newWindowOnDisplay", () => {
  it("moves only the newly created target-app window to the invoking display", async () => {
    const old = { id: 1, bundleId: "example.app" };
    const { host, sdk } = fixture([[old], [old, { id: 3, bundleId: "other.app" }], [old, { id: 4, bundleId: "example.app" }]]);
    await newWindowOnDisplay(sdk, "example.app", 2, async () => {});
    expect(host.app.launch).toHaveBeenCalledWith({ bundleId: "example.app", newInstance: true });
    expect(host.windows.moveToDisplay).toHaveBeenCalledExactlyOnceWith({ id: 4, displayId: 2 });
    expect(host.windows.focus).toHaveBeenCalledExactlyOnceWith({ id: 4 });
  });
  it("reports unsupported apps without moving an existing window", async () => {
    const { host, sdk } = fixture([[{ id: 1, bundleId: "example.app" }]]);
    await expect(newWindowOnDisplay(sdk, "example.app", 2, async () => {})).rejects.toThrow("未创建");
    expect(host.windows.moveToDisplay).not.toHaveBeenCalled();
  });
  it("rejects a disconnected display before launching", async () => {
    const { host, sdk } = fixture([[]]);
    await expect(newWindowOnDisplay(sdk, "example.app", 7)).rejects.toThrow("已断开");
    expect(host.app.launch).not.toHaveBeenCalled();
  });
  it("reports movement failures without claiming success", async () => {
    const { host, sdk } = fixture([[], [{ id: 4, bundleId: "example.app" }]]);
    host.windows.moveToDisplay.mockResolvedValue({ ok: false, error: "权限不足" });
    await expect(newWindowOnDisplay(sdk, "example.app", 2)).rejects.toThrow("权限不足");
    expect(host.windows.focus).not.toHaveBeenCalled();
  });
});
