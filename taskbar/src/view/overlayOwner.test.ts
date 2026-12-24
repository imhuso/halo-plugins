import { afterEach, describe, expect, it } from "vitest";
import { overlayOwner } from "./overlayOwner";
import { overlayCommit } from "./geometry";
afterEach(() => overlayOwner.close());
describe("single overlay ownership", () => {
  const owners = ["app-menu", "drawer", "guide", "files-active", "files-menu", "card-tip", "files-tip", "files-drag-tip"];
  it("replaces every previous owner in a single notification", () => {
    for (const from of owners) for (const to of owners) {
      overlayOwner.set(from, { old: true });
      const observed: string[] = [];
      const off = overlayOwner.subscribe(() => observed.push(overlayOwner.get()?.id || "empty"));
      overlayOwner.set(to, { next: true });
      off();
      expect(observed).toEqual([to]);
      overlayOwner.set(from === to ? "stale" : from, null);
      expect(overlayOwner.get()?.id).toBe(to);
    }
  });
  it("does not let passive tips steal an interactive popup", () => {
    overlayOwner.set("drawer", true);
    overlayOwner.set("card-tip", { title: "App" }, true);
    expect(overlayOwner.get()?.id).toBe("drawer");
  });
  it("commits only current popup geometry and distinguishes bar material", () => {
    const bar = { g: { a: 0, c: 0, la: 100, lc: 54 }, radius: 12, glass: true, clickable: true };
    const popup = { ...bar, g: { a: 20, c: 60, la: 200, lc: 100 } };
    overlayOwner.set("app-menu", bar);
    overlayOwner.set("files-menu", popup);
    const commit = overlayCommit([bar], [overlayOwner.get()!.value as typeof popup], "bottom", 54);
    expect(commit.backdrop.map(r => r.kind)).toEqual(["bar", "popup"]);
    expect(commit.backdrop[1]?.w).toBe(200);
    expect(commit.mode).toBe("expand");
  });
});

