// 宿主桥：window.halo 的薄封装。所有出站调用的错误统一走 toast，不在各组件里重复。
import type { HaloWeb } from "../../../.halo/app/sdk/web/halo";
import type { Position } from "../shared/types";
import { logLatency } from "./latency";

export const halo = (): HaloWeb => window.halo;

export function toastErr(e: unknown): void {
  const msg = e instanceof Error ? e.message : typeof e === "string" ? e : "";
  void halo().toast("error", msg || "操作失败");
}

/** 宿主返回 {ok:false, error} 时提示；返回原结果。 */
export function check<T>(res: T): T {
  const r = res as { ok?: boolean; error?: string; cancelled?: boolean } | null;
  // 用户在系统确认框里点了取消不是失败，不弹错。
  if (r && r.ok === false && !r.cancelled) toastErr(r.error || "操作失败");
  return res;
}

/** 调宿主并统一兜错。 */
export function run<T>(p: Promise<T>): Promise<T | undefined> {
  const started = performance.now();
  return p.then(check).catch((e: unknown) => { toastErr(e); return undefined; }).finally(() => logLatency("host.operation-settled", started));
}

export interface BarContext { displayId: number | null; displayUUID: string; scale: number }

export function initialBarContext(): BarContext {
  const e = window.haloEdgeBar;
  return { displayId: e ? e.displayId : null, displayUUID: e ? e.displayUUID : "", scale: e ? e.scale : window.devicePixelRatio || 1 };
}

/** 视口主轴长度：底边取宽，左右边取高。 */
export const mainLength = (edge: Position): number => (edge === "bottom" ? window.innerWidth : window.innerHeight);

/** 尽力而为的后台调用（缩略图、预览、监视、刷新）：失败静默，由界面自身的空态/占位表达，不弹 toast 打扰。 */
export function quiet<T>(p: Promise<T>): Promise<T | undefined> {
  return p.then(r => ((r as { ok?: boolean } | null)?.ok === false ? undefined : r)).catch(() => undefined);
}
