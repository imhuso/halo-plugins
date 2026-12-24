// 卡片名称气泡的独立小 store：悬停只通知气泡组件，不触发整棵任务栏重渲染。
/** key：所指卡片；位置与标题按 key 实时取，卡片移动、标题变化时气泡跟着走 */
export interface TipValue { title: string; center: number; key?: string }
import { overlayOwner } from "./overlayOwner";
export const cardTip = {
  set(next: TipValue | null): void {
    const current = cardTip.get();
    if (next === current || (next && current && next.title === current.title && next.center === current.center)) return;
    overlayOwner.set("card-tip", next, true);
  },
  subscribe: overlayOwner.subscribe,
  get: (): TipValue | null => overlayOwner.get()?.id === "card-tip" ? overlayOwner.get()!.value as TipValue : null,
};
