import { describe, expect, it } from "vitest";
import { addShelf, folderOptions, orderedShelf, removableAfterDrag, restoreShelf, selectPaths, type ShelfEntry } from "./state";
const entries:ShelfEntry[]=[{path:"/a",name:"a",exists:true},{path:"/b",name:"b",exists:true,pinned:true},{path:"/c",name:"c",exists:false}];
describe("shelf state",()=>{
  it("merges paths without losing pin metadata",()=>{expect(addShelf(entries,["/a","/d","/d"])).toEqual([...entries,{path:"/d",name:"d",exists:true}]);});
  it("puts pins first while preserving group order",()=>expect(orderedShelf(entries).map(e=>e.path)).toEqual(["/b","/a","/c"]));
  it("selects one item",()=>expect([...selectPaths(entries,new Set(["/b"]),"/a",null,false,false)]).toEqual(["/a"]));
  it("command toggles selection",()=>expect([...selectPaths(entries,new Set(["/b"]),"/b",null,true,false)]).toEqual([]));
  it("shift selects an inclusive range",()=>expect([...selectPaths(entries,new Set(),"/c","/a",false,true)]).toEqual(["/a","/b","/c"]));
  it("reverse range preserves visual order",()=>expect([...selectPaths(entries,new Set(),"/a","/c",false,true)]).toEqual(["/a","/b","/c"]));
  it("command shift adds to selection",()=>expect([...selectPaths(entries,new Set(["/c"]),"/b","/a",true,true)]).toEqual(["/c","/a","/b"]));
  it("unknown drag completion never removes",()=>expect(removableAfterDrag(entries,["/a"],true,false,undefined)).toEqual([]));
  it("cancelled drag never removes",()=>expect(removableAfterDrag(entries,["/a"],true,false,false)).toEqual([]));
  it("successful drag preserves pins",()=>expect(removableAfterDrag(entries,["/a","/b"],true,false,true)).toEqual(["/a"]));
  it("option drag preserves all",()=>expect(removableAfterDrag(entries,["/a"],true,true,true)).toEqual([]));
  it("disabled auto remove preserves all",()=>expect(removableAfterDrag(entries,["/a"],false,false,true)).toEqual([]));
  it("undo merges without duplicates",()=>expect(restoreShelf([entries[0]!],entries).map(e=>e.path)).toEqual(["/b","/a","/c"]));
});
describe("folder preferences",()=>{
  it("defaults to added, stack, automatic",()=>expect(folderOptions(undefined)).toEqual({sort:"added",display:"stack",view:"auto"}));
  it.each(["name","added","modified","created","kind"] as const)("retains sort %s",sort=>expect(folderOptions({sort}).sort).toBe(sort));
  it.each(["fan","grid","list","auto"] as const)("retains view %s",view=>expect(folderOptions({view}).view).toBe(view));
  it("keeps folder presentation",()=>expect(folderOptions({display:"folder"}).display).toBe("folder"));
});
