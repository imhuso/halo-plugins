import { useEffect } from "react";
import type { HaloWeb } from "../../../../.halo/app/sdk/web/halo";
import { menuOpen } from "../menu";
// Esc 逐层退出：有右键菜单时由原生菜单自己处理，本层（面板）留到下一次 Esc。
export function useDismiss(halo:HaloWeb, close:()=>void):void {
  useEffect(() => {
    const off=halo.on("edgebar.keyDown",(e:{key?:string;keyCode?:number})=>{if((e.key==="Escape"||e.keyCode===53)&&!menuOpen.get())close();});
    const dismiss=halo.on("edgebar.dismiss",close);
    const outsidePointer=halo.on("edgebar.outsidePointerDown",close);
    const outside=(e:PointerEvent)=>{if(!(e.target instanceof Element)||!e.target.closest("[data-files-float],.fz-zone,.capsule,[data-card]"))close();};
    document.addEventListener("pointerdown",outside);
    return()=>{off();dismiss();outsidePointer();document.removeEventListener("pointerdown",outside);};
  },[halo,close]);
}
