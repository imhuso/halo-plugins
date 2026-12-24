import { describe, expect, it } from "vitest";
import { badgeText } from "./badges";
import { normalizeConfig } from "./config";
import { buildCards, normalizeState } from "./model";

describe("Dock badge labels", () => {
  it("clears absent and zero labels, caps counts and keeps arbitrary status as a dot", () => {
    expect(badgeText(undefined)).toBeNull();
    expect(badgeText("  ")).toBeNull();
    expect(badgeText("0")).toBeNull();
    expect(badgeText("23")).toBe("23");
    expect(badgeText("1000")).toBe("99+");
    expect(badgeText("9+")).toBe("9+");
    expect(badgeText("•")).toBe("");
  });
});

describe("resident messaging apps", () => {
  it("normalizes config editor rows and explicit empty residency", () => {
    expect(normalizeConfig({ messagingApps: [{ bundleId: " chat " }, "chat", {}] }).messagingApps).toEqual(["chat"]);
    expect(normalizeConfig({ messagingApps: [] }).messagingApps).toEqual([]);
    expect(normalizeConfig({ showBadges: false }).showBadges).toBe(false);
  });
  it("shows a stopped app on every display without mutating stored pins or drawer", () => {
    const state = normalizeState({ pins: ["chat"], drawer: ["chat"] });
    const result = buildCards([], state, { messagingApps: ["chat"], displayId: 2 });
    expect(result.cards).toHaveLength(1);
    expect(result.cards[0]).toMatchObject({ bundleId: "chat", kind: "app", running: false });
    expect(result.drawer).toEqual([]);
    expect(state.drawer).toEqual(["chat"]);
    expect(buildCards([], state, { messagingApps: [] }).cards).toEqual([]);
  });
});
