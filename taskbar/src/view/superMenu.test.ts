import { afterEach, describe, expect, it, vi } from "vitest";
import { normalizeConfig } from "../shared/config";
import { superMenu } from "./superMenu";
import type { MenuItem } from "./menu";

function menu(values = {}) {
  return superMenu({ config: normalizeConfig(values), autoHide: false });
}
function item(items: MenuItem[], id: string): MenuItem {
  const found = items.find(entry => entry.id === id);
  if (!found) throw new Error(`Missing menu item: ${id}`);
  return found;
}
afterEach(() => vi.unstubAllGlobals());

describe("super menu current values", () => {
  it("marks custom reveal delay and size without offering an action", () => {
    const items = menu({ autoHideDelay: 0.5, height: 60 });
    const delays = item(item(items, "visibility").children!, "delay").children!;
    for (const [entries, id, label] of [[delays, "delay-custom", "自定义：0.5 秒"], [item(items, "size").children!, "size-custom", "自定义：60"]] as const) {
      expect(entries.filter(entry => entry.checked)).toHaveLength(1);
      expect(item(entries, id)).toMatchObject({ label, checked: true, disabled: true });
      expect(item(entries, id).onSelect).toBeUndefined();
    }
  });
  it.each([null, 0, 0.5, 1, 2, 1000, 0.7])("marks exactly one Dock delay for %s", async delay => {
    vi.stubGlobal("halo", {});
    Object.assign(window, { halo: { dock: { get: async () => ({ autohide: true, autohideDelay: delay }) } } });
    const entries = await item(menu(), "system-dock").loadChildren!();
    const delays = item(entries, "dock-delay").children!;
    expect(delays.filter(entry => entry.checked)).toHaveLength(1);
    if (delay === 0.7) expect(item(delays, "dock-custom")).toMatchObject({ label: "自定义：0.7 秒", disabled: true });
  });
  it("resets only the Dock delay while retaining the full restore action", async () => {
    const set = vi.fn().mockResolvedValue({ ok: true });
    const restore = vi.fn().mockResolvedValue({ ok: true });
    Object.assign(window, { halo: { dock: { get: async () => ({ autohide: true, autohideDelay: 1 }), set, restore } } });
    const entries = await item(menu(), "system-dock").loadChildren!();
    await item(item(entries, "dock-delay").children!, "dock-default").onSelect!();
    expect(set).toHaveBeenCalledWith({ autohideDelay: null });
    expect(restore).not.toHaveBeenCalled();
    await item(entries, "dock-restore").onSelect!();
    expect(restore).toHaveBeenCalledOnce();
  });
});

describe("login menu feedback", () => {
  it("shows the host failure reason", async () => {
    const toast = vi.fn().mockResolvedValue({ ok: true });
    Object.assign(window, { halo: { toast, loginItem: {
      get: async () => ({ enabled: false, status: "notRegistered" }),
      set: async () => ({ ok: false, error: "无法更新登录启动：注册失败" }),
    } } });
    const entries = await item(menu(), "login").loadChildren!();
    await item(entries, "login-on").onSelect!();
    expect(toast).toHaveBeenCalledWith("error", "无法更新登录启动：注册失败");
  });
  it("opens the existing system settings URL capability when approval is pending", async () => {
    const open = vi.fn().mockResolvedValue({ ok: true });
    const set = vi.fn();
    Object.assign(window, { halo: { open, loginItem: { get: async () => ({ enabled: true, status: "requiresApproval" }), set } } });
    const entries = await item(menu(), "login").loadChildren!();
    await item(entries, "login-on").onSelect!();
    expect(open).toHaveBeenCalledWith({ target: "x-apple.systempreferences:com.apple.LoginItems-Settings.extension" });
    expect(set).not.toHaveBeenCalled();
  });
});
