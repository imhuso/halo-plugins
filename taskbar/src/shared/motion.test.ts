import { describe, expect, it } from "vitest";
import {
  bounceRise, createPopover, createPresence, cssVars, fanLayout, flipScale, flipTranslate, GRID, gridDims, MOTION,
  plateParts, resolveMotion, resolveStackView, staggerDelay, zoomFrom,
} from "./motion";

const fakeTimers = () => {
  let id = 0;
  const q = new Map<number, () => void>();
  return {
    set: (fn: () => void) => { q.set(++id, fn); return id; },
    clear: (i: unknown) => { q.delete(i as number); },
    flush: () => { const fns = [...q.values()]; q.clear(); fns.forEach((f) => f()); },
    size: () => q.size,
  };
};

describe("动画几何", () => {
  it("FLIP 反演", () => {
    expect(flipTranslate(100, 140)).toBe(-40);
    expect(flipScale(50, 100)).toBe(0.5);
    expect(flipScale(10, 0)).toBe(1);
  });
  it("三段式底板", () => {
    const p = plateParts(10, 200, 16);
    expect(p.cap).toBe(16);
    expect(p.mid).toBe("translateX(26px) scaleX(1.68)");
    expect(p.right).toBe("translateX(194px)");
  });
  it("从锚点缩放展开", () => {
    const z = zoomFrom({ x: 0, y: 0, w: 40, h: 40 }, { x: 0, y: 0, w: 400, h: 200 });
    expect([z.s, z.dx, z.dy]).toEqual([0.1, -180, -80]);
  });
});

describe("动画常量", () => {
  it("时长区间", () => {
    expect(MOTION.enter.ms).toBeGreaterThanOrEqual(220);
    expect(MOTION.enter.ms).toBeLessThanOrEqual(280);
    expect(MOTION.exit.ms).toBeGreaterThanOrEqual(160);
    expect(MOTION.exit.ms).toBeLessThanOrEqual(200);
    expect(MOTION.hover.ms).toBe(120);
  });
  it("减弱动态效果：位移缩放瞬时，淡入淡出保留", () => {
    const R = resolveMotion(true);
    expect([R.slide.ms, R.bounce.rise, R.dropHot.scale, R.hover.scale, R.stack.stagger]).toEqual([0, 0, 1, 1, 0]);
    for (const k of ["enter", "exit", "float", "floatOut"] as const) expect(R[k].ms).toBeGreaterThan(0);
  });
  it("启动轻跳与 CSS 变量", () => {
    expect(bounceRise(40, false)).toBe(14.4);
    expect(bounceRise(40, true)).toBe(0);
    const vars = cssVars(false);
    expect(vars["--m-enter-ms"]).toBe("260ms");
    expect(vars["--m-label-delay"]).toBe("90ms");
    expect(vars["--m-drop-scale"]).toBe("1.14");
    expect(vars["--m-hover-scale"]).toBe("1.04");
    expect(cssVars(true)["--m-hover-scale"]).toBe("1");
  });
  it("错峰延迟", () => {
    expect(staggerDelay(0, 5, false)).toBe(0);
    expect(staggerDelay(4, 5, false)).toBe(64);
    expect(staggerDelay(4, 5, true)).toBe(0);
    expect(staggerDelay(0, 5, true)).toBe(40);
    expect(staggerDelay(29, 30, false)).toBeLessThanOrEqual(MOTION.stack.maxStagger as number);
  });
});

describe("状态机", () => {
  it("Presence：离场可撤回，迟到的移除不生效", () => {
    const t = fakeTimers();
    let gone = 0;
    const pr = createPresence(180, t);
    pr.leave(() => gone++);
    expect(pr.state).toBe("leaving");
    expect(pr.show()).toBe(true);
    expect(pr.state).toBe("present");
    expect(t.size()).toBe(0);
    t.flush();
    expect(gone).toBe(0);
    pr.leave(() => gone++);
    t.flush();
    expect([gone, pr.state, pr.show()]).toEqual([1, "gone", false]);
  });

  it("Popover：过渡中被反向打断", () => {
    const t = fakeTimers();
    const log: string[] = [];
    const pop = createPopover(200, 160, {
      onOpenStart: (rs) => log.push("open" + (rs ? "R" : "")),
      onOpened: () => log.push("opened"),
      onCloseStart: () => log.push("close"),
      onClosed: () => log.push("closed"),
    }, t);
    pop.open();
    pop.close();
    expect(pop.state).toBe("closing");
    expect(t.size()).toBe(1);
    pop.open();
    expect(pop.state).toBe("opening");
    expect(log.join()).toBe("open,close,openR");
    t.flush();
    expect(pop.state).toBe("open");
    expect(log[log.length - 1]).toBe("opened");
    expect(log).not.toContain("closed");
    expect(pop.open()).toBe(false);
    expect(pop.toggle()).toBe(true);
    expect(pop.state).toBe("closing");
  });
});

describe("堆栈视图", () => {
  it("auto 视图与扇形截断", () => {
    expect(resolveStackView("auto", 5, 10).view).toBe("fan");
    expect(resolveStackView("auto", 20, 10).view).toBe("grid");
    expect(resolveStackView("fan", 20, 10)).toEqual({ view: "fan", shown: 9, hidden: 11 });
  });
  it("扇形逐项升高、角度递增；网格尺寸", () => {
    const fan = fanLayout(3, 40);
    expect(fan[0].dy).toBeGreaterThan(0);
    expect(fan[1].dy - fan[0].dy).toBeCloseTo(64, 9);
    expect(fan[2].deg).toBeGreaterThan(fan[0].deg);
    const gd = gridDims(10, 1440, 700);
    expect(gd.cols).toBeGreaterThanOrEqual(3);
    expect(gd.width).toBe(2 * GRID.side + gd.cols * GRID.cell);
  });
});
