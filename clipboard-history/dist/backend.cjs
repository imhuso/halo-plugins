#!/usr/bin/env node
"use strict";
var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
  // If the importer is in node compatibility mode or this is not an ESM
  // file that has been converted to a CommonJS file using a Babel-
  // compatible transform (i.e. "__esModule" has not been set), then set
  // "default" to the CommonJS "module.exports" for node compatibility.
  isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: true }) : target,
  mod
));

// src/backend/index.ts
var import_node_crypto2 = __toESM(require("node:crypto"), 1);
var import_node_os = __toESM(require("node:os"), 1);
var import_node_path = __toESM(require("node:path"), 1);

// node_modules/nanoid/index.js
var import_node_crypto = require("node:crypto");

// node_modules/nanoid/url-alphabet/index.js
var urlAlphabet = "useandom-26T198340PX75pxJACKVERYMINDBUSHWOLF_GQZbfghjklqvwyzrict";

// node_modules/nanoid/index.js
var POOL_SIZE_MULTIPLIER = 128;
var pool;
var poolOffset;
function fillPool(bytes) {
  if (bytes < 0 || bytes > 1024) throw new RangeError("Wrong ID size");
  if (!pool || pool.length < bytes) {
    pool = Buffer.allocUnsafe(bytes * POOL_SIZE_MULTIPLIER);
    import_node_crypto.webcrypto.getRandomValues(pool);
    poolOffset = 0;
  } else if (poolOffset + bytes > pool.length) {
    import_node_crypto.webcrypto.getRandomValues(pool);
    poolOffset = 0;
  }
  poolOffset += bytes;
}
function nanoid(size = 21) {
  fillPool(size |= 0);
  let id = "";
  for (let i = poolOffset - size; i < poolOffset; i++) {
    id += urlAlphabet[pool[i] & 63];
  }
  return id;
}

// src/backend/index.ts
var import_halo = __toESM(require("halo"), 1);

// src/shared/constants.ts
var DEFAULT_CONFIG = {
  maxItems: 300,
  maxTextLength: 2e4,
  pollInterval: 0.8,
  preserveClipboardOnPaste: false,
  hotkeyEnabled: true,
  hotkeyCombo: "command+shift+v"
};
var MAX_ITEMS_LIMIT = 500;
var MAX_TEXT_LENGTH_LIMIT = 2e4;
var UI_TEXT_LIMIT = 1200;
var UI_ITEM_LIMIT = 120;
var MAX_RICH_HTML = 2e5;
var MAX_RICH_RTF_B64 = 7e5;
var UI_RICH_HTML_LIMIT = 4e3;

