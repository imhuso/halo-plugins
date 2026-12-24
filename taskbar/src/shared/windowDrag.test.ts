import { describe, expect, it } from "vitest";
import { parseWindowDragTypes, windowDragType, WINDOW_DRAG_MIME_PREFIX } from "./windowDrag";

describe("cross-display window drag payload", () => {
  it("preserves the window and source display via the private MIME type name", () => {
    const payload = { id: 42, sourceDisplayId: 2 };
    expect(parseWindowDragTypes(["text/uri-list", windowDragType(payload)])).toEqual(payload);
  });
  it("never uses a text type", () => {
    expect(windowDragType({ id: 1, sourceDisplayId: 1 }).startsWith("text/")).toBe(false);
  });
  it.each([[["text/plain"]], [[WINDOW_DRAG_MIME_PREFIX + "x.2"]], [[WINDOW_DRAG_MIME_PREFIX + "42"]], [[]]])("rejects unrelated types: %j", types => {
    expect(parseWindowDragTypes(types)).toBeNull();
  });
});
