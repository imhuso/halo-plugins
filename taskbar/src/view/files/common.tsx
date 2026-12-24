import type { HaloWeb } from "../../../../.halo/app/sdk/web/halo";
import { useEffect, useState, type ReactNode, type RefObject } from "react";
import type { Position } from "../../shared/types";
import { Float } from "../Float";
import { clampMain, toEdge } from "../geometry";
import { quiet } from "../host";

// 缩略图按路径缓存：重新挂载（浮层再开、迁移、换屏）时同步出图，不先画一帧兜底图标；有缓存仍后台刷新。
const thumbs = new Map<string, string>();
export function FileImage({ halo, path, folder = false }: { halo: HaloWeb; path: string; folder?: boolean }): JSX.Element {
  const [image, setImage] = useState(() => ({ path, src: thumbs.get(path) || "" }));
  const src = image.path === path ? image.src : thumbs.get(path) || "";
  useEffect(() => { let alive = true; void quiet(halo.fs.thumbnail({path, size: 112})).then(r => { if (alive && r?.src) { thumbs.set(path, r.src); setImage({path,src:r.src}); } }); return () => { alive = false; }; }, [halo,path]);
  return src ? <img className="fz-image" src={src} alt="" draggable={false}/> : <svg className="fz-image fz-fallback" viewBox="0 0 48 48" aria-hidden="true"><path d={folder ? "M4 12h16l4 5h20v24H4z" : "M12 4h17l9 10v30H12z"} fill="currentColor" opacity=".7"/><path d={folder ? "M4 18h40" : "M29 4v11h9"} fill="none" stroke="currentColor" strokeWidth="2"/></svg>;
}
export function TrayIcon(): JSX.Element { return <svg className="fz-image fz-fallback" viewBox="0 0 48 48" aria-hidden="true"><path d="M8 15h32l5 19v7H3v-7zM4 32h12l3 6h10l3-6h12" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinejoin="round"/></svg>; }
// 主轴以图标中心居中；离边距离以所在玻璃块外缘为基准（气泡 +8、面板 +12），与卡片名称气泡、应用抽屉同一基线。
export function FileFloat({anchor,edge,children,className="",open=true}:{anchor:RefObject<HTMLElement>;edge:Position;children:ReactNode;className?:string;open?:boolean}): JSX.Element {
  const tip=className.split(" ").includes("fz-tip");
  return <Float open={open} edge={edge} kind={tip?"tip":"glass"} radius={tip?8:14} className={tip?`tip ${className}`:`fz-panel ${className}`} filesFloat place={size => {
    const el=anchor.current; const r=el?.getBoundingClientRect(); if (!el||!r) return {a:8,c:64};
    const g=toEdge(r,edge,window.innerWidth,window.innerHeight);
    const bar=el.closest("[data-bar]")?.getBoundingClientRect(); const base=bar?toEdge(bar,edge,window.innerWidth,window.innerHeight):g;
    return {a:clampMain(g.a+g.la/2,size.main,edge==="bottom"?window.innerWidth:window.innerHeight),c:base.c+base.lc+(tip?8:12)};
  }}>{children}</Float>;
}
