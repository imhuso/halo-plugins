import { describe, expect, it } from "vitest";
import { drawerPlace, overlayCommit } from "./geometry";
describe("overlay geometry",()=>{
  it("centers drawer on icon and only clamps at screen edges",()=>{
    expect(drawerPlace({a:400,la:54,c:6,lc:54},{main:240,cross:180},1000)).toEqual({a:307,c:72});
    expect(drawerPlace({a:0,la:54,c:6,lc:54},{main:240,cross:180},1000).a).toBe(8);
  });
  it("covers the complete child extent plus shadow allowance",()=>{
    const result=overlayCommit([], [{g:{a:100,la:200,c:200,lc:300},radius:10,glass:true,clickable:true}],"left",60);
    expect(result.extent).toBe(524);
  });
});
