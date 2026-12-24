const halo = window.halo;

/**
 * 是否可用宿主 SDK 的 halo.data。
 *
 * window.halo 是 Proxy：旧宿主没实现 halo.data 时，访问它得到的是"命名空间代理"——
 * 一个每次调用都发 IPC、返回 Promise 的函数，typeof 判不出来。这里**探测一次**：
 * 调用 halo.data("") 看返回是否为字符串（真实现是同步返回字符串）。结果缓存，
 * 旧宿主最多发 1 次 IPC，之后绝不再发，杜绝每帧刷爆消息→OOM→反复重启。
 */
let sdkReady: boolean | undefined;
function hostDataReady(): boolean {
  if (sdkReady === undefined) {
    sdkReady = false;
    try {
      const fn = (halo as { data?: unknown }).data;
      if (typeof fn === "function" && typeof (fn as (f: string) => unknown)("") === "string") {
        sdkReady = true;
      }
    } catch {
      sdkReady = false;
    }
  }
  return sdkReady;
}

/**
 * 运行期资源 URL（图标/缩略图等，落在 storage/<插件>/ 下）。委托宿主 SDK 的 halo.data()——
 * URL 规则只活在框架里，插件不写任何 __data__ 字面量。旧宿主无该能力时返回空串（不显示资源，
 * 但绝不刷 IPC/崩溃）；重编 App 后即可正常加载。
 */
export function dataUrl(file: string | null | undefined): string {
  return hostDataReady() ? halo.data(file) : "";
}
