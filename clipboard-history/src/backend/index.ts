#!/usr/bin/env node

import crypto from "node:crypto";
import os from "node:os";
import path from "node:path";
import { nanoid } from "nanoid";
import halo from "halo";
import {
  DEFAULT_CONFIG,
  MAX_ITEMS_LIMIT,
  MAX_RICH_HTML,
  MAX_RICH_RTF_B64,
  MAX_TEXT_LENGTH_LIMIT,
  UI_ITEM_LIMIT,
  UI_RICH_HTML_LIMIT,
  UI_TEXT_LIMIT,
} from "../shared/constants";
import type { Board, ClipboardConfig, ClipboardItem, PublicState, SourceApp } from "../shared/types";
import { collapse, relativeTime, textKind, titleFor } from "../shared/text";

type Timer = ReturnType<typeof setTimeout>;

interface ClipboardReadResult {
  text?: string;
  changeCount?: number;
  types?: string[];
  files?: string[];
  rtf?: string;
  html?: string;
  source?: { name?: string; bundleId?: string };
}

interface RichPayload {
  rtf: string | null;
  html: string | null;
}

interface ImageReadResult {
  ok?: boolean;
  hash?: string;
  thumbFile?: string;
  imageFile?: string;
  width?: number;
  height?: number;
  path?: string;
  name?: string;
}

interface CommandParams {
  id?: string;
  ids?: string[];
  text?: string;
  query?: string;
  name?: string;
  color?: string | null;
  itemId?: string | null;
  boardId?: string;
  on?: boolean;
  toggle?: boolean;
}

interface StoredHistory {
  items?: Array<Partial<ClipboardItem>>;
  boards?: Array<Partial<Board>>;
}

const IMAGE_TYPE_RE = /png|tiff|jpeg|gif|public\.image/i;
const IMAGE_EXT_RE = /\.(png|jpe?g|gif|webp|heic|heif|tiff?|bmp)$/i;
const VIDEO_EXT_RE = /\.(mp4|mov|m4v|avi|mkv|webm|flv|wmv|mpe?g|3gp)$/i;
const PLUGIN_NAME = process.env.HALO_PLUGIN_NAME || "com.imhuso.halo.clipboard-history";

let config: ClipboardConfig = { ...DEFAULT_CONFIG };
let items: ClipboardItem[] = [];
let boards: Board[] = [];
let selectedIDs: string[] = [];
let loaded = false;
let lastChangeCount: number | null = null;
let lastSignature = "";
let pollTimer: Timer | null = null;
let saveTimer: Timer | null = null;
let knownInternalTextHash: string | null = null;
let knownInternalImageHash: string | null = null;

const sourceIconCache = new Map<string, Pick<SourceApp, "iconFile" | "iconColor">>();

function clamp(value: unknown, min: number, max: number): number {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return min;
  return Math.min(Math.max(numeric, min), max);
}

function normalizeConfig(raw: Partial<ClipboardConfig> | null | undefined): ClipboardConfig {
  const cfg: ClipboardConfig = { ...DEFAULT_CONFIG, ...(raw || {}) };
  cfg.maxItems = Math.round(clamp(cfg.maxItems, 50, MAX_ITEMS_LIMIT));
  cfg.maxTextLength = Math.round(clamp(cfg.maxTextLength, 1000, MAX_TEXT_LENGTH_LIMIT));
  cfg.pollInterval = clamp(cfg.pollInterval, 0.3, 5);
  cfg.preserveClipboardOnPaste = cfg.preserveClipboardOnPaste === true;
  cfg.hotkeyEnabled = cfg.hotkeyEnabled !== false;
  cfg.hotkeyCombo = cfg.hotkeyCombo
    || (cfg.hotkeyKey ? `${cfg.hotkeyModifiers || ""}+${cfg.hotkeyKey}` : DEFAULT_CONFIG.hotkeyCombo);
  return cfg;
}

function nowISO(): string {
  return new Date().toISOString();
}

function hashText(text: string): string {
  return crypto.createHash("sha1").update(String(text)).digest("hex");
}

