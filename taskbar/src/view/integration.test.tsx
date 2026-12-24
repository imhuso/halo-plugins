import { act, forwardRef } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { App } from "./App";
import { overlayCommit, toEdge } from "./geometry";
import { normalizeConfig } from "../shared/config";
import { newWindowOnDisplay } from "./newWindow";

vi.mock("./files/FilesZone", () => ({ FilesZone: forwardRef(function Zone() { return <div data-testid="files-zone" />; }) }));
vi.mock("./useOverlay", () => ({ useOverlay: () => () => {} }));
vi.mock("./newWindow", () => ({ newWindowOnDisplay: vi.fn().mockResolvedValue(undefined) }));

afterEach(() => { vi.unstubAllGlobals(); document.body.innerHTML = ""; });

describe("view cutover contracts", () => {
  it.each(["display", "all"])("left-clicks a remote app card to create a local window with windowScope=%s", async windowScope => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
    vi.mocked(newWindowOnDisplay).mockClear();
    Object.assign(window, { haloEdgeBar: { displayId: 1, displayUUID: "left", scale: 1 }, halo: {
      app: { icon: async () => ({ src: "" }), launch: vi.fn() },
      dock: { badges: async () => ({ badges: [] }) },
      config: { get: async () => normalizeConfig({ pinnedFolders: [], messagingApps: ["example.app"], windowScope }) },
      storage: { get: async ({ key }: { key: string }) => ({ value: key === "guideDone" ? true : null }) },
      windows: { subscribe: async () => ({ ok: true }), list: async () => ({ windows: [{ id: 20, bundleId: "example.app", appName: "Example", title: "Remote", displayId: 2 }], displays: [{ id: 1, uuid: "left", isMain: true }, { id: 2, uuid: "right" }], runningApps: [{ bundleId: "example.app" }] }) },
      on: () => () => {}, toast: vi.fn(),
    } });
    const host = document.createElement("div"); document.body.append(host);
    const root = createRoot(host);
    await act(async () => root.render(<App />));
    const card = host.querySelector<HTMLElement>("[data-card]");
    expect(card).not.toBeNull();
    await act(async () => card!.dispatchEvent(new MouseEvent("click", { bubbles: true })));
    expect(newWindowOnDisplay).toHaveBeenCalledWith(window.halo, "example.app", 1);
    expect(window.halo.app.launch).not.toHaveBeenCalled();
    await act(async () => root.unmount());
    Object.assign(window, { haloEdgeBar: undefined });
  });
  it("mounts the file zone and suppresses native context menus document-wide", async () => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
    const events: string[] = [];
    Object.assign(window, { halo: {
      app: { icon: async () => ({ src: "" }) },
      dock: { badges: async () => ({ badges: [] }) },
      config: { get: async () => normalizeConfig({ pinnedFolders: [] }) },
      storage: { get: async () => ({ value: null }) },
      windows: { subscribe: async () => ({ ok: true }), list: async () => ({ windows: [], displays: [], runningApps: [] }) },
      on: (name: string) => { events.push(name); return () => {}; }, toast: vi.fn(),
    } });
    const host = document.createElement("div"); document.body.append(host);
    const root = createRoot(host);
    await act(async () => root.render(<App />));
    expect(host.querySelector('[data-testid="files-zone"]')).not.toBeNull();
    expect(events).toEqual(expect.arrayContaining(["files.dragOver", "files.dragExit", "files.drop", "edgebar.dismiss", "edgebar.outsidePointerDown"]));
    const event = new MouseEvent("contextmenu", { bubbles: true, cancelable: true });
    document.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
    await act(async () => root.unmount());
  });
  it("ships only dist runtime entries and the new configuration", () => {
    const manifest = JSON.parse(readFileSync(resolve("plugin.json"), "utf8"));
    expect(manifest.version).toBe("2.0.0");
    expect(manifest.args).toEqual(["dist/backend.cjs"]);
    expect(manifest.capabilities.views).toEqual([{ name: "bar", title: "任务栏", entry: "dist/index.html" }]);
    const keys = manifest.config.map((v: { key: string }) => v.key);
    expect(keys).toEqual(expect.arrayContaining(["position", "windowAvoid", "shelfAutoRemove", "messagingApps", "showBadges"]));
    expect(keys).not.toContain("avoidMaximized");
  });
  it.each(["bottom", "left", "right"] as const)("keeps native backdrop and clickable geometry identical on %s", edge => {
    const g = toEdge({ left: 40, top: 30, width: 100, height: 60 }, edge, 600, 400);
    const commit = overlayCommit([], [{ g, radius: 10, glass: true, clickable: true }], edge, 60);
    expect(commit.backdrop.map(({ radius: _radius, kind: _kind, ...rect }) => rect)).toEqual(commit.rects);
    expect(commit.mode).toBe("expand");
    expect(commit.extent).toBeGreaterThanOrEqual(g.c + g.lc);
  });
});
