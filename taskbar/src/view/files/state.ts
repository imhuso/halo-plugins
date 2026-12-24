import { mergeStash, type StashEntry } from "../../shared/files";
import type { FolderView } from "../../shared/types";

export interface ShelfEntry extends StashEntry { pinned?: boolean }
export type FolderSort = "name" | "added" | "modified" | "created" | "kind";
export interface FolderOptions { sort: FolderSort; display: "folder" | "stack"; view: FolderView }
export const SPRING_DELAY = 600;
export const UNDO_DELAY = 4000;
export const defaultFolderOptions: FolderOptions = { sort: "added", display: "stack", view: "auto" };
export function folderOptions(value: Partial<FolderOptions> | undefined): FolderOptions {
  return { sort: ["name", "added", "modified", "created", "kind"].includes(value?.sort || "") ? value!.sort! : "added", display: value?.display === "folder" ? "folder" : "stack", view: ["auto", "fan", "grid", "list"].includes(value?.view || "") ? value!.view! : "auto" };
}
export function addShelf(entries: ShelfEntry[], paths: string[]): ShelfEntry[] {
  const merged = mergeStash(entries, paths).list;
  return merged.map(entry => entries.find(old => old.path === entry.path) || entry);
}
export function orderedShelf(entries: ShelfEntry[]): ShelfEntry[] {
  return entries.filter(e => e.pinned).concat(entries.filter(e => !e.pinned));
}
export function selectPaths(entries: ShelfEntry[], selected: Set<string>, path: string, anchor: string | null, meta: boolean, shift: boolean): Set<string> {
  if (shift && anchor) {
    const a = entries.findIndex(e => e.path === anchor), b = entries.findIndex(e => e.path === path);
    if (a >= 0 && b >= 0) return new Set([...(meta ? selected : []), ...entries.slice(Math.min(a,b), Math.max(a,b)+1).map(e => e.path)]);
  }
  if (!meta) return new Set([path]);
  const next = new Set(selected); if (next.has(path)) next.delete(path); else next.add(path); return next;
}
export function removableAfterDrag(entries: ShelfEntry[], paths: string[], autoRemove: boolean, option: boolean, completed: boolean | undefined): string[] {
  if (!autoRemove || option || completed !== true) return [];
  return entries.filter(e => paths.includes(e.path) && !e.pinned).map(e => e.path);
}
export function restoreShelf(current: ShelfEntry[], removed: ShelfEntry[]): ShelfEntry[] {
  return orderedShelf([...current, ...removed.filter(e => !current.some(c => c.path === e.path))]);
}
