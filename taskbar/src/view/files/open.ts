import type { HaloWeb } from "../../../../.halo/app/sdk/web/halo";

/** reveal 在自定义文件管理器中打开父目录，不承诺选中条目。 */
export function openFileLocation(halo: HaloWeb, path: string, isDir: boolean | undefined, app = "", reveal = false): Promise<{ok: boolean}> {
  const bundleId = app.trim();
  if (reveal && !bundleId) return halo.fs.reveal({path});
  const target = reveal ? path.replace(/\/+$/, "").replace(/\/[^/]*$/, "") || "/" : path;
  return halo.open({target, ...(bundleId && (isDir || reveal) ? {app: bundleId} : {})});
}