// src/shared/text.ts
function isColorText(text) {
  return /^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(text) || /^(rgb|rgba|hsl|hsla)\(\s*[\d.,%\s/]+\)$/i.test(text);
}
function looksLikeCode(text) {
  const trimmed = String(text).trim();
  if (!trimmed) return false;
  const syntax = [
    /=>|->|::|:=|===|!==|<=|>=|\+=|-=|\*=|\|\||&&|\?\?/,
    // 运算符组合
    /<\/?[a-zA-Z][\w-]*(\s[^<>]*)?\/?>/,
    // HTML/XML/JSX 标签
    /#include\b|#define\b|#import\b|<\?php|#!\s*\/|using\s+namespace/,
    // 预处理/脚本头
    /\b(function|class|interface|enum|struct|namespace)\s+[\w$]/,
    // 定义带名字
    /\b(def|fn|func|sub|proc)\s+[\w$]+\s*\(/,
    // 函数定义带括号
    /\b(const|let|var|val|final)\s+[\w$]+\s*[:=]/,
    // 声明赋值
    /\bimport\s+[\w*{][^\n]*\bfrom\s+['"]|\bfrom\s+[\w.]+\s+import\s+[\w*(]|\brequire\s*\(['"]/,
    // import/require
    /\bprint(ln|f)?\s*\(|\bconsole\.\w+\s*\(|System\.out\.print|fmt\.Print|\becho\s+["'$]/,
    // 打印
    /\b(SELECT|INSERT|UPDATE|DELETE|CREATE|ALTER|DROP)\b[\s\S]*\b(FROM|INTO|TABLE|SET|VALUES|WHERE)\b/i,
    // SQL
    /[\w$\])]\s*\([^)]*\)\s*[{;]/
    // 调用/定义后接 { 或 ;
  ];
  if (syntax.some((pattern) => pattern.test(trimmed))) return true;
  const lines = trimmed.split(/\r?\n/);
  if (lines.length < 2) return false;
  if (lines.filter((line) => /^[ \t]+.*[=(){}[\];]/.test(line)).length >= 2) return true;
  const structural = [
    /\{[\s\S]*\}/,
    /;\s*$/m,
    /^\s*[}\])];?\s*$/m,
    /^\s*[.#@][\w-]+[^\n]*\{/m
  ];
  return structural.some((pattern) => pattern.test(trimmed));
}
function textKind(text) {
  const trimmed = String(text).trim();
  if (isColorText(trimmed)) return "color";
  if (/^https?:\/\/\S+$/i.test(trimmed)) return "link";
  if (/^[{[][\s\S]*[\]}]$/.test(trimmed)) {
    try {
      JSON.parse(trimmed);
      return "json";
    } catch {
    }
  }
  if (looksLikeCode(trimmed)) return "code";
  if (trimmed.includes("\n")) return "multiline";
  if (/^[\w.+-]+@[\w.-]+\.[a-z]{2,}$/i.test(trimmed)) return "email";
  return "text";
}
function collapse(text, limit = 180) {
  const clean = String(text).split(/\r?\n/).map((line) => line.trim()).filter(Boolean).join(" ");
  const out = clean || String(text).trim();
  return out.length > limit ? `${out.slice(0, limit - 1)}\u2026` : out;
}
function titleFor(text) {
  return collapse(text, 80) || "\u7A7A\u767D\u6587\u672C";
}
function relativeTime(iso) {
  const diff = Date.now() - new Date(iso).getTime();
  if (!Number.isFinite(diff) || diff < 0) return "\u521A\u521A";
  const sec = Math.floor(diff / 1e3);
  if (sec < 60) return "\u521A\u521A";
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min} \u5206\u949F\u524D`;
  const hour = Math.floor(min / 60);
  if (hour < 24) return `${hour} \u5C0F\u65F6\u524D`;
  const day = Math.floor(hour / 24);
  if (day < 7) return `${day} \u5929\u524D`;
  return new Date(iso).toLocaleDateString("zh-CN", { month: "short", day: "numeric" });
}

// src/backend/index.ts
var IMAGE_TYPE_RE = /png|tiff|jpeg|gif|public\.image/i;
var IMAGE_EXT_RE = /\.(png|jpe?g|gif|webp|heic|heif|tiff?|bmp)$/i;
var VIDEO_EXT_RE = /\.(mp4|mov|m4v|avi|mkv|webm|flv|wmv|mpe?g|3gp)$/i;
var PLUGIN_NAME = process.env.HALO_PLUGIN_NAME || "com.imhuso.halo.clipboard-history";
var config = { ...DEFAULT_CONFIG };
var items = [];
var boards = [];
var selectedIDs = [];
var loaded = false;
var lastChangeCount = null;
var lastSignature = "";
var pollTimer = null;
var saveTimer = null;
var knownInternalTextHash = null;
var knownInternalImageHash = null;
var sourceIconCache = /* @__PURE__ */ new Map();
function clamp(value, min, max) {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return min;
  return Math.min(Math.max(numeric, min), max);
}
function normalizeConfig(raw) {
  const cfg = { ...DEFAULT_CONFIG, ...raw || {} };
  cfg.maxItems = Math.round(clamp(cfg.maxItems, 50, MAX_ITEMS_LIMIT));
  cfg.maxTextLength = Math.round(clamp(cfg.maxTextLength, 1e3, MAX_TEXT_LENGTH_LIMIT));
  cfg.pollInterval = clamp(cfg.pollInterval, 0.3, 5);
  cfg.preserveClipboardOnPaste = cfg.preserveClipboardOnPaste === true;
  cfg.hotkeyEnabled = cfg.hotkeyEnabled !== false;
  cfg.hotkeyCombo = cfg.hotkeyCombo || (cfg.hotkeyKey ? `${cfg.hotkeyModifiers || ""}+${cfg.hotkeyKey}` : DEFAULT_CONFIG.hotkeyCombo);
  return cfg;
}
function nowISO() {
  return (/* @__PURE__ */ new Date()).toISOString();
}
function hashText(text) {
  return import_node_crypto2.default.createHash("sha1").update(String(text)).digest("hex");
}
function htmlHasRealColor(html) {
  const re = /(?:^|[^-\w])color\s*:\s*([^;"']+)/gi;
  let match;
  while ((match = re.exec(html)) !== null) {
    const value = match[1].trim().toLowerCase();
    if (value === "black" || /^#0{3}$|^#0{6}$/.test(value) || /^rgba?\(\s*0\s*,\s*0\s*,\s*0/.test(value)) continue;
    if (value === "white" || /^#f{3}$|^#f{6}$/.test(value) || /^rgba?\(\s*255\s*,\s*255\s*,\s*255/.test(value)) continue;
    return true;
  }
  return false;
}
function extractRich(res) {
  const html = typeof res.html === "string" ? res.html : "";
  const rtf = typeof res.rtf === "string" ? res.rtf : "";
  if (!html || html.length > MAX_RICH_HTML || !htmlHasRealColor(html)) return { rtf: null, html: null };
  return { html, rtf: rtf && rtf.length <= MAX_RICH_RTF_B64 ? rtf : null };
}
function makeItem(text, types, source, rich = { rtf: null, html: null }) {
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
    pinned: false
  };
}
function promote(item) {
  const index = items.indexOf(item);
  if (index > 0) {
    items.splice(index, 1);
    items.unshift(item);
  }
  item.updatedAt = nowISO();
}
function reclaim(removed) {
  const files = removed.filter((item) => item.kind === "image").flatMap((item) => [item.thumbFile, item.imageFile]).filter((file) => Boolean(file));
  if (files.length) {
    import_halo.default.clipboard.deleteImage({ files }).catch(() => {
    });
  }
}
function prune() {
  const pinned = items.filter((item) => item.pinned);
  const regular = items.filter((item) => !item.pinned);
  const keepRegular = Math.max(0, config.maxItems - pinned.length);
  reclaim(regular.slice(keepRegular));
  items = [...pinned, ...regular.slice(0, keepRegular)];
}
function serializeItem(item) {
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
    pinned: item.pinned === true
  };
}
function storageFilePath(file) {
  const rel = String(file || "");
  if (!rel) return "";
  const safe = PLUGIN_NAME.replace(/\//g, "_");
  const root = import_node_path.default.join(import_node_os.default.homedir(), ".halo", "storage", safe);
  const full = import_node_path.default.resolve(root, rel);
  const out = import_node_path.default.relative(root, full);
  if (out.startsWith("..") || import_node_path.default.isAbsolute(out)) return "";
  return full;
}
function imagePathFor(item) {
  if (!item || item.kind !== "image") return "";
  return item.filePath || storageFilePath(item.imageFile);
}
function imagePathReference(item) {
  const imagePath = imagePathFor(item);
  return imagePath ? ` @${imagePath}` : "";
}
function publicItem(item) {
  const serialized = serializeItem(item);
  const text = serialized.text || "";
  const html = serialized.html || null;
  return {
    ...serialized,
    text: text.length > UI_TEXT_LIMIT ? `${text.slice(0, UI_TEXT_LIMIT)}
\u2026` : text,
    truncated: text.length > UI_TEXT_LIMIT,
    // RTF 仅后端持有供粘贴，不下发 UI；HTML 截断供渲染；rich 作为「有富文本」标志
    rtf: null,
    html: html && html.length > UI_RICH_HTML_LIMIT ? html.slice(0, UI_RICH_HTML_LIMIT) : html,
    rich: Boolean(html),
    imagePath: imagePathFor(item) || null
  };
}
function fullPublicItem(item) {
  const serialized = serializeItem(item);
  return {
    ...serialized,
    truncated: false,
    rtf: null,
    html: serialized.html || null,
    rich: Boolean(serialized.html),
    imagePath: imagePathFor(item) || null
  };
}
function publicState() {
  return {
    items: items.slice(0, UI_ITEM_LIMIT).map(publicItem),
    boards: boards.map((board) => ({ id: board.id, name: board.name, color: board.color || null })),
    selectedIDs,
    config: {
      maxItems: config.maxItems,
      preserveClipboardOnPaste: config.preserveClipboardOnPaste,
      hotkeyEnabled: config.hotkeyEnabled
    }
  };
}
async function load() {
  if (loaded) return;
  loaded = true;
  const res = await import_halo.default.storage.get({ key: "history" }).catch(() => null);
  const raw = res && res.value;
  if (raw && Array.isArray(raw.items)) {
    items = raw.items.filter((item) => item && (item.kind === "image" ? Boolean(item.thumbFile) : typeof item.text === "string" && item.text.trim())).map((item) => serializeItem(item));
    prune();
  }
  if (raw && Array.isArray(raw.boards)) {
    boards = raw.boards.filter((board) => board && board.id && board.name).map((board) => ({
      id: String(board.id),
      name: String(board.name),
      color: board.color || null
    }));
  }
  await refreshStatus();
}
function scheduleSave() {
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    saveTimer = null;
    import_halo.default.storage.set({ key: "history", value: { items: items.map(serializeItem), boards } }).catch((error) => import_halo.default.warn(`\u4FDD\u5B58\u526A\u8D34\u677F\u5386\u53F2\u5931\u8D25\uFF1A${error.message}`));
  }, 250);
}
async function broadcastState() {
  selectedIDs = selectedIDs.filter((id) => items.some((item) => item.id === id));
  await refreshStatus();
  scheduleSave();
}
function upsertText(text, types, origin, sourceApp, rich = { rtf: null, html: null }) {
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
async function resolveSource(raw) {
  if (!raw || !raw.bundleId) {
    return raw && raw.name ? { name: raw.name, bundleId: "", iconFile: null, iconColor: null } : null;
  }
  const bundleId = String(raw.bundleId);
  let cached = sourceIconCache.get(bundleId);
  if (cached === void 0) {
    const result = await import_halo.default.app.icon({ bundleId }).catch(() => null);
    cached = {
      iconFile: result && result.ok && result.file ? result.file : null,
      iconColor: result && result.ok && result.color ? result.color : null
    };
    sourceIconCache.set(bundleId, cached);
  }
  return { name: raw.name || "", bundleId, iconFile: cached.iconFile, iconColor: cached.iconColor };
}
async function upsertImage(types, source) {
  const result = await import_halo.default.clipboard.readImage({ maxEdge: 320 }).catch(() => null);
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
    title: "\u56FE\u7247",
    preview: `${result.width}\xD7${result.height}`,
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
    pinned: false
  });
  prune();
  broadcastState();
}
async function upsertVideo(types, source) {
  const result = await import_halo.default.clipboard.readFilePoster({ maxEdge: 320 }).catch(() => null);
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
    title: result.name || "\u89C6\u9891",
    preview: result.name || `${result.width}\xD7${result.height}`,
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
    pinned: false
  });
  prune();
  broadcastState();
}
async function pollClipboard() {
  const res = await import_halo.default.clipboard.read().catch(() => null);
  if (!res) return;
  const changeCount = Number(res.changeCount);
  const text = String(res.text || "");
  const types = res.types || [];
  const files = res.files || [];
  const isImage = files.some((file) => IMAGE_EXT_RE.test(file)) || !text.trim() && types.some((type) => IMAGE_TYPE_RE.test(type));
  const isVideo = !isImage && files.some((file) => VIDEO_EXT_RE.test(file));
  const signature = isImage ? `img:${changeCount}` : isVideo ? `vid:${changeCount}` : `${changeCount}:${hashText(text)}`;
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
function restartPolling() {
  if (pollTimer) clearInterval(pollTimer);
  pollTimer = setInterval(pollClipboard, Math.round(config.pollInterval * 1e3));
  pollClipboard();
}
async function syncHotkey() {
  await import_halo.default.hotkey.unregister({ token: "open" }).catch(() => {
  });
  if (!config.hotkeyEnabled) return;
  const { modifiers, key } = import_halo.default.parseHotkey(config.hotkeyCombo, DEFAULT_CONFIG.hotkeyCombo);
  if (!key) return;
  await import_halo.default.hotkey.register({ token: "open", modifiers, key, action: "open", params: { toggle: true } }).catch((error) => import_halo.default.warn(`\u6CE8\u518C\u526A\u8D34\u677F\u70ED\u952E\u5931\u8D25\uFF1A${error.message}`));
}
async function refreshStatus() {
  await import_halo.default.status.set({
    title: "\u526A\u8D34\u677F",
    value: `${items.length}`,
    subtitle: items[0] ? items[0].preview : "\u8FD8\u6CA1\u6709\u8BB0\u5F55",
    state: "active",
    group: "\u6548\u7387",
    menu: [
      { title: "\u6253\u5F00\u526A\u8D34\u677F", action: "open", params: { toggle: false } }
    ]
  }).catch(() => {
  });
}
function scoreItem(item, query) {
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
function filteredItems(query) {
  const q = String(query || "").trim();
  return items.map((item, index) => ({ item, index, score: scoreItem(item, q) })).filter((entry) => !q || entry.score >= 0).sort((a, b) => {
    if (a.item.pinned !== b.item.pinned) return a.item.pinned ? -1 : 1;
    if (a.score !== b.score) return b.score - a.score;
    return a.index - b.index;
  }).map((entry) => entry.item);
}
function metaText(item) {
  if (item.kind === "json") return `JSON \xB7 ${item.charCount} \u5B57\u7B26`;
  if (item.kind === "link") return "\u94FE\u63A5";
  if (item.lineCount > 1) return `${item.lineCount} \u884C \xB7 ${item.charCount} \u5B57\u7B26`;
  return `${item.charCount} \u5B57\u7B26`;
}
function findItem(id) {
  return items.find((entry) => entry.id === id);
}
function textItemsFromIDs(ids) {
  return ids.map((id) => findItem(id)).filter((item) => Boolean(item));
}
import_halo.default.onQuery(async (text) => {
  await load();
  const results = filteredItems(text).filter((item) => item.kind !== "image").slice(0, 9);
  if (!items.length) {
    return [{ title: "\u8FD8\u6CA1\u6709\u526A\u8D34\u677F\u8BB0\u5F55", subtitle: "\u590D\u5236\u4E00\u6BB5\u6587\u5B57\u540E\u4F1A\u81EA\u52A8\u51FA\u73B0\u5728\u8FD9\u91CC", kind: "hint" }];
  }
  if (!results.length) {
    return [{ title: "\u6CA1\u6709\u5339\u914D\u7684\u526A\u8D34\u677F\u8BB0\u5F55", subtitle: "\u6362\u4E2A\u5173\u952E\u8BCD\u8BD5\u8BD5", kind: "hint" }];
  }
  return results.map((item) => ({
    title: item.title,
    subtitle: `${item.pinned ? "\u5DF2\u6536\u85CF \xB7 " : ""}${metaText(item)} \xB7 ${relativeTime(item.updatedAt)}`,
    action: { type: "paste", value: item.text },
    kind: "paste"
  }));
});
import_halo.default.command("state", async () => {
  await load();
  await pollClipboard();
  return publicState();
});
import_halo.default.command("item", async (params) => {
  await load();
  const item = findItem(params && params.id);
  if (!item) return { ok: false, error: "\u8BB0\u5F55\u4E0D\u5B58\u5728" };
  return { ok: true, item: fullPublicItem(item) };
});
import_halo.default.command("search", async (params) => {
  await load();
  return { items: filteredItems(params && params.query).slice(0, UI_ITEM_LIMIT).map(publicItem) };
});
async function pasteTextItem(item, rich) {
  item.useCount = (item.useCount || 0) + 1;
  item.lastUsedAt = nowISO();
  knownInternalTextHash = item.hash;
  promote(item);
  const result = await import_halo.default.clipboard.paste({
    text: item.text,
    rtf: rich && item.rtf ? item.rtf : void 0,
    html: rich && item.html ? item.html : void 0,
    preserveExisting: config.preserveClipboardOnPaste,
    feature: rich ? "\u526A\u8D34\u677F\u5386\u53F2" : "\u526A\u8D34\u677F\u7EAF\u6587\u672C\u7C98\u8D34"
  }).catch((error) => ({ ok: false, error: error.message }));
  scheduleSave();
  return result;
}
import_halo.default.command("paste", async (params) => {
  await load();
  const item = findItem(params && params.id);
  if (!item) return { ok: false, error: "\u8BB0\u5F55\u4E0D\u5B58\u5728" };
  return pasteTextItem(item, true);
});
import_halo.default.command("pastePlain", async (params) => {
  await load();
  const item = findItem(params && params.id);
  if (!item) return { ok: false, error: "\u8BB0\u5F55\u4E0D\u5B58\u5728" };
  return pasteTextItem(item, false);
});
import_halo.default.command("pasteMany", async (params) => {
  await load();
  const ids = Array.isArray(params?.ids) ? params.ids.filter((id) => typeof id === "string") : [];
  const list = textItemsFromIDs(ids);
  if (!list.length) return { ok: false, error: "\u65E0\u9009\u4E2D\u9879" };
  const text = list.filter((item) => item.kind !== "image").map((item) => item.text).join("\n");
  if (!text.trim()) return { ok: false, error: "\u9009\u4E2D\u9879\u6CA1\u6709\u53EF\u7C98\u8D34\u6587\u672C" };
  for (const item of list) {
    item.useCount = (item.useCount || 0) + 1;
    item.lastUsedAt = nowISO();
  }
  knownInternalTextHash = hashText(text);
  const result = await import_halo.default.clipboard.paste({
    text,
    preserveExisting: config.preserveClipboardOnPaste,
    feature: "\u526A\u8D34\u677F\u6279\u91CF\u7C98\u8D34"
  }).catch((error) => ({ ok: false, error: error.message }));
  scheduleSave();
  return result;
});
import_halo.default.command("copy", async (params) => {
  await load();
  const item = findItem(params && params.id);
  if (!item) return { ok: false, error: "\u8BB0\u5F55\u4E0D\u5B58\u5728" };
  knownInternalTextHash = item.hash;
  await import_halo.default.clipboard.write({
    text: item.text,
    rtf: item.rtf || void 0,
    html: item.html || void 0
  });
  item.useCount = (item.useCount || 0) + 1;
  item.lastUsedAt = nowISO();
  promote(item);
  scheduleSave();
  return { ok: true };
});
import_halo.default.command("copyImage", async (params) => {
  await load();
  const item = findItem(params && params.id);
  if (!item || item.kind !== "image" || !item.imageFile) return { ok: false, error: "\u56FE\u7247\u4E0D\u5B58\u5728" };
  knownInternalImageHash = item.hash;
  const fallbackText = imagePathReference(item) || void 0;
  const result = item.filePath ? await import_halo.default.clipboard.writeFile({ path: item.filePath, fallbackText }).catch((error) => ({ ok: false, error: error.message })) : await import_halo.default.clipboard.writeImage({ file: item.imageFile, fallbackText }).catch((error) => ({ ok: false, error: error.message }));
  if (result && result.ok) {
    item.useCount = (item.useCount || 0) + 1;
    item.lastUsedAt = nowISO();
    promote(item);
    scheduleSave();
  }
  return result || { ok: false };
});
import_halo.default.command("copyImagePath", async (params) => {
  await load();
  const item = findItem(params && params.id);
  const imagePath = imagePathFor(item);
  if (!imagePath || !item) return { ok: false, error: "\u56FE\u7247\u8DEF\u5F84\u4E0D\u5B58\u5728" };
  knownInternalTextHash = hashText(imagePath);
  await import_halo.default.clipboard.write({ text: imagePath });
  item.useCount = (item.useCount || 0) + 1;
  item.lastUsedAt = nowISO();
  promote(item);
  scheduleSave();
  return { ok: true, path: imagePath };
});
import_halo.default.command("pasteImage", async (params) => {
  await load();
  const item = findItem(params && params.id);
  if (!item || item.kind !== "image" || !item.imageFile) return { ok: false, error: "\u56FE\u7247\u4E0D\u5B58\u5728" };
  knownInternalImageHash = item.hash;
  promote(item);
  item.useCount = (item.useCount || 0) + 1;
  item.lastUsedAt = nowISO();
  const fallbackText = imagePathReference(item) || void 0;
  const result = item.filePath ? await import_halo.default.clipboard.writeFile({ path: item.filePath, paste: true, fallbackText }).catch((error) => ({ ok: false, error: error.message })) : await import_halo.default.clipboard.writeImage({ file: item.imageFile, paste: true, fallbackText }).catch((error) => ({ ok: false, error: error.message }));
  scheduleSave();
  return result || { ok: false };
});
async function pasteImagePath(params) {
  await load();
  const item = findItem(params && params.id);
  const reference = imagePathReference(item);
  if (!reference || !item) return { ok: false, error: "\u56FE\u7247\u8DEF\u5F84\u4E0D\u5B58\u5728" };
  knownInternalTextHash = hashText(reference);
  promote(item);
  item.useCount = (item.useCount || 0) + 1;
  item.lastUsedAt = nowISO();
  const result = await import_halo.default.clipboard.paste({
    text: reference,
    preserveExisting: config.preserveClipboardOnPaste,
    feature: "\u526A\u8D34\u677F\u7C98\u8D34\u56FE\u7247\u5F15\u7528"
  }).catch((error) => ({ ok: false, error: error.message }));
  scheduleSave();
  return result;
}
import_halo.default.command("pasteImageTerminal", pasteImagePath);
import_halo.default.command("pasteImagePath", pasteImagePath);
import_halo.default.command("update", async (params) => {
  await load();
  const item = findItem(params && params.id);
  if (!item) return { ok: false, error: "\u8BB0\u5F55\u4E0D\u5B58\u5728" };
  if (item.kind === "image") return { ok: false, error: "\u56FE\u7247\u4E0D\u53EF\u7F16\u8F91" };
  const text = String((params && params.text) != null ? params.text : "");
  if (!text.trim()) return { ok: false, error: "\u5185\u5BB9\u4E0D\u80FD\u4E3A\u7A7A" };
  item.text = text;
  item.title = titleFor(text);
  item.preview = collapse(text, 240);
  item.kind = textKind(text);
  item.hash = hashText(text);
  item.charCount = text.length;
  item.lineCount = Math.max(1, text.split(/\r?\n/).length);
  item.rtf = null;
  item.html = null;
  item.updatedAt = nowISO();
  knownInternalTextHash = item.hash;
  await broadcastState();
  return { ok: true };
});
import_halo.default.command("togglePin", async (params) => {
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
import_halo.default.command("delete", async (params) => {
  await load();
  const ids = new Set(Array.isArray(params && params.ids) ? params.ids : [params && params.id].filter(Boolean));
  reclaim(items.filter((item) => ids.has(item.id)));
  items = items.filter((item) => !ids.has(item.id));
  await broadcastState();
  return { ok: true };
});
import_halo.default.command("selection", async (params) => {
  selectedIDs = Array.isArray(params?.ids) ? params.ids.filter((id) => typeof id === "string") : [];
  return { ok: true };
});
import_halo.default.command("boardAdd", async (params) => {
  await load();
  const name = String(params && params.name || "").trim();
  if (!name) return { error: "\u5206\u7EC4\u540D\u4E0D\u80FD\u4E3A\u7A7A" };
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
import_halo.default.command("boardRename", async (params) => {
  await load();
  const board = boards.find((entry) => entry.id === (params && params.id));
  const name = String(params && params.name || "").trim();
  if (!board || !name) return { ok: false };
  board.name = name;
  if (typeof (params && params.color) === "string") board.color = params.color;
  await broadcastState();
  return { ok: true };
});
import_halo.default.command("boardRemove", async (params) => {
  await load();
  const id = params && params.id;
  if (!id) return { ok: false };
  const removing = new Set(items.filter((item) => Array.isArray(item.boards) && item.boards.includes(id)).map((item) => item.id));
  boards = boards.filter((board) => board.id !== id);
  reclaim(items.filter((item) => removing.has(item.id)));
  items = items.filter((item) => !removing.has(item.id));
  await broadcastState();
  return { ok: true, deleted: removing.size };
});
import_halo.default.command("boardAssign", async (params) => {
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
import_halo.default.command("boardAssignMany", async (params) => {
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
import_halo.default.command("open", async (params) => {
  await import_halo.default.launcher.enter({
    plugin: "com.imhuso.halo.clipboard-history",
    as: "window",
    toggle: params && params.toggle === true
  });
  return { ok: true };
});
import_halo.default.onConfigure(async (raw) => {
  config = normalizeConfig(raw);
  await load();
  prune();
  restartPolling();
  await syncHotkey();
  await refreshStatus();
  scheduleSave();
});
import_halo.default.run();
