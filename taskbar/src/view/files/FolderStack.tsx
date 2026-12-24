import type { HaloWeb } from "../../../../.halo/app/sdk/web/halo";
import type { FileItem } from "../../shared/types";
import { useEffect, useState, type MouseEvent } from "react";
import { openMenu, type MenuItem } from "../menu";
import { quiet, run } from "../host";
import { autoView, gridLayout, listLayout } from "../../shared/stacks";
import { folderTitle } from "../../shared/files";
import { FileImage } from "./common";
import type { FolderOptions } from "./state";
import { openFileLocation } from "./open";

export interface FolderStackProps { halo:HaloWeb; path:string; options:FolderOptions; onClose:()=>void; folderOpenApp?:string }
/** 目录列表缓存：再次打开同一文件夹直接出上次内容、后台静默刷新，面板尺寸不在打开时跳变。 */
const listCache=new Map<string,FileItem[]>();

export function FolderStack({halo,path,options,onClose,folderOpenApp=""}:FolderStackProps): JSX.Element {
  const [history,setHistory]=useState([path]);
  const current=history[history.length-1]!;
  const [items,setItems]=useState<FileItem[]>(()=>listCache.get(path)||[]);
  const [loading,setLoading]=useState(()=>!listCache.has(path));
  // 慢读才显示「正在读取…」；之前保留上一份内容，面板不先塌再撑。
  const [slow,setSlow]=useState(false);
  const [error,setError]=useState(false);
  // 只响应本目录的变化；已有内容时静默刷新——先显示「正在读取…」会让面板塌缩再撑开、滚动位置归零。
  useEffect(()=>{ let alive=true; const mine=(p?:string)=>!p||p===current||(current.startsWith("~/")&&p.endsWith(current.slice(1)));
    const timer=window.setTimeout(()=>{if(alive)setSlow(true);},150);
    const load=()=>{void quiet(halo.fs.list({path:current,sort:options.sort,order:options.sort==="name"||options.sort==="kind"?"asc":"desc",limit:1000})).then(r=>{if(!alive)return;window.clearTimeout(timer);setSlow(false);
      if(r){const next=r.items.filter(i=>i.exists!==false&&!i.name.startsWith("."));listCache.set(current,next);setItems(next);setError(false);}else if(!listCache.has(current))setError(true);setLoading(false);});};
    load();void quiet(halo.fs.watch({path:current}));const off=halo.on("fs.changed",(e:{path?:string})=>{if(mine(e?.path))load();});return()=>{alive=false;window.clearTimeout(timer);off();void quiet(halo.fs.unwatch({path:current}));}; },[halo,current,options.sort]);
  const view=history.length>1?"grid":options.view==="auto"?autoView(items.length):options.view;
  const shown=view==="fan"?items.slice(0,15):items;
  // 换目录：命中缓存立即出内容，否则保留旧内容并标记读取中（慢读才显示提示）。
  const go=(next:string[])=>{const target=next[next.length-1]!;const cached=listCache.get(target);setSlow(false);if(cached){setItems(cached);setLoading(false);}else setLoading(true);setHistory(next);};
  const enter=(item:FileItem)=>{if(item.isDir)go([...history,item.path]);else void run(openFileLocation(halo,item.path,false,folderOpenApp)).then(()=>onClose());};
  const menuEntry=(item:FileItem):MenuItem=>({id:item.path,label:item.name,...(item.isDir?{loadChildren:async()=>{const result=await quiet(halo.fs.list({path:item.path,sort:options.sort,order:options.sort==="name"||options.sort==="kind"?"asc":"desc",limit:200}));return result?.items.filter(i=>i.exists!==false&&!i.name.startsWith(".")).map(menuEntry)||[];}}:{onSelect:()=>enter(item)})});
  // 右键菜单：打开 / 显示所在位置；文件夹另带「浏览内容」子菜单（原生懒加载，逐级展开子目录）。
  const context=(e:MouseEvent,item:FileItem)=>{e.preventDefault();e.stopPropagation();void openMenu([
    {id:"open",label:"打开",onSelect:async()=>{await run(openFileLocation(halo,item.path,item.isDir,folderOpenApp));}},
    {id:"reveal",label:folderOpenApp?"打开所在文件夹":"在 Finder 中显示",onSelect:async()=>{await run(openFileLocation(halo,item.path,item.isDir,folderOpenApp,true));}},
    ...(item.isDir?[{id:"sep",separator:true},{...menuEntry(item),id:"browse",label:"浏览内容"}]:[]),
  ],{x:e.clientX,y:e.clientY});};
  const layout=view==="list"?listLayout(items.length):gridLayout(items.length);
  return <section className={`fz-stack fz-${view}`} style={{width:view==="fan"?300:layout.width}} aria-label={folderTitle(current)}>
    <header className="fz-header">{history.length>1&&<button aria-label="返回上级文件夹" onClick={()=>go(history.slice(0,-1))}>‹</button>}<strong>{folderTitle(current)}</strong><span>{items.length} 项</span></header>
    {loading&&!items.length?<div className="fz-empty">{slow?"正在读取…":""}</div>:error?<div className="fz-empty">无法读取文件夹</div>:!items.length?<div className="fz-empty">文件夹为空</div>:<div className={`fz-items fz-items-${view}`} style={view==="grid"?{gridTemplateColumns:`repeat(${layout.cols}, 92px)`,maxHeight:layout.bodyH}:view==="list"?{maxHeight:layout.bodyH}:undefined}>
      {shown.map((item,index)=><button key={item.path} className="fz-file" data-file-destination={item.isDir?item.path:undefined} onClick={()=>enter(item)} onContextMenu={e=>context(e,item)} style={view==="fan"?{transform:`translateX(${Math.round(Math.sin(index/Math.max(1,shown.length-1)*1.2)*26)}px) rotate(${index*.35}deg)`}:undefined}><FileImage halo={halo} path={item.path} folder={item.isDir}/><span>{item.name}</span>{view==="list"&&item.isDir&&<i>›</i>}</button>)}
    </div>}
    <footer className="fz-footer"><button onClick={()=>{void run(openFileLocation(halo,current,true,folderOpenApp));onClose();}}>{folderOpenApp?"在文件管理器中打开":"在 Finder 中打开"} ↗</button></footer>
  </section>;
}
