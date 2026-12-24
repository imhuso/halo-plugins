// @vitest-environment jsdom
import { act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { HaloWeb } from "../../../../.halo/app/sdk/web/halo";
import { Shelf } from "./Shelf";
import type { ShelfEntry } from "./state";
let root:Root,container:HTMLDivElement,host:HaloWeb;
const callbacks:Record<string,(p:unknown)=>void>={};
const initial:ShelfEntry[]=[{path:"/a",name:"Alpha",exists:true},{path:"/b",name:"Beta",exists:true,pinned:true},{path:"/c",name:"Gone",exists:false}];
function Harness(){const [entries,setEntries]=useState(initial);return <Shelf halo={host} entries={entries} onChange={setEntries} onClose={()=>{}}/>;}
beforeEach(()=>{vi.useFakeTimers();Object.assign(globalThis,{IS_REACT_ACT_ENVIRONMENT:true});container=document.createElement("div");document.body.append(container);root=createRoot(container);host={on:vi.fn((name:string,cb:(p:unknown)=>void)=>{callbacks[name]=cb;return()=>{delete callbacks[name];};}),fs:{stat:vi.fn(async()=>({items:[]})),thumbnail:vi.fn(async()=>({src:""})),reveal:vi.fn(async()=>({ok:true}))},drag:{prepare:vi.fn(async()=>({ok:true})),cancel:vi.fn(async()=>({ok:true}))},open:vi.fn(async()=>({ok:true})),toast:vi.fn(async()=>({ok:true}))} as unknown as HaloWeb;window.halo=host;});
afterEach(()=>{act(()=>root.unmount());container.remove();vi.useRealTimers();});
async function mount(){await act(async()=>root.render(<Harness/>));}
function items(){return [...container.querySelectorAll<HTMLElement>('[role="option"]')];}
function button(text:string){return [...container.querySelectorAll<HTMLButtonElement>("button")].find(e=>e.textContent===text)!;}
it("pins precede unpinned items",async()=>{await mount();expect(items().map(e=>e.querySelector("span")!.textContent)).toEqual(["Beta","Alpha","Gone"]);});
it("command selects multiple and shift extends",async()=>{await mount();await act(async()=>items()[0]!.click());await act(async()=>items()[1]!.dispatchEvent(new MouseEvent("click",{bubbles:true,metaKey:true})));expect(items().filter(e=>e.getAttribute("aria-selected")==="true")).toHaveLength(2);await act(async()=>items()[2]!.dispatchEvent(new MouseEvent("click",{bubbles:true,shiftKey:true})));expect(items().filter(e=>e.getAttribute("aria-selected")==="true")).toHaveLength(2);});
it("whole batch drag excludes missing entries and does not remove on preparation",async()=>{await mount();await act(async()=>button("全部拖出 ⠿").dispatchEvent(new MouseEvent("mousedown",{bubbles:true,button:0})));expect(host.drag.prepare).toHaveBeenCalledWith(expect.objectContaining({files:["/b","/a"],count:2}));expect(items()).toHaveLength(3);});
it("double click opens a file",async()=>{await mount();await act(async()=>items()[1]!.dispatchEvent(new MouseEvent("dblclick",{bubbles:true})));expect(host.open).toHaveBeenCalledWith({target:"/a"});});
it("clear offers undo for four seconds",async()=>{await mount();await act(async()=>button("清空").click());expect(items()).toHaveLength(0);expect(button("撤销")).toBeTruthy();await act(async()=>button("撤销").click());expect(items()).toHaveLength(3);await act(async()=>button("清空").click());await act(async()=>vi.advanceTimersByTime(4000));expect(button("撤销")).toBeUndefined();});
it("clean invalid only removes missing files",async()=>{await mount();expect(container.textContent).toContain("已移动或删除");await act(async()=>button("清理失效").click());expect(items()).toHaveLength(2);expect(container.textContent).not.toContain("已移动或删除");});
it("remove button does not select or open",async()=>{await mount();await act(async()=>container.querySelector<HTMLButtonElement>('[aria-label="移除 Alpha"]')!.click());expect(items()).toHaveLength(2);expect(host.open).not.toHaveBeenCalled();});
