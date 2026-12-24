// 卡片名称气泡：订阅 cardTipStore，悬停只重渲染气泡本身，不触发整棵任务栏（卡片布局、buildCards）重算。
import { useState, useSyncExternalStore } from "react";
import type { Position } from "../shared/types";
import { Float } from "./Float";
import { clampMain } from "./geometry";
import { cardTip } from "./cardTipStore";
import { menuOpen } from "./menu";

export function CardTip({ edge, offset, suppressed, titles }: { edge: Position; offset: number; suppressed: boolean; titles: Map<string, string> }): JSX.Element {
  const tip = useSyncExternalStore(cardTip.subscribe, cardTip.get);
  const menu = useSyncExternalStore(menuOpen.subscribe, menuOpen.get);
  // 淡出期间沿用最后的文字与位置：否则内容清空、位置回落到 0，淡出中的气泡会缩成空胶囊并跳到屏幕端。
  const [last, setLast] = useState(tip);
  if (tip && tip !== last) setLast(tip);
  const shown = tip || last;
  const vertical = edge !== "bottom";
  // 位置按卡片当前矩形实时取（卡片因重新居中、滚动而移动时气泡跟随）；卡片已不在时退回悬停时记下的中心。
  const center = (): number => {
    const el = shown?.key ? document.querySelector(`[data-card="${CSS.escape(shown.key)}"]`) : null;
    const r = el?.getBoundingClientRect();
    return r ? (vertical ? r.top + r.height / 2 : r.left + r.width / 2) : shown?.center || 0;
  };
  const title = (shown?.key && titles.get(shown.key)) || shown?.title;
  return <Float open={!!tip && !suppressed && !menu} edge={edge} kind="tip" radius={8} className="tip" place={size => ({ a: Math.round(clampMain(center(), size.main, vertical ? innerHeight : innerWidth)), c: offset })}>{title}</Float>;
}
