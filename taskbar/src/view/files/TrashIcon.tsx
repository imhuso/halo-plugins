import { useEffect, useState } from "react";

// 系统图标 decode 完成才切换：未就绪时继续显示上一状态的图层，切换只交叉淡 opacity，不先闪出兜底线稿。
const decoded = new Map<string, Promise<boolean>>();
function decode(src: string): Promise<boolean> {
  let pending = decoded.get(src);
  if (!pending) {
    const image = new Image();
    image.src = src;
    pending = (typeof image.decode === "function" ? image.decode().then(() => true, () => false) : Promise.resolve(true)).then(ok => { if (ok) ready.add(src); return ok; });
    decoded.set(src, pending);
  }
  return pending;
}

type Layer = { empty: boolean; src?: string };
// 已 decode 的图标同步可用：重新挂载（重启、换屏、文件区重建）时首帧直接出系统图标，不先闪线稿。
const ready = new Set<string>();

export function TrashIcon({ empty, src }: { empty: boolean; src?: string }): JSX.Element {
  const [layers, setLayers] = useState<{ empty?: Layer; full?: Layer; shown: boolean }>(() => ({ [empty ? "empty" : "full"]: { empty, src: src && ready.has(src) ? src : undefined }, shown: empty }));
  useEffect(() => {
    let alive = true;
    const slot = empty ? "empty" : "full";
    const apply = (ready: string | undefined) => { if (alive) setLayers(old => ({ ...old, [slot]: { empty, src: ready ?? old[slot]?.src }, shown: empty })); };
    if (!src) apply(undefined);
    else void decode(src).then(ok => apply(ok ? src : undefined));
    return () => { alive = false; };
  }, [empty, src]);
  return <span className="fz-trash-layers fz-image">{([true, false] as const).map(isEmpty => {
    const layer = layers[isEmpty ? "empty" : "full"];
    if (!layer) return null;
    return <span key={String(isEmpty)} className="fz-trash-layer" style={{ opacity: layers.shown === isEmpty ? 1 : 0 }}>
      {layer.src ? <img src={layer.src} alt="" draggable={false} /> : <svg viewBox="0 0 48 48" aria-hidden="true"><path d="M12 14l2 29h20l2-29M8 12h32M18 10V5h12v5M20 19v18M28 19v18" fill="none" stroke="currentColor" strokeWidth="2.5" />{!isEmpty && <path d="M16 7l7-4 5 8M26 8l8-3 2 7" fill="none" stroke="currentColor" strokeWidth="2.5" />}</svg>}
    </span>;
  })}</span>;
}
