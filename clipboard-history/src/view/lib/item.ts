import { DATE_BUCKETS, GROUP_COLORS } from "../../shared/constants";
import type { Board, ClipboardItem, FilterToken, SourceApp, Suggestion } from "../../shared/types";
import {
  cleanPreview,
  colorValue,
  effectiveType,
  groupColor,
  hostFor,
  isCodeLike,
  itemKind,
  kindIcon,
  kindLabel,
  linePreview,
  relativeTime,
  typeIcon,
  typeLabel,
} from "../../shared/text";

export {
  cleanPreview,
  colorValue,
  effectiveType,
  groupColor,
  hostFor,
  isCodeLike,
  itemKind,
  kindIcon,
  kindLabel,
  linePreview,
  relativeTime,
  typeIcon,
  typeLabel,
};

export function typeTitle(item: ClipboardItem): string {
  return item.mediaKind === "video" ? "视频" : kindLabel(itemKind(item));
}

export function itemIcon(item: ClipboardItem): string {
  return item.mediaKind === "video" ? "video" : kindIcon(itemKind(item));
}

export function meta(item: ClipboardItem): string {
  const kind = itemKind(item);
  if (kind === "image") return `${item.width || 0} × ${item.height || 0}`;
  if (kind === "color") return String(item.text || "").trim().toUpperCase();
  if (kind === "link") return hostFor(item) || "链接";
  if (kind === "json") return `JSON · ${item.charCount || 0} 个字符`;
  if (kind === "code") return `${item.lineCount || 1} 行代码`;
  if ((item.lineCount || 1) > 1) return `${item.lineCount} 行 · ${item.charCount || 0} 个字符`;
  return `${item.charCount || 0} 个字符`;
}

export function dateBucket(iso: string): string {
  const value = new Date(iso).getTime();
  if (!Number.isFinite(value)) return "older";
  const now = new Date();
  const startToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  if (value >= startToday) return "today";
  if (value >= startToday - 86400000) return "yesterday";
  if (value >= startToday - 6 * 86400000) return "7d";
  return "older";
}

export function matchesDate(item: ClipboardItem, value: string): boolean {
  if (value && value.startsWith("r:")) {
    const [, from, to] = value.split(":");
    const time = new Date(item.updatedAt).getTime();
    if (!Number.isFinite(time)) return false;
    if (from && time < new Date(`${from}T00:00:00`).getTime()) return false;
    if (to && time > new Date(`${to}T23:59:59.999`).getTime()) return false;
    return true;
  }
  return dateBucket(item.updatedAt) === value;
}

export function tokenIcon(filter: FilterToken): string {
  if (filter.dim === "type") return typeIcon(filter.value);
  if (filter.dim === "app") return "app-window";
  if (filter.dim === "date") return "calendar";
  return "folder";
}

export function distinctTypes(items: ClipboardItem[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of items) {
    const value = effectiveType(item);
    if (!seen.has(value)) {
      seen.add(value);
      out.push(value);
    }
  }
  return out;
}

export function distinctApps(items: ClipboardItem[]): Array<{ name: string; iconFile: string }> {
  const map = new Map<string, { name: string; iconFile: string }>();
  for (const item of items) {
    const source: SourceApp | null | undefined = item.source;
    const name = source && source.name;
    if (name && !map.has(name)) map.set(name, { name, iconFile: source.iconFile || "" });
  }
  return Array.from(map.values());
}

export function matchesFilters(item: ClipboardItem, filters: FilterToken[]): boolean {
  for (const filter of filters) {
    if (filter.dim === "type" && effectiveType(item) !== filter.value) return false;
    if (filter.dim === "app" && !(item.source && item.source.name === filter.value)) return false;
    if (filter.dim === "date" && !matchesDate(item, filter.value)) return false;
  }
  return true;
}

export function matchesBoard(item: ClipboardItem, board: string): boolean {
  switch (board) {
    case "clipboard":
      return true;
    case "pinned":
      return item.pinned === true;
    default:
      return Array.isArray(item.boards) && item.boards.includes(board);
  }
}

export function filterItems(items: ClipboardItem[], query: string, board: string, filters: FilterToken[]): ClipboardItem[] {
  const parts = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  let filtered = items.filter((item) => matchesBoard(item, board) && matchesFilters(item, filters));
  if (parts.length) {
    filtered = filtered.filter((item) => {
      const appName = item.source && item.source.name ? item.source.name : "";
      const haystack = `${item.title}\n${item.preview}\n${item.text}\n${kindLabel(itemKind(item))}\n${appName}`.toLowerCase();
      return parts.every((part) => haystack.includes(part));
    });
  }
  return filtered.slice().sort((a, b) => {
    if (board !== "pinned" && a.pinned !== b.pinned) return a.pinned ? -1 : 1;
    return new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime();
  });
}

export function lastToken(query: string): string {
  const match = String(query || "").match(/(\S+)\s*$/);
  return match ? match[1] : "";
}

export function computeSuggest(
  query: string,
  allItems: ClipboardItem[],
  boards: Board[],
  filters: FilterToken[],
): Suggestion[] {
  const q = lastToken(query).toLowerCase();
  if (!q) return [];
  const out: Suggestion[] = [];
  for (const value of distinctTypes(allItems)) {
    const label = typeLabel(value);
    if (label.toLowerCase().includes(q)) {
      out.push({ dim: "type", value, label, dimLabel: "类型", icon: typeIcon(value) });
    }
  }
  for (const app of distinctApps(allItems)) {
    if (app.name.toLowerCase().includes(q)) {
      out.push({ dim: "app", value: app.name, label: app.name, dimLabel: "应用", icon: "app-window", iconFile: app.iconFile });
    }
  }
  for (const board of boards) {
    if (String(board.name).toLowerCase().includes(q)) {
      out.push({ dim: "board", value: board.id, label: board.name, dimLabel: "分组", icon: "folder" });
    }
  }
  for (const bucket of DATE_BUCKETS) {
    if (bucket.label.toLowerCase().includes(q)) {
      out.push({ dim: "date", value: bucket.value, label: bucket.label, dimLabel: "日期", icon: "calendar" });
    }
  }
  return out
    .filter((suggestion) => suggestion.dim === "board"
      || !filters.some((filter) => filter.dim === suggestion.dim && filter.value === suggestion.value))
    .slice(0, 6);
}

export function consumeLastToken(query: string): string {
  return query.replace(/(^|\s)\S+\s*$/, "").trim();
}

export function boardDotColor(board: Pick<Board, "id" | "color">): string {
  return board.color || groupColor(board.id, GROUP_COLORS);
}

