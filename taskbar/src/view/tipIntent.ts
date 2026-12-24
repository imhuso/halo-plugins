// 悬停提示节奏（同系统工具提示）：首次悬停稍候再出，避免指针划过栏时气泡一路闪；
// 刚显示过（暖态）时在相邻项间移动立即切换；点击后立即收起并清空暖态，不会点完又弹出来。
const DELAY_MS = 420;
const WARM_MS = 700;
let timer: number | undefined;
let warmUntil = 0;

export const tipIntent = {
  show(show: () => void): void {
    window.clearTimeout(timer);
    if (performance.now() < warmUntil) { timer = undefined; show(); return; }
    timer = window.setTimeout(() => { timer = undefined; warmUntil = performance.now() + WARM_MS; show(); }, DELAY_MS);
  },
  hide(hide: () => void): void {
    const pending = timer !== undefined;
    window.clearTimeout(timer); timer = undefined;
    if (!pending) warmUntil = Math.max(warmUntil, performance.now() + WARM_MS);
    hide();
  },
  cancel(hide: () => void): void { window.clearTimeout(timer); timer = undefined; warmUntil = 0; hide(); },
};