// 仅当 HTML 含「真实颜色」(非纯黑/纯白默认色) 时才采集富文本——纯文本默认色既无渲染价值、又白占存储，
// 且渲染到深色卡会看不见。颜色判定排除 black/#000/#000000/rgb(0,0,0) 与 white/#fff/#ffffff/rgb(255,255,255)。
function htmlHasRealColor(html: string): boolean {
  const re = /(?:^|[^-\w])color\s*:\s*([^;"']+)/gi;
  let match: RegExpExecArray | null;
  while ((match = re.exec(html)) !== null) {
    const value = match[1].trim().toLowerCase();
    if (value === "black" || /^#0{3}$|^#0{6}$/.test(value) || /^rgba?\(\s*0\s*,\s*0\s*,\s*0/.test(value)) continue;
    if (value === "white" || /^#f{3}$|^#f{6}$/.test(value) || /^rgba?\(\s*255\s*,\s*255\s*,\s*255/.test(value)) continue;
    return true;
  }
  return false;
}

// 从剪贴板读取结果提取富文本：超限或无真实颜色一律丢弃（只留纯文本，护住存储与热路径）。
function extractRich(res: ClipboardReadResult): RichPayload {
  const html = typeof res.html === "string" ? res.html : "";
  const rtf = typeof res.rtf === "string" ? res.rtf : "";
  if (!html || html.length > MAX_RICH_HTML || !htmlHasRealColor(html)) return { rtf: null, html: null };
  return { html, rtf: rtf && rtf.length <= MAX_RICH_RTF_B64 ? rtf : null };
}

function makeItem(
  text: string,
  types: string[],
  source: SourceApp | null,
  rich: RichPayload = { rtf: null, html: null },
): ClipboardItem {
  const createdAt = nowISO();
  const hash = hashText(text);
  return {
    id: `${Date.now().toString(36)}-${hash.slice(0, 10)}`,
    hash,
    text,
    title: titleFor(text),
    preview: collapse(text, 240),
    kind: textKind(text),
    types: Array.isArray(types) ? types : [],
    charCount: text.length,
    lineCount: Math.max(1, String(text).split(/\r?\n/).length),
    source: source || null,
    rtf: rich.rtf,
    html: rich.html,
    boards: [],
    createdAt,
    updatedAt: createdAt,
    lastUsedAt: null,
    useCount: 0,
    pinned: false,
  };
}

function promote(item: ClipboardItem): void {
  const index = items.indexOf(item);
  if (index > 0) {
    items.splice(index, 1);
    items.unshift(item);
  }
  item.updatedAt = nowISO();
}

function reclaim(removed: ClipboardItem[]): void {
  const files = removed
    .filter((item) => item.kind === "image")
    .flatMap((item) => [item.thumbFile, item.imageFile])
    .filter((file): file is string => Boolean(file));
  if (files.length) {
    halo.clipboard.deleteImage({ files }).catch(() => {});
  }
}

function prune(): void {
  const pinned = items.filter((item) => item.pinned);
  const regular = items.filter((item) => !item.pinned);
  const keepRegular = Math.max(0, config.maxItems - pinned.length);
  reclaim(regular.slice(keepRegular));
  items = [...pinned, ...regular.slice(0, keepRegular)];
}

function serializeItem(item: Partial<ClipboardItem>): ClipboardItem {
  const rawText = String(item.text || "");
  const kind = item.kind || textKind(rawText);
  const text = kind === "image" ? rawText : rawText.slice(0, MAX_TEXT_LENGTH_LIMIT);
  const createdAt = item.createdAt || nowISO();
  return {
    id: String(item.id || `${Date.now().toString(36)}-${hashText(text).slice(0, 10)}`),
    hash: String(item.hash || hashText(text)),
    text,
    title: String(item.title || titleFor(text)),
    preview: String(item.preview || collapse(text, 240)),
    kind,
    types: Array.isArray(item.types) ? item.types : [],
    charCount: text.length,
    lineCount: Math.max(1, text.split(/\r?\n/).length),
    source: item.source || null,
    rtf: typeof item.rtf === "string" && item.rtf.length <= MAX_RICH_RTF_B64 ? item.rtf : null,
    html: typeof item.html === "string" && item.html.length <= MAX_RICH_HTML ? item.html : null,
    boards: Array.isArray(item.boards) ? item.boards : [],
    thumbFile: item.thumbFile || null,
    imageFile: item.imageFile || null,
    mediaKind: item.mediaKind || null,
    filePath: item.filePath || null,
    width: item.width || null,
    height: item.height || null,
    createdAt,
    updatedAt: item.updatedAt || createdAt,
    lastUsedAt: item.lastUsedAt || null,
    useCount: item.useCount || 0,
    pinned: item.pinned === true,
  };
}

function storageFilePath(file: string | null | undefined): string {
  const rel = String(file || "");
  if (!rel) return "";
  const safe = PLUGIN_NAME.replace(/\//g, "_");
  const root = path.join(os.homedir(), ".halo", "storage", safe);
  const full = path.resolve(root, rel);
  const out = path.relative(root, full);
  if (out.startsWith("..") || path.isAbsolute(out)) return "";
  return full;
}

function imagePathFor(item: ClipboardItem | null | undefined): string {
  if (!item || item.kind !== "image") return "";
  return item.filePath || storageFilePath(item.imageFile);
}

function imagePathReference(item: ClipboardItem | null | undefined): string {
  const imagePath = imagePathFor(item);
  return imagePath ? ` @${imagePath}` : "";
}

function publicItem(item: ClipboardItem): ClipboardItem {
  const serialized = serializeItem(item);
  const text = serialized.text || "";
  const html = serialized.html || null;
  return {
    ...serialized,
    text: text.length > UI_TEXT_LIMIT ? `${text.slice(0, UI_TEXT_LIMIT)}\n…` : text,
    truncated: text.length > UI_TEXT_LIMIT,
    // RTF 仅后端持有供粘贴，不下发 UI；HTML 截断供渲染；rich 作为「有富文本」标志
    rtf: null,
    html: html && html.length > UI_RICH_HTML_LIMIT ? html.slice(0, UI_RICH_HTML_LIMIT) : html,
    rich: Boolean(html),
    imagePath: imagePathFor(item) || null,
  };
}

function fullPublicItem(item: ClipboardItem): ClipboardItem {
  const serialized = serializeItem(item);
  return {
    ...serialized,
    truncated: false,
    rtf: null,
    html: serialized.html || null,
    rich: Boolean(serialized.html),
    imagePath: imagePathFor(item) || null,
  };
}

function publicState(): PublicState {
  return {
    items: items.slice(0, UI_ITEM_LIMIT).map(publicItem),
    boards: boards.map((board) => ({ id: board.id, name: board.name, color: board.color || null })),
    selectedIDs,
    config: {
      maxItems: config.maxItems,
      preserveClipboardOnPaste: config.preserveClipboardOnPaste,
      hotkeyEnabled: config.hotkeyEnabled,
    },
  };
}

async function load(): Promise<void> {
  if (loaded) return;
  loaded = true;
  const res = await halo.storage.get({ key: "history" }).catch(() => null);
  const raw = (res && res.value) as StoredHistory | null;
  if (raw && Array.isArray(raw.items)) {
    items = raw.items
      .filter((item) => item && (item.kind === "image"
        ? Boolean(item.thumbFile)
        : (typeof item.text === "string" && item.text.trim())))
      .map((item) => serializeItem(item));
    prune();
  }
  if (raw && Array.isArray(raw.boards)) {
    boards = raw.boards
      .filter((board) => board && board.id && board.name)
      .map((board) => ({
        id: String(board.id),
        name: String(board.name),
        color: board.color || null,
      }));
  }
  await refreshStatus();
}

function scheduleSave(): void {
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    saveTimer = null;
    halo.storage.set({ key: "history", value: { items: items.map(serializeItem), boards } })
      .catch((error: Error) => halo.warn(`保存剪贴板历史失败：${error.message}`));
  }, 250);
}

async function broadcastState(): Promise<void> {
  selectedIDs = selectedIDs.filter((id) => items.some((item) => item.id === id));
  await refreshStatus();
  scheduleSave();
}

function upsertText(
  text: string,
  types: string[],
  origin: "clipboard" | "internal",
  sourceApp: SourceApp | null,
  rich: RichPayload = { rtf: null, html: null },
): boolean {
  const clean = String(text || "").trim();
  if (!clean) return false;
  if (clean.length > config.maxTextLength) return false;
  const hash = hashText(clean);
  if (origin === "internal" && knownInternalTextHash === hash) return false;

  const existingIndex = items.findIndex((item) => item.hash === hash);
  if (existingIndex >= 0) {
    const item = { ...items[existingIndex] };
    item.updatedAt = nowISO();
    item.types = Array.isArray(types) ? types : item.types;
    item.title = titleFor(clean);
    item.preview = collapse(clean, 240);
    // 同一文本再次复制：用最新一次的富文本（可能从无色变有色，或反之）
    item.rtf = rich.rtf;
    item.html = rich.html;
    if (sourceApp) item.source = sourceApp;
    items.splice(existingIndex, 1);
    items.unshift(item);
  } else {
    items.unshift(makeItem(clean, types, sourceApp, rich));
  }
  prune();
  broadcastState();
  return true;
}

async function resolveSource(raw: ClipboardReadResult["source"]): Promise<SourceApp | null> {
  if (!raw || !raw.bundleId) {
    return raw && raw.name ? { name: raw.name, bundleId: "", iconFile: null, iconColor: null } : null;
  }
  const bundleId = String(raw.bundleId);
  let cached = sourceIconCache.get(bundleId);
  if (cached === undefined) {
    const result = await halo.app.icon({ bundleId }).catch(() => null);
    cached = {
      iconFile: result && result.ok && result.file ? result.file : null,
      iconColor: result && result.ok && result.color ? result.color : null,
    };
    sourceIconCache.set(bundleId, cached);
  }
  return { name: raw.name || "", bundleId, iconFile: cached.iconFile, iconColor: cached.iconColor };
}

async function upsertImage(types: string[], source: SourceApp | null): Promise<void> {
  const result = await halo.clipboard.readImage({ maxEdge: 320 }).catch(() => null) as ImageReadResult | null;
  if (!result || !result.ok || !result.hash) return;
  if (knownInternalImageHash && result.hash === knownInternalImageHash) {
    knownInternalImageHash = null;
    return;
  }
  const existingIndex = items.findIndex((item) => item.hash === result.hash);
  if (existingIndex >= 0) {
    const item = { ...items[existingIndex] };
    item.updatedAt = nowISO();
    if (source) item.source = source;
    items.splice(existingIndex, 1);
    items.unshift(item);
    prune();
    broadcastState();
    return;
  }
  const createdAt = nowISO();
  items.unshift({
    id: `img-${result.hash}`,
    hash: result.hash,
    kind: "image",
    text: "",
    title: "图片",
    preview: `${result.width}×${result.height}`,
    types: Array.isArray(types) ? types : [],
    thumbFile: result.thumbFile,
    imageFile: result.imageFile,
    width: result.width,
    height: result.height,
    charCount: 0,
    lineCount: 1,
    source: source || null,
    boards: [],
    createdAt,
    updatedAt: createdAt,
    lastUsedAt: null,
    useCount: 0,
    pinned: false,
  });
  prune();
  broadcastState();
}

async function upsertVideo(types: string[], source: SourceApp | null): Promise<void> {
  const result = await halo.clipboard.readFilePoster({ maxEdge: 320 }).catch(() => null) as ImageReadResult | null;
  if (!result || !result.ok || !result.hash) return;
  if (knownInternalImageHash && result.hash === knownInternalImageHash) {
    knownInternalImageHash = null;
    return;
  }
  const existingIndex = items.findIndex((item) => item.hash === result.hash);
  if (existingIndex >= 0) {
    const item = { ...items[existingIndex] };
    item.updatedAt = nowISO();
    if (source) item.source = source;
    items.splice(existingIndex, 1);
    items.unshift(item);
    prune();
    broadcastState();
    return;
  }
  const createdAt = nowISO();
  items.unshift({
    id: `vid-${result.hash}`,
    hash: result.hash,
    kind: "image",
    mediaKind: "video",
    text: "",
    title: result.name || "视频",
    preview: result.name || `${result.width}×${result.height}`,
    types: Array.isArray(types) ? types : [],
    thumbFile: result.thumbFile,
    imageFile: result.imageFile,
    filePath: result.path || null,
    width: result.width,
    height: result.height,
    charCount: 0,
    lineCount: 1,
    source: source || null,
    boards: [],
    createdAt,
    updatedAt: createdAt,
    lastUsedAt: null,
    useCount: 0,
    pinned: false,
  });
  prune();
  broadcastState();
}

async function pollClipboard(): Promise<void> {
  const res = await halo.clipboard.read().catch(() => null) as ClipboardReadResult | null;
  if (!res) return;
  const changeCount = Number(res.changeCount);
  const text = String(res.text || "");
  const types = res.types || [];
  const files = res.files || [];
  const isImage = files.some((file) => IMAGE_EXT_RE.test(file))
    || (!text.trim() && types.some((type) => IMAGE_TYPE_RE.test(type)));
  const isVideo = !isImage && files.some((file) => VIDEO_EXT_RE.test(file));
  const signature = isImage ? `img:${changeCount}`
    : isVideo ? `vid:${changeCount}`
      : `${changeCount}:${hashText(text)}`;
  if (signature === lastSignature) return;
  lastSignature = signature;
  if (Number.isFinite(changeCount) && changeCount === lastChangeCount) return;
  lastChangeCount = Number.isFinite(changeCount) ? changeCount : lastChangeCount;
  if (!isImage && !isVideo && knownInternalTextHash && hashText(text) === knownInternalTextHash) {
    knownInternalTextHash = null;
    return;
  }
  const source = await resolveSource(res.source);
  if (isImage) {
    await upsertImage(types, source);
  } else if (isVideo) {
    await upsertVideo(types, source);
  } else {
    upsertText(text, types, "clipboard", source, extractRich(res));
  }
}

function restartPolling(): void {
  if (pollTimer) clearInterval(pollTimer);
  pollTimer = setInterval(pollClipboard, Math.round(config.pollInterval * 1000));
  pollClipboard();
}

async function syncHotkey(): Promise<void> {
  await halo.hotkey.unregister({ token: "open" }).catch(() => {});
  if (!config.hotkeyEnabled) return;
  const { modifiers, key } = halo.parseHotkey(config.hotkeyCombo, DEFAULT_CONFIG.hotkeyCombo);
  if (!key) return;
  await halo.hotkey.register({ token: "open", modifiers, key, action: "open", params: { toggle: true } })
    .catch((error: Error) => halo.warn(`注册剪贴板热键失败：${error.message}`));
}

async function refreshStatus(): Promise<void> {
  await halo.status.set({
    title: "剪贴板",
    value: `${items.length}`,
    subtitle: items[0] ? items[0].preview : "还没有记录",
    state: "active",
    group: "效率",
    menu: [
      { title: "打开剪贴板", action: "open", params: { toggle: false } },
    ],
  }).catch(() => {});
}

function scoreItem(item: ClipboardItem, query: string): number {
  if (!query) return 0;
  const q = query.toLowerCase();
  const text = item.text.toLowerCase();
  const title = item.title.toLowerCase();
  if (title === q || text === q) return 100;
  if (title.startsWith(q)) return 90;
  if (text.includes(q)) return 60;
  const parts = q.split(/\s+/).filter(Boolean);
  if (parts.length && parts.every((part) => text.includes(part))) return 50;
  return -1;
}

function filteredItems(query: string | undefined): ClipboardItem[] {
  const q = String(query || "").trim();
  return items
    .map((item, index) => ({ item, index, score: scoreItem(item, q) }))
    .filter((entry) => !q || entry.score >= 0)
    .sort((a, b) => {
      if (a.item.pinned !== b.item.pinned) return a.item.pinned ? -1 : 1;
      if (a.score !== b.score) return b.score - a.score;
      return a.index - b.index;
    })
    .map((entry) => entry.item);
}

function metaText(item: ClipboardItem): string {
  if (item.kind === "json") return `JSON · ${item.charCount} 字符`;
  if (item.kind === "link") return "链接";
  if (item.lineCount > 1) return `${item.lineCount} 行 · ${item.charCount} 字符`;
  return `${item.charCount} 字符`;
}

function findItem(id: string | undefined): ClipboardItem | undefined {
  return items.find((entry) => entry.id === id);
}

function textItemsFromIDs(ids: string[]): ClipboardItem[] {
  return ids
    .map((id) => findItem(id))
    .filter((item): item is ClipboardItem => Boolean(item));
}

halo.onQuery(async (text: string) => {
  await load();
  const results = filteredItems(text).filter((item) => item.kind !== "image").slice(0, 9);
  if (!items.length) {
    return [{ title: "还没有剪贴板记录", subtitle: "复制一段文字后会自动出现在这里", kind: "hint" }];
  }
  if (!results.length) {
    return [{ title: "没有匹配的剪贴板记录", subtitle: "换个关键词试试", kind: "hint" }];
  }
  return results.map((item) => ({
    title: item.title,
    subtitle: `${item.pinned ? "已收藏 · " : ""}${metaText(item)} · ${relativeTime(item.updatedAt)}`,
    action: { type: "paste", value: item.text },
    kind: "paste",
  }));
});

halo.command("state", async () => {
  await load();
  await pollClipboard();
  return publicState();
});

halo.command("item", async (params: CommandParams) => {
  await load();
  const item = findItem(params && params.id);
  if (!item) return { ok: false, error: "记录不存在" };
  return { ok: true, item: fullPublicItem(item) };
});

halo.command("search", async (params: CommandParams) => {
  await load();
  return { items: filteredItems(params && params.query).slice(0, UI_ITEM_LIMIT).map(publicItem) };
});

// 粘贴文本项：rich=true 默认携带富文本(rtf/html)保留颜色；rich=false 纯文本粘贴（菜单「粘贴为纯文本」）。
async function pasteTextItem(item: ClipboardItem, rich: boolean): Promise<{ ok: boolean; error?: string }> {
  item.useCount = (item.useCount || 0) + 1;
  item.lastUsedAt = nowISO();
  knownInternalTextHash = item.hash;
  promote(item);
  const result = await halo.clipboard.paste({
    text: item.text,
    rtf: rich && item.rtf ? item.rtf : undefined,
    html: rich && item.html ? item.html : undefined,
    preserveExisting: config.preserveClipboardOnPaste,
    feature: rich ? "剪贴板历史" : "剪贴板纯文本粘贴",
  }).catch((error: Error) => ({ ok: false, error: error.message }));
  scheduleSave();
  return result;
}

halo.command("paste", async (params: CommandParams) => {
  await load();
  const item = findItem(params && params.id);
  if (!item) return { ok: false, error: "记录不存在" };
  return pasteTextItem(item, true);
});

halo.command("pastePlain", async (params: CommandParams) => {
  await load();
  const item = findItem(params && params.id);
  if (!item) return { ok: false, error: "记录不存在" };
  return pasteTextItem(item, false);
});

halo.command("pasteMany", async (params: CommandParams) => {
  await load();
  const ids = Array.isArray(params?.ids) ? params.ids.filter((id): id is string => typeof id === "string") : [];
  const list = textItemsFromIDs(ids);
  if (!list.length) return { ok: false, error: "无选中项" };
  const text = list.filter((item) => item.kind !== "image").map((item) => item.text).join("\n");
  if (!text.trim()) return { ok: false, error: "选中项没有可粘贴文本" };
  for (const item of list) {
    item.useCount = (item.useCount || 0) + 1;
    item.lastUsedAt = nowISO();
  }
  knownInternalTextHash = hashText(text);
  const result = await halo.clipboard.paste({
    text,
    preserveExisting: config.preserveClipboardOnPaste,
    feature: "剪贴板批量粘贴",
  }).catch((error: Error) => ({ ok: false, error: error.message }));
  scheduleSave();
  return result;
});

halo.command("copy", async (params: CommandParams) => {
  await load();
  const item = findItem(params && params.id);
  if (!item) return { ok: false, error: "记录不存在" };
  knownInternalTextHash = item.hash;
  // 复制回系统剪贴板时一并带上富文本，保证再粘贴到 Word 等仍有颜色
  await halo.clipboard.write({
    text: item.text,
    rtf: item.rtf || undefined,
    html: item.html || undefined,
  });
  item.useCount = (item.useCount || 0) + 1;
  item.lastUsedAt = nowISO();
  promote(item);
  scheduleSave();
  return { ok: true };
});

halo.command("copyImage", async (params: CommandParams) => {
  await load();
  const item = findItem(params && params.id);
  if (!item || item.kind !== "image" || !item.imageFile) return { ok: false, error: "图片不存在" };
  knownInternalImageHash = item.hash;
  const fallbackText = imagePathReference(item) || undefined;
  const result = item.filePath
    ? await halo.clipboard.writeFile({ path: item.filePath, fallbackText }).catch((error: Error) => ({ ok: false, error: error.message }))
    : await halo.clipboard.writeImage({ file: item.imageFile, fallbackText }).catch((error: Error) => ({ ok: false, error: error.message }));
  if (result && result.ok) {
    item.useCount = (item.useCount || 0) + 1;
    item.lastUsedAt = nowISO();
    promote(item);
    scheduleSave();
  }
  return result || { ok: false };
});

halo.command("copyImagePath", async (params: CommandParams) => {
  await load();
  const item = findItem(params && params.id);
  const imagePath = imagePathFor(item);
  if (!imagePath || !item) return { ok: false, error: "图片路径不存在" };
  knownInternalTextHash = hashText(imagePath);
  await halo.clipboard.write({ text: imagePath });
  item.useCount = (item.useCount || 0) + 1;
  item.lastUsedAt = nowISO();
  promote(item);
  scheduleSave();
  return { ok: true, path: imagePath };
});

halo.command("pasteImage", async (params: CommandParams) => {
  await load();
  const item = findItem(params && params.id);
  if (!item || item.kind !== "image" || !item.imageFile) return { ok: false, error: "图片不存在" };
  knownInternalImageHash = item.hash;
  promote(item);
  item.useCount = (item.useCount || 0) + 1;
  item.lastUsedAt = nowISO();
  const fallbackText = imagePathReference(item) || undefined;
  const result = item.filePath
    ? await halo.clipboard.writeFile({ path: item.filePath, paste: true, fallbackText }).catch((error: Error) => ({ ok: false, error: error.message }))
    : await halo.clipboard.writeImage({ file: item.imageFile, paste: true, fallbackText }).catch((error: Error) => ({ ok: false, error: error.message }));
  scheduleSave();
  return result || { ok: false };
});

async function pasteImagePath(params: CommandParams): Promise<{ ok: boolean; error?: string; accessibilityTrusted?: boolean }> {
  await load();
  const item = findItem(params && params.id);
  const reference = imagePathReference(item);
  if (!reference || !item) return { ok: false, error: "图片路径不存在" };
  knownInternalTextHash = hashText(reference);
  promote(item);
  item.useCount = (item.useCount || 0) + 1;
  item.lastUsedAt = nowISO();
  const result = await halo.clipboard.paste({
    text: reference,
    preserveExisting: config.preserveClipboardOnPaste,
    feature: "剪贴板粘贴图片引用",
  }).catch((error: Error) => ({ ok: false, error: error.message }));
  scheduleSave();
  return result;
}

halo.command("pasteImageTerminal", pasteImagePath);
halo.command("pasteImagePath", pasteImagePath);

halo.command("update", async (params: CommandParams) => {
  await load();
  const item = findItem(params && params.id);
  if (!item) return { ok: false, error: "记录不存在" };
  if (item.kind === "image") return { ok: false, error: "图片不可编辑" };
  const text = String((params && params.text) != null ? params.text : "");
  if (!text.trim()) return { ok: false, error: "内容不能为空" };
  item.text = text;
  item.title = titleFor(text);
  item.preview = collapse(text, 240);
  item.kind = textKind(text);
  item.hash = hashText(text);
  item.charCount = text.length;
  item.lineCount = Math.max(1, text.split(/\r?\n/).length);
  // 手动编辑后原富文本已与正文不符，清掉避免渲染/粘贴出旧颜色
  item.rtf = null;
  item.html = null;
  item.updatedAt = nowISO();
  knownInternalTextHash = item.hash;
  await broadcastState();
  return { ok: true };
});

halo.command("togglePin", async (params: CommandParams) => {
  await load();
  const item = findItem(params && params.id);
  if (!item) return { ok: false };
  item.pinned = !item.pinned;
  items.sort((a, b) => {
    if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
    return new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime();
  });
  await broadcastState();
  return { ok: true, pinned: item.pinned };
});

halo.command("delete", async (params: CommandParams) => {
  await load();
  const ids = new Set(Array.isArray(params && params.ids) ? params.ids : [params && params.id].filter(Boolean));
  reclaim(items.filter((item) => ids.has(item.id)));
  items = items.filter((item) => !ids.has(item.id));
  await broadcastState();
  return { ok: true };
});

halo.command("selection", async (params: CommandParams) => {
  selectedIDs = Array.isArray(params?.ids) ? params.ids.filter((id): id is string => typeof id === "string") : [];
  return { ok: true };
});

halo.command("boardAdd", async (params: CommandParams) => {
  await load();
  const name = String((params && params.name) || "").trim();
  if (!name) return { error: "分组名不能为空" };
  const id = `b-${Date.now().toString(36)}-${nanoid(6)}`;
  const color = typeof (params && params.color) === "string" ? params.color : null;
  boards.push({ id, name, color });
  const itemId = params && params.itemId;
  if (itemId) {
    const item = findItem(itemId);
    if (item) {
      item.boards = Array.isArray(item.boards) ? item.boards : [];
      if (!item.boards.includes(id)) item.boards.push(id);
    }
  }
  await broadcastState();
  return { ok: true, id };
});

halo.command("boardRename", async (params: CommandParams) => {
  await load();
  const board = boards.find((entry) => entry.id === (params && params.id));
  const name = String((params && params.name) || "").trim();
  if (!board || !name) return { ok: false };
  board.name = name;
  if (typeof (params && params.color) === "string") board.color = params.color;
  await broadcastState();
  return { ok: true };
});

halo.command("boardRemove", async (params: CommandParams) => {
  await load();
  const id = params && params.id;
  if (!id) return { ok: false };
  const removing = new Set(items
    .filter((item) => Array.isArray(item.boards) && item.boards.includes(id))
    .map((item) => item.id));
  boards = boards.filter((board) => board.id !== id);
  reclaim(items.filter((item) => removing.has(item.id)));
  items = items.filter((item) => !removing.has(item.id));
  await broadcastState();
  return { ok: true, deleted: removing.size };
});

halo.command("boardAssign", async (params: CommandParams) => {
  await load();
  const item = findItem(params && params.id);
  const boardId = params && params.boardId;
  if (!item || !boardId) return { ok: false };
  item.boards = Array.isArray(item.boards) ? item.boards : [];
  if (params.on !== false) {
    if (!item.boards.includes(boardId)) item.boards.push(boardId);
  } else {
    item.boards = item.boards.filter((entry) => entry !== boardId);
  }
  await broadcastState();
  return { ok: true };
});

halo.command("boardAssignMany", async (params: CommandParams) => {
  await load();
  const ids = new Set(Array.isArray(params && params.ids) ? params.ids : []);
  const boardId = params && params.boardId;
  if (!boardId || !ids.size) return { ok: false };
  const on = params.on !== false;
  for (const item of items) {
    if (!ids.has(item.id)) continue;
    item.boards = Array.isArray(item.boards) ? item.boards : [];
    if (on) {
      if (!item.boards.includes(boardId)) item.boards.push(boardId);
    } else {
      item.boards = item.boards.filter((entry) => entry !== boardId);
    }
  }
  await broadcastState();
  return { ok: true };
});

halo.command("open", async (params: CommandParams) => {
  await halo.launcher.enter({
    plugin: "com.imhuso.halo.clipboard-history",
    as: "window",
    toggle: params && params.toggle === true,
  });
  return { ok: true };
});

halo.onConfigure(async (raw: Partial<ClipboardConfig>) => {
  config = normalizeConfig(raw);
  await load();
  prune();
  restartPolling();
  await syncHotkey();
  await refreshStatus();
  scheduleSave();
});

halo.run();
