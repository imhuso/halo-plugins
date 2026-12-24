import type { HaloWeb } from "../../../../.halo/app/sdk/web/halo";
import { useEffect, useRef, useState, type MouseEvent } from "react";
import { applyStat } from "../../shared/files";
import { gridLayout } from "../../shared/stacks";
import { openMenu } from "../menu";
import { quiet, run } from "../host";
import { FileImage } from "./common";
import { FolderStack } from "./FolderStack";
import { defaultFolderOptions, orderedShelf, selectPaths, restoreShelf, UNDO_DELAY, type ShelfEntry } from "./state";
import { openFileLocation } from "./open";

export interface ShelfProps { halo:HaloWeb; entries:ShelfEntry[]; onChange:(entries:ShelfEntry[])=>void; onClose:()=>void; folderOpenApp?:string }
export function Shelf({halo,entries,onChange,onClose,folderOpenApp=""}:ShelfProps):JSX.Element {
  const [selected,setSelected]=useState(new Set<string>());
  const anchor=useRef<string|null>(null);
  const [folder,setFolder]=useState<string|null>(null);
  const [removed,setRemoved]=useState<ShelfEntry[]>([]);
  const ordered=orderedShelf(entries),layout=gridLayout(entries.length);
  const entriesRef=useRef(entries);
  const changeRef=useRef(onChange);
  useEffect(()=>{entriesRef.current=entries;changeRef.current=onChange;},[entries,onChange]);
  useEffect(()=>{let alive=true;const refresh=()=>{const snapshot=entriesRef.current;if(!snapshot.length)return;void quiet(halo.fs.stat({paths:snapshot.map(e=>e.path)})).then(r=>{if(!alive||!r)return;const next=entriesRef.current.map(e=>({...e}));if(applyStat(next,r.items))changeRef.current(next);});};refresh();const off=halo.on("fs.changed",refresh);return()=>{alive=false;off();};},[halo,entries.length]);
  useEffect(()=>{if(!removed.length)return;const t=setTimeout(()=>setRemoved([]),UNDO_DELAY);return()=>clearTimeout(t);},[removed]);
  const remove=(paths:string[])=>{const removedNow=entries.filter(e=>paths.includes(e.path));setRemoved(removedNow);onChange(entries.filter(e=>!paths.includes(e.path)));setSelected(new Set());};
  const prepare=(e:MouseEvent,paths:string[])=>{if(e.button!==0||!paths.length)return;void run(halo.drag.prepare({files:paths,count:paths.length,location:{x:e.clientX,y:e.clientY}}));};
  const context=(e:MouseEvent,entry:ShelfEntry)=>{e.preventDefault();e.stopPropagation();void openMenu([{id:"open",label:"打开",disabled:!entry.exists,onSelect:async()=>{await run(openFileLocation(halo,entry.path,entry.isDir,folderOpenApp));}},{id:"pin",label:entry.pinned?"取消钉住":"钉住",onSelect:()=>onChange(entries.map(i=>i.path===entry.path?{...i,pinned:!i.pinned}:i))},{id:"reveal",label:folderOpenApp?"打开所在文件夹":"在 Finder 中显示",disabled:!entry.exists,onSelect:async()=>{await run(openFileLocation(halo,entry.path,entry.isDir,folderOpenApp,true));}},{id:"remove",label:"从中转站移除",onSelect:()=>remove(selected.has(entry.path)?[...selected]:[entry.path])}],{x:e.clientX,y:e.clientY});};
  if(folder)return <div><header className="fz-header"><button onClick={()=>setFolder(null)}>‹ 中转站</button></header><FolderStack halo={halo} path={folder} folderOpenApp={folderOpenApp} options={{...defaultFolderOptions,view:"grid"}} onClose={onClose}/></div>;
  return <section className="fz-shelf" style={{width:layout.width}} aria-label="中转站"><header className="fz-header"><strong>中转站</strong><span>{entries.length} 项</span><button disabled={!entries.some(e=>e.exists)} className="fz-drag-all" onMouseDown={e=>prepare(e,ordered.filter(i=>i.exists).map(i=>i.path))} onMouseUp={()=>{void run(halo.drag.cancel());}}>全部拖出 ⠿</button><button disabled={!entries.length} onClick={()=>remove(entries.map(e=>e.path))}>清空</button></header>
    {entries.some(e=>!e.exists)&&<button className="fz-clean" onClick={()=>remove(entries.filter(e=>!e.exists).map(e=>e.path))}>清理失效</button>}
    {!entries.length?<div className="fz-empty">把文件拖到这里，稍后一起带走</div>:<div className="fz-items fz-items-grid" role="listbox" aria-multiselectable="true" style={{gridTemplateColumns:`repeat(${layout.cols},92px)`,maxHeight:layout.bodyH}}>{ordered.map(entry=><div key={entry.path} role="option" aria-selected={selected.has(entry.path)} className={`fz-file ${selected.has(entry.path)?"selected":""} ${entry.exists?"":"missing"}`} data-file-destination={entry.isDir?entry.path:undefined} onClick={e=>{setSelected(selectPaths(ordered,selected,entry.path,anchor.current,e.metaKey,e.shiftKey));if(!e.shiftKey)anchor.current=entry.path;if(entry.exists&&entry.isDir&&!e.metaKey&&!e.shiftKey)setFolder(entry.path);}} onDoubleClick={()=>{if(entry.exists&&!entry.isDir)void run(halo.open({target:entry.path}));}} onMouseDown={e=>{if(entry.exists)prepare(e,(selected.has(entry.path)?ordered.filter(i=>selected.has(i.path)&&i.exists):[entry]).map(i=>i.path));}} onMouseUp={()=>{void run(halo.drag.cancel());}} onContextMenu={e=>context(e,entry)}>
      <FileImage halo={halo} path={entry.path} folder={entry.isDir}/><span>{entry.name}</span>{entry.pinned&&<b className="fz-pin" aria-label="已钉住">◆</b>}{!entry.exists&&<small>已移动或删除</small>}<button className="fz-remove" aria-label={`移除 ${entry.name}`} onMouseDown={e=>e.stopPropagation()} onClick={e=>{e.stopPropagation();remove([entry.path]);}}>×</button>
    </div>)}</div>}
    {removed.length>0&&<footer className="fz-footer" role="status">已移除 · <button onClick={()=>{onChange(restoreShelf(entries,removed));setRemoved([]);}}>撤销</button></footer>}
  </section>;
}
