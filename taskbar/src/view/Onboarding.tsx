import { useEffect, useState } from "react";
import { Float } from "./Float";
import { halo, run } from "./host";
import { clampMain } from "./geometry";
import type { Position } from "../shared/types";

export function Onboarding({ edge, height, onClose }: { edge: Position; height: number; onClose: () => void }): JSX.Element {
  const [hide, setHide] = useState(true);
  const [scale, setScale] = useState(true);
  const [separate, setSeparate] = useState(true);
  // 最小化动画总是飞向系统 Dock 所在的屏幕边：Dock 与任务栏同侧，窗口才会朝任务栏收起，而不是飞向别的边或副屏。
  const [sameSide, setSameSide] = useState(true);
  const [dockSide, setDockSide] = useState<string>(edge);
  const [ready, setReady] = useState(false);
  useEffect(() => { void run(halo().dock.get()).then(v => { if (v) { setHide(v.autohide); setScale(v.minimizeEffect === "scale"); setSeparate(!v.minimizeToApp); setDockSide(v.position || "bottom"); setSameSide(true); setReady(true); } }); }, []);
  const finish = async () => { await run(halo().storage.set({ key: "guideDone", value: true })); onClose(); };
  return <Float open edge={edge} kind="glass" radius={16} className="guide" place={size => ({ a: clampMain((edge === "bottom" ? innerWidth : innerHeight) / 2, size.main, edge === "bottom" ? innerWidth : innerHeight), c: height + 14 })}>
    <h3>让任务栏融入你的桌面</h3><p>选择系统 Dock 的行为。应用设置会重新启动 Dock，之后也可以从任务栏右键菜单调整。停用任务栏时会自动还原系统 Dock。</p>
    <label><input type="checkbox" checked={hide} onChange={e => setHide(e.target.checked)} /><span>自动隐藏系统 Dock<small>给桌面留出更多空间</small></span></label>
    <label><input type="checkbox" checked={scale} onChange={e => setScale(e.target.checked)} /><span>使用缩放最小化效果<small>窗口收起更轻快</small></span></label>
    <label><input type="checkbox" checked={separate} onChange={e => setSeparate(e.target.checked)} /><span>最小化窗口独立显示<small>不收进系统 Dock 的应用图标</small></span></label>
    {dockSide !== edge && <label><input type="checkbox" checked={sameSide} onChange={e => setSameSide(e.target.checked)} /><span>系统 Dock 移到任务栏同一侧<small>最小化的窗口会朝任务栏收起，而不是飞向{({ left: "左侧", right: "右侧", bottom: "底部" } as Record<string, string>)[dockSide] || "别处"}</small></span></label>}
    <div className="actions"><button onClick={() => void finish()}>稍后</button><button disabled={!ready} className="primary" onClick={() => { void run(halo().dock.set({ autohide: hide, minimizeEffect: scale ? "scale" : "genie", minimizeToApp: !separate, ...(sameSide && dockSide !== edge ? { position: edge } : {}) })).then(v => { if (v?.ok) void finish(); }); }}>应用设置</button></div>
  </Float>;
}
