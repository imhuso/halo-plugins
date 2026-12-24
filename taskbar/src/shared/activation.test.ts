import { describe, expect, it } from "vitest";
import { needsLocalWindow } from "./activation";
import type { WindowInfo } from "./types";

const windowOn = (displayId: number, bundleId = "example.app"): WindowInfo => ({ id: displayId, bundleId, appName: "Example", title: "Window", displayId });

describe("left-click local window policy", () => {
  it("creates a local window when all app windows are on another display", () => {
    expect(needsLocalWindow("example.app", 1, { windows: [windowOn(2), windowOn(2)], runningApps: [] })).toBe(true);
  });
  it("preserves focus/minimize when the app has a local window, including minimized windows", () => {
    expect(needsLocalWindow("example.app", 1, { windows: [{ ...windowOn(1), minimized: true }, windowOn(2)], runningApps: [] })).toBe(false);
  });
  it("preserves ordinary startup for an app that is not running", () => {
    expect(needsLocalWindow("example.app", 1, { windows: [windowOn(2, "other.app")], runningApps: [] })).toBe(false);
  });
  it("creates a local window for a running app with no windows", () => {
    expect(needsLocalWindow("example.app", 1, { windows: [], runningApps: [{ bundleId: "example.app" }] })).toBe(true);
  });
  it("preserves existing behavior when the bar display is unavailable", () => {
    expect(needsLocalWindow("example.app", null, { windows: [windowOn(2)], runningApps: [] })).toBe(false);
  });
});
