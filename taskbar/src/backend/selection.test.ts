import { describe, expect, it, vi } from "vitest";
import type haloSdk from "halo";
import { homedir } from "node:os";
import { registerSelection, selectionPath } from "./selection";

type Item = { title: string; kind: string; action: { params: Record<string, unknown> } };
function setup() {
  const store: Record<string, unknown> = { state: { pins: [], launcher: [], drawer: ["test.app"] }, files: { shelf: [], shelfPinned: ["/kept"], folderOptions: { kept: {} } } };
  let config: Record<string, unknown> = { messagingApps: [], pinnedFolders: [] };
  let selection: (text: string, params: { text: string; kind: string; file: { path: string; exists: boolean; isDir: boolean } }) => Promise<Item[]>;
  let invoke: (params: Record<string, unknown>) => Promise<unknown>;
  const stat = vi.fn(async ({ paths }: { paths: string[] }) => ({ items: paths.map(path => ({ path, exists: true, isDir: path.endsWith(".app") || path.endsWith("/dir") || path.endsWith("/Downloads") })) }));
  const host = {
    onSelection(fn: typeof selection) { selection = fn; },
    command(_name: string, fn: typeof invoke) { invoke = fn; },
    storage: { get: async ({ key }: { key: string }) => ({ value: structuredClone(store[key]) }), set: async ({ key, value }: { key: string; value: unknown }) => { store[key] = value; return { ok: true }; } },
    fs: { stat }, app: { resolve: async ({ path }: { path: string }) => ({ path, name: "Test", bundleId: "test.app" }) },
    call: async (method: string, args?: { values: Record<string, unknown> }) => { if (method === "halo.config.update") config = { ...config, ...args?.values }; return config; },
    warn: vi.fn(),
  };
  registerSelection(host as unknown as typeof haloSdk);
  return { store, stat, host, setConfig: (value: Record<string, unknown>) => { config = value; }, config: () => config,
    select: (path: string, isDir = false, kind = "filePath", exists = true) => selection(path, { text: path, kind, file: { path, isDir, exists } }),
    invoke: (item: Item) => invoke(item.action.params),
  };
}

describe("super panel taskbar actions", () => {
  it("rejects text, URLs, multiline and missing files without reading protected paths", async () => {
    const h = setup();
    expect(selectionPath("https://example.com")).toBeNull();
    expect(selectionPath("/a\n/b")).toBeNull();
    expect(selectionPath(" /Applications/My App.app/ ")).toBe("/Applications/My App.app");
    expect(await h.select("hello", false, "text")).toEqual([]);
    expect(await h.select("/missing", false, "filePath", false)).toEqual([]);
    expect(h.stat).not.toHaveBeenCalled();
  });
  it("offers shelf actions and preserves unrelated file metadata", async () => {
    const h = setup();
    const [add] = await h.select("/file");
    expect(add).toMatchObject({ title: "放进任务栏中转站", kind: "action" });
    expect(h.stat).not.toHaveBeenCalled();
    await h.invoke(add!);
    await h.invoke(add!);
    expect(h.store.files).toEqual({ shelf: ["/file"], shelfPinned: ["/kept"], folderOptions: { kept: {} } });
    const [remove] = await h.select("/file");
    expect(remove!.title).toBe("从任务栏中转站移除");
    await h.invoke(remove!);
    expect(h.store.files).toMatchObject({ shelf: [] });
  });
  it("pins apps to each destination and removes prior drawer hiding", async () => {
    const h = setup();
    const actions = await h.select("/Applications/My App.app", true);
    expect(actions.map(i => i.title)).toEqual(["放进任务栏中转站", "固定到任务栏", "固定到任务栏抽屉"]);
    await h.invoke(actions[1]!);
    await h.invoke(actions[2]!);
    expect(h.store.state).toMatchObject({ pins: ["test.app"], launcher: ["test.app"], drawer: [] });
    const remove = await h.select("/Applications/My App.app", true);
    await h.invoke(remove[1]!);
    await h.invoke(remove[2]!);
    expect(h.store.state).toMatchObject({ pins: [], launcher: [] });
  });
  it("adds and removes folder stacks using persistent config", async () => {
    const h = setup();
    const actions = await h.select("/dir", true);
    await h.invoke(actions[1]!);
    expect(h.config().pinnedFolders).toEqual([{ path: "/dir", view: "auto" }]);
    const remove = await h.select("/dir", true);
    expect(remove[1]!.title).toContain("移除文件夹堆栈");
    await h.invoke(remove[1]!);
    expect(h.config().pinnedFolders).toEqual([]);
  });
  it("matches home aliases and suppresses disabled shelf and resident app pinning", async () => {
    const h = setup();
    h.setConfig({ showShelf: false, messagingApps: [{ bundleId: "test.app" }], pinnedFolders: [{ path: "~/Downloads", view: "grid" }] });
    expect((await h.select("/Applications/My App.app", true)).map(i => i.title)).toEqual(["固定到任务栏抽屉"]);
    const actions = await h.select(`${homedir()}/Downloads`, true);
    expect(actions[0]!.title).toContain("移除文件夹堆栈");
    await h.invoke(actions[0]!);
    expect(h.config().pinnedFolders).toEqual([]);
  });
  it("reports execution failures and leaves persistence untouched", async () => {
    const h = setup();
    const [action] = await h.select("/file");
    h.stat.mockRejectedValueOnce(new Error("permission denied"));
    expect(await h.invoke(action!)).toMatchObject({ toast: { style: "error" } });
    expect(h.store.files).toMatchObject({ shelf: [] });
  });
});
