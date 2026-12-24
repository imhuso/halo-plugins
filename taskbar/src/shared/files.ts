// 文件区（固定文件夹 → 中转站 → 废纸篓）纯函数：拖放命中、中转站去重 / 失效、配置归一。
import type { FileItem, PinnedFolder } from "./types";
import { normalizeFolders } from "./model";

/** 命中判定外扩，便于瞄准 */
export const HIT_PAD = 6;

export interface HitRect { left: number; top: number; width: number; height: number }
export interface HitTarget { id: string; rect: HitRect }

/** 多个命中取中心最近者；未命中 null。 */
export function hitTest<T extends HitTarget>(targets: T[], x: number, y: number, pad = HIT_PAD): T | null {
  let best: T | null = null;
  let bestD = Infinity;
  for (const t of targets) {
    const r = t.rect;
    if (x < r.left - pad || x > r.left + r.width + pad || y < r.top - pad || y > r.top + r.height + pad) continue;
    const d = Math.hypot(r.left + r.width / 2 - x, r.top + r.height / 2 - y);
    if (d < bestD) { best = t; bestD = d; }
  }
  return best;
}

export const baseName = (p: string): string => String(p).replace(/\/+$/, "").split("/").pop() || p;

export interface StashEntry { path: string; name: string; exists: boolean; isDir?: boolean }

/** 去重追加；返回新列表与真正新增的路径。 */
export function mergeStash(list: StashEntry[], paths: unknown[] | undefined): { list: StashEntry[]; added: string[] } {
  const seen = new Set(list.map((e) => e.path));
  const next = list.slice();
  const added: string[] = [];
  for (const p of paths || []) {
    if (typeof p !== "string" || !p || seen.has(p)) continue;
    seen.add(p);
    next.push({ path: p, name: baseName(p), exists: true });
    added.push(p);
  }
  return { list: next, added };
}

/** 用 fs.stat 结果原地更新 exists / name / isDir；返回是否有变化。 */
export function applyStat(list: StashEntry[], items: Array<Partial<FileItem> & { path: string }> | undefined): boolean {
  const by = new Map((items || []).map((i) => [i.path, i]));
  let changed = false;
  for (const e of list) {
    const s = by.get(e.path);
    if (!s) continue;
    const exists = s.exists !== false;
    if (e.exists !== exists) { e.exists = exists; changed = true; }
    if (s.name && e.name !== s.name) { e.name = s.name; changed = true; }
    if (s.isDir !== e.isDir) { e.isDir = s.isDir; changed = true; }
  }
  return changed;
}

export interface FilesConfig { showShelf: boolean; showTrash: boolean; pinnedFolders: PinnedFolder[] }

export function normalizeFilesConfig(c: { showShelf?: unknown; showTrash?: unknown; pinnedFolders?: unknown } | null | undefined): FilesConfig {
  const v = c || {};
  return {
    showShelf: v.showShelf !== false,
    showTrash: v.showTrash !== false,
    pinnedFolders: normalizeFolders(Array.isArray(v.pinnedFolders) ? v.pinnedFolders : null),
  };
}

/** 文件区项的稳定顺序：folders → stash → trash */
export interface FileSlot { key: string; kind: "folder" | "stash" | "trash"; folder?: PinnedFolder }
export function fileSlots(cfg: FilesConfig): FileSlot[] {
  const out: FileSlot[] = cfg.pinnedFolders.map((f) => ({ key: "f:" + f.path, kind: "folder", folder: f }));
  if (cfg.showShelf) out.push({ key: "stash", kind: "stash" });
  if (cfg.showTrash) out.push({ key: "trash", kind: "trash" });
  return out;
}

/** 堆栈 / 列表日期：今天 / 昨天 / N 天前 / M月D日（modified 秒或毫秒）。 */
export function relTime(modified: number | undefined, now = new Date()): string {
  if (!modified) return "";
  const d = new Date(modified < 1e12 ? modified * 1000 : modified);
  const days = Math.floor((+new Date(now.getFullYear(), now.getMonth(), now.getDate()) - +new Date(d.getFullYear(), d.getMonth(), d.getDate())) / 864e5);
  if (days <= 0) return "今天";
  if (days === 1) return "昨天";
  if (days < 7) return days + " 天前";
  return (d.getMonth() + 1) + "月" + d.getDate() + "日";
}

/** 过滤隐藏文件 / 不存在项，按修改时间新→旧，同时间按名称。 */
export function sortItems(items: FileItem[] | undefined): FileItem[] {
  const ts = (v: FileItem) => +(v.modified || 0);
  return (items || [])
    .filter((i) => i && i.exists !== false && i.name && i.name[0] !== ".")
    .sort((a, b) => (ts(b) - ts(a)) || a.name.localeCompare(b.name, "zh"));
}

/** 文件夹显示名：~ → 「个人」，其余取末段。 */
export const folderTitle = (path: string): string => (path === "~" ? "个人" : baseName(path));
