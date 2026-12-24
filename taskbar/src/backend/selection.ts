import type haloSdk from "halo";
import { homedir } from "node:os";
import { normalizeConfig } from "../shared/config";
import { foldersAdd, foldersRemove, normalizeState, shelfAdd } from "../shared/model";

type Halo = typeof haloSdk;
type Operation = "shelf" | "pin" | "launcher" | "folder";
interface Target { path: string; isDir: boolean; bundleId?: string }
interface ActionParams { operation: Operation; path: string; remove: boolean }

export function selectionPath(text: string): string | null {
  const path = text.trim().replace(/\/+$/, "");
  return /^(\/|~\/)/.test(path) && !/[\r\n\0]/.test(path) ? path : null;
}

export function registerSelection(halo: Halo): void {
  const stored = async (key: string) => (await halo.storage.get({ key })).value;
  const settings = async () => normalizeConfig(await halo.call("halo.config.get"));
  async function resolve(text: string): Promise<Target | null> {
    const path = selectionPath(text);
    if (!path) return null;
    const { items } = await halo.fs.stat({ paths: [path] });
    const item = items[0];
    if (!item?.exists) return null;
    if (/\.app$/i.test(path)) {
      const app = await halo.app.resolve({ path });
      return { path: item.path, isDir: true, bundleId: app.bundleId };
    }
    return { path: item.path, isDir: !!item.isDir };
  }
  halo.onSelection(async (_text, params) => {
    if (params.kind !== "filePath") return [];
    try {
      const file = params.file;
      if (!file?.exists || !selectionPath(file.path)) return [];
      const target: Target = { path: file.path, isDir: file.isDir };
      if (/\.app$/i.test(file.path)) target.bundleId = (await halo.app.resolve({ path: file.path })).bundleId;
      const [rawState, rawFiles, config] = await Promise.all([stored("state"), stored("files"), settings()]);
      const state = normalizeState(rawState);
      const files = rawFiles as { shelf?: string[] } | null;
      const result: Array<{ title: string; kind: "action"; subtitle: string; action: { type: "capability"; value: string; params: ActionParams } }> = [];
      const add = (operation: Operation, title: string, remove = false) => result.push({ title, kind: "action", subtitle: target.path, action: { type: "capability", value: "actions.selection-update", params: { operation, path: target.path, remove } } });
      const inShelf = files?.shelf?.includes(target.path) ?? false;
      if (config.showShelf || inShelf) add("shelf", inShelf ? "从任务栏中转站移除" : "放进任务栏中转站", inShelf);
      if (target.bundleId) {
        if (!config.messagingApps.includes(target.bundleId)) add("pin", state.pins.includes(target.bundleId) ? "从任务栏取消固定" : "固定到任务栏", state.pins.includes(target.bundleId));
        add("launcher", state.launcher.includes(target.bundleId) ? "从任务栏抽屉取消固定" : "固定到任务栏抽屉", state.launcher.includes(target.bundleId));
      } else if (target.isDir) {
        const exists = config.pinnedFolders.some(f => f.path.replace(/^~(?=\/)/, homedir()) === target.path);
        add("folder", exists ? "从任务栏移除文件夹堆栈" : "加为任务栏文件夹堆栈", exists);
      }
      return result;
    } catch (error) {
      halo.warn("任务栏选区读取失败：" + String(error));
      return [];
    }
  });
  let pending: Promise<unknown> = Promise.resolve();
  halo.command("selection-update", (params: ActionParams) => {
    const work = pending.then(async () => {
      const target = await resolve(params.path);
      if (!target) throw new Error("选中的文件已不存在");
      const config = await settings();
      if (params.operation === "shelf") {
        const raw = await stored("files") as Record<string, unknown> | null;
        const shelf = Array.isArray(raw?.shelf) ? raw.shelf.filter((p): p is string => typeof p === "string") : [];
        await halo.storage.set({ key: "files", value: { ...raw, shelf: params.remove ? shelf.filter(p => p !== target.path) : shelfAdd(shelf, [target.path]) } });
      } else if (params.operation === "folder" && target.isDir && !target.bundleId) {
        const existing = config.pinnedFolders.find(f => f.path.replace(/^~(?=\/)/, homedir()) === target.path);
        const folders = params.remove ? foldersRemove(config.pinnedFolders, existing?.path ?? target.path) : existing ? config.pinnedFolders : foldersAdd(config.pinnedFolders, target.path);
        await halo.call("halo.config.update", { values: { pinnedFolders: folders } });
      } else if ((params.operation === "pin" || params.operation === "launcher") && target.bundleId) {
        const state = normalizeState(await stored("state"));
        const field = params.operation === "pin" ? "pins" : "launcher";
        if (field === "pins" && config.messagingApps.includes(target.bundleId)) throw new Error("常驻消息应用请在任务栏设置中修改");
        state[field] = params.remove ? state[field].filter(b => b !== target.bundleId) : [...new Set([...state[field], target.bundleId])];
        if (!params.remove) state.drawer = state.drawer.filter(b => b !== target.bundleId);
        await halo.storage.set({ key: "state", value: state });
      } else throw new Error("此选区不支持该动作");
      return { toast: { style: "success", message: "任务栏已更新" } };
    });
    pending = work.catch(() => {});
    return work.catch(error => ({ toast: { style: "error", message: String(error) } }));
  });
}
