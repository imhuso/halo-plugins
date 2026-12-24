// @vitest-environment jsdom
import { overlayOwner } from "../overlayOwner";
import { act, createRef } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { HaloWeb } from "../../../../.halo/app/sdk/web/halo";
import { FilesZone, type FilesZoneHandle } from "./FilesZone";
import type { TaskbarConfig } from "../../shared/types";
const cfg:TaskbarConfig={mode:"auto",position:"bottom",autoHide:false,autoHideDelay:500,height:54,windowAvoid:"overlay",hideOnFullscreen:true,revealOnEdge:true,showTitles:true,hoverTips:true,showBadges:true,messagingApps:[],nthHotkeys:true,showShelf:true,showTrash:true,pinnedFolders:[{path:"~/Downloads",view:"auto"}]};
let root:Root, container:HTMLDivElement, host:HaloWeb;
const ref=createRef<FilesZoneHandle>();
const events:Record<string,Array<(payload:unknown)=>void>>={};
beforeEach(()=>{
  overlayOwner.close();
  vi.useFakeTimers();
  Object.assign(globalThis,{IS_REACT_ACT_ENVIRONMENT:true});
  container=document.createElement("div");document.body.append(container);root=createRoot(container);
  host={on:vi.fn((key:string,cb:(p:unknown)=>void)=>{(events[key]||=[]).push(cb);return()=>{events[key]=events[key]!.filter(x=>x!==cb);};}),fs:{list:vi.fn(async()=>({items:[]})),icon:vi.fn(async()=>({src:""})),thumbnail:vi.fn(async()=>({src:""})),watch:vi.fn(async()=>({ok:true})),unwatch:vi.fn(async()=>({ok:true})),move:vi.fn(async()=>({ok:true,moved:[]})),stat:vi.fn(async()=>({items:[]})),reveal:vi.fn(async()=>({ok:true}))},trash:{state:vi.fn(async()=>({empty:true,count:0})),subscribe:vi.fn(async()=>({empty:true,count:0})),move:vi.fn(async()=>({ok:true})),open:vi.fn(async()=>({ok:true})),empty:vi.fn(async()=>({ok:true}))},storage:{get:vi.fn(async()=>({value:null})),set:vi.fn(async()=>({ok:true}))},config:{update:vi.fn(async()=>({}))},drag:{prepare:vi.fn(async()=>({ok:true})),cancel:vi.fn(async()=>({ok:true}))},open:vi.fn(async()=>({ok:true})),toast:vi.fn(async()=>({ok:true})),menu:{popup:vi.fn(async()=>({id:null})),children:vi.fn(async()=>({ok:true}))}} as unknown as HaloWeb;
  window.halo=host;
});
afterEach(()=>{act(()=>root.unmount());container.remove();vi.useRealTimers();vi.restoreAllMocks();});
async function mount(){await act(async()=>{root.render(<FilesZone ref={ref} halo={host} edge="bottom" displayId={1} config={cfg}/>);});}
function slot(key:string){return container.querySelector<HTMLButtonElement>(`[data-file-slot="${key}"]`)!;}
function point(element:Element){vi.spyOn(element,"getBoundingClientRect").mockReturnValue({left:20,top:20,width:40,height:40,right:60,bottom:60,x:20,y:20,toJSON:()=>({})});}
describe("file zone mounting and drop routing",()=>{
  it("renders folders, shelf, trash in stable order",async()=>{await mount();expect([...container.querySelectorAll("[data-file-slot]")].map(el=>el.getAttribute("data-file-slot"))).toEqual(["f:~/Downloads","stash","trash"]);});
  it("hover does not open a stack",async()=>{await mount();await act(async()=>{slot("f:~/Downloads").dispatchEvent(new MouseEvent("mouseover",{bubbles:true}));vi.advanceTimersByTime(700);});expect(slot("f:~/Downloads").getAttribute("aria-expanded")).toBe("false");});
  it("click toggles the folder",async()=>{await mount();await act(async()=>slot("f:~/Downloads").click());expect(slot("f:~/Downloads").getAttribute("aria-expanded")).toBe("true");await act(async()=>slot("f:~/Downloads").click());expect(slot("f:~/Downloads").getAttribute("aria-expanded")).toBe("false");});
  it("spring opens only after 600 ms",async()=>{await mount();point(slot("f:~/Downloads"));await act(async()=>{ref.current!.handleFileDrag({phase:"update",x:40,y:40,paths:["/x"]});vi.advanceTimersByTime(599);});expect(slot("f:~/Downloads").getAttribute("aria-expanded")).toBe("false");await act(async()=>vi.advanceTimersByTime(1));expect(slot("f:~/Downloads").getAttribute("aria-expanded")).toBe("true");});
  it("leaving cancels spring open",async()=>{await mount();point(slot("f:~/Downloads"));await act(async()=>{ref.current!.handleFileDrag({phase:"update",x:40,y:40});ref.current!.handleFileDrag({phase:"exit",x:0,y:0});vi.advanceTimersByTime(700);});expect(slot("f:~/Downloads").getAttribute("aria-expanded")).toBe("false");});
  it("direct folder drop moves files",async()=>{await mount();point(slot("f:~/Downloads"));await act(async()=>{ref.current!.handleFileDrag({phase:"drop",x:40,y:40,paths:["/x"]});});expect(host.fs.move).toHaveBeenCalledWith({paths:["/x"],toDir:"~/Downloads"});});
  it("blank bar drops merge into shelf",async()=>{await mount();await act(async()=>{ref.current!.handleFileDrag({phase:"drop",x:400,y:40,paths:["/x","/x","/y"]});});expect(host.storage.set).toHaveBeenLastCalledWith({key:"files",value:{shelf:["/x","/y"],shelfPinned:[],folderOptions:{}}});expect(slot("stash").textContent).toContain("2");});
  it("single shelf item has no badge",async()=>{await mount();await act(async()=>{ref.current!.handleFileDrag({phase:"drop",x:400,y:40,paths:["/x"]});});expect(slot("stash").querySelector(".fz-badge")).toBeNull();});
  it("trash drop invokes native trash",async()=>{await mount();point(slot("trash"));await act(async()=>{ref.current!.handleFileDrag({phase:"drop",x:40,y:40,paths:["/x"]});});expect(host.trash.move).toHaveBeenCalledWith({paths:["/x"]});});
  it("ignores other displays",async()=>{await mount();expect(ref.current!.handleFileDrag({phase:"drop",x:400,y:40,paths:["/x"],displayId:2})).toBe(false);expect(host.storage.set).not.toHaveBeenCalled();});
  it("shelf context menu keeps the shelf open",async()=>{await mount();await act(async()=>{ref.current!.handleFileDrag({phase:"drop",x:400,y:40,paths:["/x"]});});await act(async()=>slot("stash").click());const file=document.querySelector(".fz-shelf .fz-file")!;await act(async()=>{file.dispatchEvent(new MouseEvent("contextmenu",{bubbles:true,cancelable:true,clientX:30,clientY:30}));});expect(document.querySelector(".fz-shelf")).not.toBeNull();expect(host.menu.popup).toHaveBeenCalledTimes(1);expect(slot("stash").getAttribute("aria-expanded")).toBe("true");});
  it("folder context menu keeps the stack open",async()=>{(host.fs.list as ReturnType<typeof vi.fn>).mockResolvedValue({items:[{path:"/d/a.txt",name:"a.txt",isDir:false,exists:true}]});await mount();await act(async()=>slot("f:~/Downloads").click());const file=document.querySelector(".fz-stack .fz-file")!;await act(async()=>{file.dispatchEvent(new MouseEvent("contextmenu",{bubbles:true,cancelable:true,clientX:30,clientY:30}));});expect(document.querySelector(".fz-stack")).not.toBeNull();expect(host.menu.popup).toHaveBeenCalledTimes(1);});
  it("right-clicking the open slot keeps its panel",async()=>{await mount();await act(async()=>slot("stash").click());await act(async()=>{slot("stash").dispatchEvent(new MouseEvent("contextmenu",{bubbles:true,cancelable:true,clientX:30,clientY:30}));});expect(document.querySelector(".fz-shelf")).not.toBeNull();expect(host.menu.popup).toHaveBeenCalledTimes(1);});
  it("right-clicking another slot closes the open panel",async()=>{await mount();await act(async()=>slot("stash").click());await act(async()=>{slot("trash").dispatchEvent(new MouseEvent("contextmenu",{bubbles:true,cancelable:true,clientX:30,clientY:30}));});expect(document.querySelector(".fz-shelf")).toBeNull();expect(host.menu.popup).toHaveBeenCalledTimes(1);});
  it("host Escape closes a stack",async()=>{await mount();await act(async()=>slot("f:~/Downloads").click());await act(async()=>{for(const cb of events["edgebar.keyDown"]||[])cb({key:"Escape"});});expect(slot("f:~/Downloads").getAttribute("aria-expanded")).toBe("false");});
});
