import { describe, expect, it } from "vitest";
import { distanceOutside, nextIntent, shouldUnpinOnRelease, UNPIN_CANCEL_DISTANCE, UNPIN_DISTANCE } from "./dragIntent";

const rect = { left: 100, top: 100, right: 300, bottom: 150 };

describe("drag-out unpin intent", () => {
  it("measures distance outside the bar", () => {
    expect(distanceOutside(rect, 200, 120)).toBe(0);
    expect(distanceOutside(rect, 200, 200)).toBe(50);
    expect(distanceOutside(rect, 60, 150)).toBe(40);
    expect(distanceOutside(rect, 340, 190)).toBeCloseTo(Math.hypot(40, 40));
  });
  it("enters unpin at the threshold and leaves only inside the cancel distance", () => {
    expect(nextIntent("stay", UNPIN_DISTANCE - 1)).toBe("stay");
    expect(nextIntent("stay", UNPIN_DISTANCE)).toBe("unpin");
    expect(nextIntent("unpin", UNPIN_CANCEL_DISTANCE + 1)).toBe("unpin");
    expect(nextIntent("unpin", UNPIN_CANCEL_DISTANCE)).toBe("stay");
    expect(nextIntent("unpin", 0)).toBe("stay");
  });
  it("unpins only pinned unprotected apps", () => {
    expect(shouldUnpinOnRelease("unpin", true, false)).toBe(true);
    expect(shouldUnpinOnRelease("unpin", false, false)).toBe(false);
    expect(shouldUnpinOnRelease("unpin", true, true)).toBe(false);
    expect(shouldUnpinOnRelease("stay", true, false)).toBe(false);
  });
});
