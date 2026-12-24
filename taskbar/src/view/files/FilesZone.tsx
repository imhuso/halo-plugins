import { overlayOwner, useOverlayState } from "../overlayOwner";
import { TrashIcon } from "./TrashIcon";
import type { HaloWeb } from "../../../../.halo/app/sdk/web/halo";
import type { FileItem } from "../../shared/types";
import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState, useSyncExternalStore } from "react";
import type { Position, TaskbarConfig } from "../../shared/types";
import { fileSlots, folderTitle, hitTest, normalizeFilesConfig } from "../../shared/files";
import { menuOpen, openMenu, type MenuItem } from "../menu";
import { quiet, run } from "../host";
import { FileFloat, FileImage, TrayIcon } from "./common";
import { useDismiss } from "./useDismiss";
import { FolderStack } from "./FolderStack";
import { Shelf } from "./Shelf";
import { addShelf, folderOptions, SPRING_DELAY, type FolderOptions, type ShelfEntry } from "./state";
import "./files.css";
import { openFileLocation } from "./open";
import { barMenuAnchor } from "../geometry";
import { tipIntent } from "../tipIntent";

export interface FileDragEvent {phase:string;x:number;y:number;paths?:string[];displayId?:number;option?:boolean}
const previewMemo:Record<string,FileItem[]>={};
let trashMemo:{empty:boolean;count:number;iconSrc?:string}={empty:true,count:0};
const trashIcons=new Map<string,string>();
// 宿主回传的字典键序不定：按键排序后比对回声。
const stableJSON=(v:unknown):string=>JSON.stringify(v,(_k,x)=>x&&typeof x==="object"&&!Array.isArray(x)?Object.fromEntries(Object.entries(x as Record<string,unknown>).sort(([a],[b])=>a<b?-1:1)):x);
export interface FilesZoneHandle {handleFileDrag:(event:FileDragEvent)=>boolean}
export interface FilesZoneProps {halo:HaloWeb;displayId:number|null;edge:Position;config:TaskbarConfig;onExpand?:()=>void;onCollapse?:()=>void}
export const FilesZone=forwardRef<FilesZoneHandle,FilesZoneProps>(function FilesZone({halo,displayId,edge,config,onExpand,onCollapse},ref){
  const zone=useRef<HTMLDivElement>(null),anchor=useRef<HTMLElement|null>(null),stashEl=useRef<HTMLButtonElement>(null);
  const [active,setActive]=useOverlayState<string|null>("files-active",null);
  const [entries,setEntries]=useState<ShelfEntry[]>([]);
  const [options,setOptions]=useState<Record<string,Partial<FolderOptions>>>({});
  const [previews,setPreviewsState]=useState<Record<string,FileItem[]>>(()=>({...previewMemo}));
  // 预览与废纸篓状态跨实例记忆：文件区按屏重建时首帧沿用上次结果，不先显示占位再跳。
  const setPreviews=useCallback((update:(old:Record<string,FileItem[]>)=>Record<string,FileItem[]>)=>setPreviewsState(old=>{const next=update(old);Object.assign(previewMemo,next);return next;}),[]);
  const [bounce,setBounce]=useState<string|null>(null);
  const [trash,setTrashState]=useState<{empty:boolean;count:number;iconSrc?:string}>(()=>trashMemo);
  const setTrash=useCallback((v:{empty:boolean;count:number;iconSrc?:string})=>{trashMemo=v;setTrashState(v);},[]);
  const [hot,setHot]=useState<string|null>(null),[dragCount,setDragCount]=useState(0);
  const [tip,setTip]=useOverlayState<{label:string;el:HTMLElement}|null>("files-tip",null,true);
  const [dragTip,setDragTip]=useOverlayState("files-drag-tip",false,true);
  const tipAnchor=useRef<HTMLElement|null>(null);tipAnchor.current=tip?.el||null;
  const springOpened=useRef(false);
  const spring=useRef<number|undefined>(undefined),springTarget=useRef<string|null>(null);
  const entriesRef=useRef(entries);entriesRef.current=entries;
  const storageBase=useRef<Record<string,unknown>>({});
  const slots=fileSlots(normalizeFilesConfig(config));
  const close=useCallback(()=>setActive(null),[setActive]);
  useDismiss(halo,close);
  const anyMenu=useSyncExternalStore(menuOpen.subscribe,menuOpen.get);
  useEffect(()=>halo.on("edgebar.pointerExit",()=>tipIntent.hide(()=>setTip(null))),[halo,setTip]);
  useEffect(()=>{if(active)onExpand?.();else onCollapse?.();},[active,onExpand,onCollapse]);
  // 中转站数据可能被多块屏的栏、后端同时写：订阅 storage.changed 同步，写入排在首次读取之后，
  // 自己写入的回声按「待确认」集合吞掉，避免先后两次写入的旧回声把界面闪回旧值。
  type StoredFiles={shelf?:unknown[];shelfPinned?:string[];folderOptions?:Record<string,Partial<FolderOptions>>}|null;
  const loaded=useRef<Promise<unknown>>(Promise.resolve());
  const pending=useRef(new Set<string>());
  const applyStored=useCallback((v:StoredFiles,merge:boolean)=>{
    if(!v)return;storageBase.current=v;
    const paths=(v.shelf||[]).filter((p):p is string=>typeof p==="string"),prev=entriesRef.current;
    const next=(merge?addShelf(prev,paths):addShelf([],paths).map(e=>prev.find(o=>o.path===e.path)||e)).map(e=>({...e,pinned:!!v.shelfPinned?.includes(e.path)}));
    entriesRef.current=next;setEntries(next);setOptions(v.folderOptions||{});
  },[]);
  useEffect(()=>{let alive=true;
    loaded.current=run(halo.storage.get({key:"files"})).then(r=>{if(alive&&r)applyStored(r.value as StoredFiles,true);});
    const off=halo.on("storage.changed",(e:{key:string;value:unknown})=>{if(e.key!=="files")return;const echo=stableJSON(e.value);if(pending.current.delete(echo))return;applyStored(e.value as StoredFiles,false);});
    return()=>{alive=false;off();};},[halo,applyStored]);
  const save=(next:ShelfEntry[],prefs=options)=>{setEntries(next);entriesRef.current=next;void loaded.current.then(()=>{storageBase.current={...storageBase.current,shelf:next.map(e=>e.path),shelfPinned:next.filter(e=>e.pinned).map(e=>e.path),folderOptions:prefs};if(pending.current.size>20)pending.current.clear();pending.current.add(stableJSON(storageBase.current));return run(halo.storage.set({key:"files",value:storageBase.current}));});};
  // 废纸篓：显式订阅状态（宿主推送 {empty,count}），图标经通用 fs.icon 按空/满各取一次并缓存。
  useEffect(()=>{let alive=true;
    const apply=(v:{empty?:boolean;count?:number}|undefined)=>{if(!alive||!v||typeof v.empty!=="boolean")return;const empty=v.empty,count=v.count||0;
      const kind=empty?"trash":"trashFull";const cached=trashIcons.get(kind);setTrash({empty,count,iconSrc:cached});
      if(!cached)void quiet(halo.fs.icon({kind,size:96})).then(r=>{if(!alive||!r?.src)return;trashIcons.set(kind,r.src);setTrash({empty,count,iconSrc:r.src});});};
    void quiet(halo.trash.subscribe()).then(apply);
    const off=halo.on("trash.changed",apply);return()=>{alive=false;off();};},[halo,setTrash]);
  const folderPaths=config.pinnedFolders.map(f=>f.path).join("\n");
  useEffect(()=>{let alive=true;const watched:string[]=[];const refresh=(changed?:string)=>{for(const path of folderPaths.split("\n").filter(Boolean)){if(changed&&changed!==path&&!(path.startsWith("~/")&&changed.endsWith(path.slice(1))))continue;void quiet(halo.fs.list({path,sort:"added",order:"desc",limit:3})).then(r=>{if(!alive||!r)return;setPreviews(old=>{if(old[path]&&r.items.some(i=>!old[path]!.some(p=>p.path===i.path)))setBounce(path);return {...old,[path]:r.items};});});}};refresh();for(const path of folderPaths.split("\n").filter(Boolean)){watched.push(path);void quiet(halo.fs.watch({path}));}const off=halo.on("fs.changed",(e:{path?:string})=>refresh(e?.path));return()=>{alive=false;off();for(const path of watched)void quiet(halo.fs.unwatch({path}));};},[halo,folderPaths,setPreviews]);
  useEffect(()=>()=>{window.clearTimeout(spring.current);},[]);
  const stopSpring=()=>{window.clearTimeout(spring.current);spring.current=undefined;springTarget.current=null;};
  useImperativeHandle(ref,()=>({handleFileDrag(event){
    if(event.displayId!=null&&displayId!=null&&event.displayId!==displayId)return false;
    // 拖拽悬停弹开的面板是临时的（同 Finder 弹簧文件夹）：拖离、取消或放下后收起，不能一直开着。
    if(event.phase==="exit"||event.phase==="leave"){setHot(null);setDragTip(false);setDragCount(0);stopSpring();if(springOpened.current){springOpened.current=false;setActive(null);}return false;}
    const targets=Array.from(document.querySelectorAll<HTMLElement>("[data-file-destination], [data-file-slot]")).map(el=>({id:el.dataset.fileDestination?`dir:${el.dataset.fileDestination}`:el.dataset.fileSlot!,rect:el.getBoundingClientRect(),el}));
    const hit=hitTest(targets,event.x,event.y);const key=hit?.id||(config.showShelf?"stash":null);if(!key)return false;
    setHot(key);setDragCount(event.paths?.length||0);
    setDragTip(key === "stash");
    if(key.startsWith("f:")&&springTarget.current!==key){stopSpring();springTarget.current=key;spring.current=window.setTimeout(()=>{anchor.current=hit?.el||null;springOpened.current=true;setActive(key);setTip(null);},SPRING_DELAY);}else if(!key.startsWith("f:"))stopSpring();
    if(event.phase!=="drop")return true;
    stopSpring();setHot(null);setDragTip(false);setBounce(key);if(springOpened.current){springOpened.current=false;setActive(null);}const paths=event.paths||[];if(!paths.length)return true;
    if(key==="stash")save(addShelf(entriesRef.current,paths));else if(key==="trash")void run(halo.trash.move({paths}));else {const toDir=key.startsWith("dir:")?key.slice(4):key.slice(2);void run(halo.fs.move({paths,toDir,...(event.option?{copy:true}:{})}));}return true;
  }}));
  // 插件设置里配置的显示形式是基线，右键菜单里的调整覆盖其上；只改排序时不能把配置的视图冲回「自动」。
  const prefsFor=(path:string)=>folderOptions({view:config.pinnedFolders.find(f=>f.path===path)?.view,...options[path]});
  const folderMenu=(path:string):MenuItem[]=>{const prefs=prefsFor(path);const update=(patch:Partial<FolderOptions>)=>{const next={...options,[path]:{...options[path],...patch}};setOptions(next);save(entriesRef.current,next);};return [
    {id:"sort",label:"排序方式",children:([ ["name","名称"],["added","添加日期"],["modified","修改日期"],["created","创建日期"],["kind","种类"] ] as const).map(([id,label])=>({id,label,checked:prefs.sort===id,onSelect:()=>update({sort:id})}))},
    {id:"display",label:"显示为",children:([ ["folder","文件夹"],["stack","叠放"] ] as const).map(([id,label])=>({id,label,checked:prefs.display===id,onSelect:()=>update({display:id})}))},
    {id:"view",label:"内容显示为",children:([ ["fan","扇形"],["grid","网格"],["list","列表"],["auto","自动"] ] as const).map(([id,label])=>({id,label,checked:prefs.view===id,onSelect:()=>update({view:id})}))},
    {id:"sep",separator:true},{id:"finder",label:config.folderOpenApp?"在文件管理器中打开":"在 Finder 中打开",onSelect:async()=>{await run(openFileLocation(halo,path,true,config.folderOpenApp));}},{id:"remove",label:"从任务栏移除",onSelect:async()=>{await run(halo.config.update({values:{pinnedFolders:config.pinnedFolders.filter(f=>f.path!==path)}}));}}
  ];};
  const folder=slots.find(s=>s.key===active)?.folder;
  return <div className="fz-zone" ref={zone} data-edge={edge}>
    {slots.map(slot=>{const path=slot.folder?.path;const name=path?folderTitle(path):slot.kind==="stash"?`中转站${entries.length?` · ${entries.length} 项`:""}`:"废纸篓";const thumbs=path?(prefsFor(path).display==="stack"?previews[path]||[]:[]):slot.kind==="stash"?entries.slice(-3):[];
      return <button key={slot.key} ref={slot.kind==="stash"?stashEl:undefined} data-file-slot={slot.key} className={`fz-slot ${active===slot.key?"selected":""} ${hot===slot.key?"drop-hot":""} ${bounce===slot.key||bounce===path?"fz-bounce":""}`} aria-label={name} aria-expanded={slot.kind!=="trash"?active===slot.key:undefined} onAnimationEnd={()=>setBounce(null)} onMouseEnter={e=>{const el=e.currentTarget;tipIntent.show(()=>setTip({label:name,el}));}} onMouseLeave={()=>tipIntent.hide(()=>setTip(null))} onPointerDown={()=>tipIntent.cancel(()=>setTip(null))} onClick={e=>{setTip(null);if(slot.kind==="trash"){void run(halo.trash.open());return;}anchor.current=e.currentTarget;springOpened.current=false;setActive(active===slot.key?null:slot.key);}} onContextMenu={e=>{e.preventDefault();e.stopPropagation();setTip(null);if(active!==slot.key)overlayOwner.close();void openMenu(path?folderMenu(path):slot.kind==="trash"?[{id:"empty",label:"清倒废纸篓",disabled:trash.empty,danger:true,onSelect:async()=>{await run(halo.trash.empty());}}]:[{id:"open",label:"打开中转站",disabled:active==="stash",onSelect:()=>{anchor.current=zone.current?.querySelector('[data-file-slot="stash"]')||null;setActive("stash");}}],barMenuAnchor(e.currentTarget,e.clientX,e.clientY,edge));}}>
      {thumbs.length?<span className="fz-thumbs">{thumbs.slice(0,3).map(i=><FileImage key={i.path} halo={halo} path={i.path} folder={i.isDir}/>)}</span>:path?<FileImage halo={halo} path={path} folder/>:slot.kind==="stash"?<TrayIcon/>:<TrashIcon empty={trash.empty} src={trash.iconSrc}/>}
      {slot.kind==="stash"&&entries.length>1&&<span className="fz-badge">{entries.length>99?"99+":entries.length}</span>}
    </button>;})}
    {active&&<FileFloat anchor={anchor} edge={edge}>{folder?<FolderStack key={folder.path} halo={halo} path={folder.path} folderOpenApp={config.folderOpenApp} options={prefsFor(folder.path)} onClose={close}/>:active==="stash"?<Shelf halo={halo} entries={entries} folderOpenApp={config.folderOpenApp} onChange={save} onClose={close}/>:null}</FileFloat>}
    {/* 原生拖入时 WebView 不发 mouseenter：落点为中转站（含栏空白处）时由拖放事件驱动同一名称气泡显示「暂存 N 项」。 */}
    {dragTip&&hot==="stash"&&!active?<FileFloat anchor={stashEl} edge={edge} className="fz-tip"><span>暂存 {dragCount} 项</span></FileFloat>:tip&&!active&&!anyMenu&&!hot&&<FileFloat anchor={tipAnchor} edge={edge} className="fz-tip"><span>{tip.label}</span></FileFloat>}
  </div>;
});
