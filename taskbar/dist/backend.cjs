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
var import_halo = __toESM(require("halo"), 1);

// src/shared/model.ts
var SHARED_ORDER = "*";
var strList = (v) => Array.isArray(v) ? v.filter((x) => typeof x === "string" && !!x) : [];
var segOf = (v) => {
  if (Array.isArray(v)) return { single: strList(v), multi: strList(v) };
  const o = v && typeof v === "object" ? v : {};
  return { single: strList(o.single), multi: strList(o.multi) };
};
function normalizeState(raw) {
  const s = raw && typeof raw === "object" ? raw : {};
  const orders = {};
  if (s.orders && typeof s.orders === "object") {
    for (const k of Object.keys(s.orders)) orders[k] = segOf(s.orders[k]);
  }
  if (!orders[SHARED_ORDER] && Array.isArray(s.order)) orders[SHARED_ORDER] = segOf(s.order);
  return { orders, pins: strList(s.pins), drawer: strList(s.drawer), launcher: strList(s.launcher) };
}
var appToken = (bundleId) => "app:" + bundleId;
var windowKey = (w) => "w:" + (w.tabs && w.tabGroup != null ? w.tabGroup : w.id);
function collapseTabs(windows) {
  const groups = /* @__PURE__ */ new Map();
  for (const w of windows) if (w.tabGroup != null) groups.set(w.tabGroup, (groups.get(w.tabGroup) || []).concat(w));
  if (![...groups.values()].some((g) => g.length > 1)) return windows;
  const out = [];
  for (const w of windows) {
    const group = w.tabGroup == null ? void 0 : groups.get(w.tabGroup);
    if (!group || group.length < 2) {
      out.push(w);
      continue;
    }
    if (group[0] !== w) continue;
    const lead = group.find((t) => t.tabSelected) || group.find((t) => t.onScreen) || group[0];
    out.push({ ...lead, focused: group.some((t) => t.focused), tabs: group });
  }
  return out;
}
var appKey = (bundleId) => "a:" + bundleId;
function isPerDisplay(mode, displayCount) {
  return mode === "perDisplay" || mode === "auto" && displayCount > 1;
}
function orderKeyFor(perDisplay, uuid) {
  return perDisplay && uuid ? String(uuid) : SHARED_ORDER;
}
function buildCards(windows, state, opts) {
  const o = opts || {};
  const st = normalizeState(state);
  const resident = new Set(o.messagingApps || []);
  st.pins = [.../* @__PURE__ */ new Set([...st.pins, ...resident])];
  st.drawer = st.drawer.filter((bundleId) => !resident.has(bundleId));
  const all = collapseTabs((windows || []).filter((w) => w && w.id != null));
  const visible = o.displayId == null ? all : all.filter((w) => w.displayId === o.displayId);
  const drawerSet = new Set(st.drawer);
  const pinSet = new Set(st.pins);
  const runningMap = /* @__PURE__ */ new Map();
  for (const r of o.running || []) if (r && r.bundleId) runningMap.set(r.bundleId, r);
  const launchingSet = o.launching instanceof Set ? o.launching : new Set(o.launching || []);
  const countByApp = /* @__PURE__ */ new Map();
  for (const w of all) countByApp.set(w.bundleId, (countByApp.get(w.bundleId) || 0) + 1);
  const visibleApps = new Set(visible.map((w) => w.bundleId));
  const launcher = st.launcher.filter((b) => !drawerSet.has(b)).map((bundleId) => {
    const ws = all.filter((w) => w.bundleId === bundleId);
    const r = runningMap.get(bundleId);
    return { bundleId, appName: ws[0] ? ws[0].appName : r && r.name || bundleId, windows: ws, running: ws.length > 0 || !!r };
  });
  const drawer = st.drawer.map((bundleId) => {
    const ws = all.filter((w) => w.bundleId === bundleId);
    return { bundleId, appName: ws[0] ? ws[0].appName : bundleId, windows: ws };
  });
  const cards = [];
  for (const w of visible) {
    if (drawerSet.has(w.bundleId)) continue;
    const compact = (countByApp.get(w.bundleId) || 0) <= 1;
    cards.push({
      key: windowKey(w),
      kind: "window",
      bundleId: w.bundleId,
      appName: w.appName,
      window: w,
      compact,
      pinned: pinSet.has(w.bundleId),
      zone: compact ? "single" : "multi",
      running: true,
      launching: false
    });
  }
  for (const bundleId of st.pins) {
    if (drawerSet.has(bundleId) || visibleApps.has(bundleId)) continue;
    const r = runningMap.get(bundleId);
    const running = !!r || countByApp.has(bundleId);
    const launching = !countByApp.has(bundleId) && (launchingSet.has(bundleId) || !!(r && r.launching));
    cards.push({
      key: appKey(bundleId),
      kind: "app",
      bundleId,
      appName: r && r.name || "",
      compact: true,
      pinned: true,
      zone: "single",
      running,
      launching
    });
  }
  const saved = st.orders[o.orderKey || SHARED_ORDER] || { single: [], multi: [] };
  const rankOf = (tokens) => {
    const m = /* @__PURE__ */ new Map();
    tokens.forEach((t, i) => {
      if (!m.has(t)) m.set(t, i);
    });
    return m;
  };
  const sRank = rankOf(saved.single);
  const mRank = rankOf(saved.multi);
  const INF = Number.MAX_SAFE_INTEGER;
  const rank = (m, k) => m.has(k) ? m.get(k) : INF;
  const firstRank = (m, c) => Math.min(rank(m, appToken(c.bundleId)), rank(m, c.key));
  const stable = (list, keyFn) => list.map((c, i) => [c, keyFn(c), i]).sort((a, b) => a[1] - b[1] || a[2] - b[2]).map((x) => x[0]);
  const pinRank = new Map(st.pins.map((b, i) => [b, i]));
  const singles = cards.filter((c) => c.zone === "single");
  const left = stable(singles.filter((c) => c.pinned), (c) => pinRank.get(c.bundleId) ?? INF).concat(stable(singles.filter((c) => !c.pinned), (c) => firstRank(sRank, c)));
  const groups = /* @__PURE__ */ new Map();
  for (const c of cards) if (c.zone === "multi") {
    if (!groups.has(c.bundleId)) groups.set(c.bundleId, []);
    groups.get(c.bundleId).push(c);
  }
  const groupRank = (b, g) => Math.min(rank(mRank, appToken(b)), ...g.map((c) => rank(mRank, c.key)));
  const ordered = stable(Array.from(groups.entries()).map(([b, g]) => ({ b, g, r: groupRank(b, g) })), (x) => x.r);
  const right = [];
  for (const { g } of ordered) {
    right.push(...g.map((c) => [c, rank(mRank, c.key), +(c.window?.id ?? 0) || 0]).sort((a, b) => a[1] - b[1] || a[2] - b[2]).map((x) => x[0]));
  }
  return { cards: left.concat(right), drawer, launcher };
}
var NATIVE_HEIGHT = 54;
var EDGE_GAP = 6;
var CAPSULE_GAP = 8;
var OUTER_MARGIN = 12;
var clampHeight = (h) => Math.min(120, Math.max(32, Math.round(Number.isFinite(+h) && +h > 0 ? +h : NATIVE_HEIGHT)));
function metrics(h) {
  const H = clampHeight(h);
  const s = H / NATIVE_HEIGHT;
  return {
    h: H,
    s,
    pad: 8 * s,
    gap: 2 * s,
    dividerW: 9 * s,
    dividerH: 20 * s,
    chipW: 40 * s,
    icon: 40 * s,
    inset: 4 * s,
    pillH: 34 * s,
    pillPad: 10 * s,
    pillIcon: 22 * s,
    pillIconGap: 6 * s,
    pillRadius: 10 * s,
    font: Math.max(10, 12 * s),
    labelMax: 140 * s,
    labelMin: 56 * s,
    radius: 16 * s,
    dot: 4 * s,
    dotPad: 4 * s,
    frontW: 12 * s,
    frontH: 3 * s,
    capsuleW: H,
    capsuleGap: CAPSULE_GAP,
    outer: OUTER_MARGIN,
    bottomGap: EDGE_GAP,
    panelHeight: H + EDGE_GAP
  };
}
var panelHeight = (h) => metrics(h).panelHeight;
var FOLDER_VIEWS = ["auto", "fan", "grid", "list"];
var DEFAULT_FOLDER = "~/Downloads";
function normalizeFiles(raw) {
  if (raw == null || typeof raw !== "object") return { folders: [{ path: DEFAULT_FOLDER, view: "auto" }], shelf: [] };
  const r = raw;
  const seen = /* @__PURE__ */ new Set();
  const folders = [];
  for (const f of Array.isArray(r.folders) ? r.folders : []) {
    const p = f && typeof f.path === "string" ? f.path : "";
    if (!p || seen.has(p)) continue;
    seen.add(p);
    folders.push({ path: p, view: FOLDER_VIEWS.includes(f.view) ? f.view : "auto" });
  }
  const shelf = [];
  for (const p of Array.isArray(r.shelf) ? r.shelf : []) if (typeof p === "string" && p && !shelf.includes(p)) shelf.push(p);
  return { folders, shelf };
}
function shelfAdd(shelf, paths) {
  const uniq = [];
  for (const p of paths || []) if (typeof p === "string" && p && !uniq.includes(p)) uniq.push(p);
  return uniq.concat((shelf || []).filter((p) => !uniq.includes(p)));
}
function normalizeFolders(raw) {
  if (raw == null) return [{ path: DEFAULT_FOLDER, view: "auto" }];
  return normalizeFiles({ folders: Array.isArray(raw) ? raw : [] }).folders;
}
function foldersAdd(list, p) {
  const cur = normalizeFolders(list || []);
  if (typeof p !== "string" || !p || cur.some((f) => f.path === p)) return cur;
  return cur.concat({ path: p, view: "auto" });
}
function foldersRemove(list, p) {
  return normalizeFolders(list || []).filter((f) => f.path !== p);
}

// src/shared/config.ts
var PLUGIN = "com.imhuso.halo.taskbar";
var MODES = ["auto", "pointer", "perDisplay", "pinned"];
var POSITIONS = ["bottom", "left", "right"];
var WINDOW_AVOIDS = ["overlay", "maximized", "all"];
var DEFAULT_CONFIG = {
  mode: "auto",
  position: "bottom",
  autoHide: false,
  autoHideDelay: 0.6,
  height: 54,
  windowAvoid: "maximized",
  windowScope: "display",
  hideOnFullscreen: true,
  revealOnEdge: true,
  showTitles: true,
  hoverTips: true,
  showBadges: true,
  messagingApps: ["com.tencent.xinWeChat", "com.tencent.WeWorkMac", "com.tencent.qq", "ru.keepcoder.Telegram"],
  nthHotkeys: true,
  showShelf: true,
  shelfAutoRemove: true,
  showTrash: true,
  folderOpenApp: "",
  pinnedFolders: [{ path: "~/Downloads", view: "auto" }],
  pinnedDisplayUUID: ""
};
var clamp = (v, lo, hi, d) => Number.isFinite(+v) && v !== null && v !== "" ? Math.min(hi, Math.max(lo, +v)) : d;
var pick = (v, list, d) => list.includes(v) ? v : d;
function migrateWindowAvoid(raw) {
  if (WINDOW_AVOIDS.includes(raw.windowAvoid)) return raw.windowAvoid;
  return raw.avoidMaximized === false ? "overlay" : "maximized";
}
function normalizeConfig(raw) {
  const r = raw && typeof raw === "object" ? raw : {};
  const bool = (k) => typeof r[k] === "boolean" ? r[k] : DEFAULT_CONFIG[k];
  return {
    mode: pick(r.mode, MODES, "auto"),
    position: pick(r.position, POSITIONS, "bottom"),
    autoHide: bool("autoHide"),
    autoHideDelay: clamp(r.autoHideDelay, 0, 5, DEFAULT_CONFIG.autoHideDelay),
    height: Math.round(clamp(r.height, 32, 120, DEFAULT_CONFIG.height)),
    windowAvoid: migrateWindowAvoid(r),
    windowScope: r.windowScope === "all" ? "all" : "display",
    hideOnFullscreen: bool("hideOnFullscreen"),
    revealOnEdge: bool("revealOnEdge"),
    showTitles: bool("showTitles"),
    hoverTips: bool("hoverTips"),
    showBadges: bool("showBadges"),
    messagingApps: Array.isArray(r.messagingApps) ? [...new Set(r.messagingApps.map((item) => typeof item === "string" ? item.trim() : item && typeof item === "object" && "bundleId" in item && typeof item.bundleId === "string" ? item.bundleId.trim() : "").filter(Boolean))] : [...DEFAULT_CONFIG.messagingApps],
    nthHotkeys: bool("nthHotkeys"),
    showShelf: bool("showShelf"),
    shelfAutoRemove: bool("shelfAutoRemove"),
    showTrash: bool("showTrash"),
    folderOpenApp: typeof r.folderOpenApp === "string" ? r.folderOpenApp.trim() : "",
    pinnedFolders: normalizeFolders(Array.isArray(r.pinnedFolders) ? r.pinnedFolders : null),
    pinnedDisplayUUID: typeof r.pinnedDisplayUUID === "string" ? r.pinnedDisplayUUID : ""
  };
}
function barParams(config, autoHide) {
  const params = {
    view: "bar",
    edge: config.position,
    height: panelHeight(config.height),
    mode: config.mode,
    autoHide,
    autoHideDelay: config.autoHideDelay,
    revealOnEdge: config.revealOnEdge,
    windowAvoid: config.windowAvoid,
    hideOnFullscreenTransition: config.hideOnFullscreen
  };
  if (config.mode === "pinned" && config.pinnedDisplayUUID) params.pinnedDisplayUUID = config.pinnedDisplayUUID;
  return params;
}

// src/backend/selection.ts
var import_node_os = require("node:os");
function selectionPath(text) {
  const path = text.trim().replace(/\/+$/, "");
  return /^(\/|~\/)/.test(path) && !/[\r\n\0]/.test(path) ? path : null;
}
function registerSelection(halo2) {
  const stored = async (key) => (await halo2.storage.get({ key })).value;
  const settings = async () => normalizeConfig(await halo2.call("halo.config.get"));
  async function resolve(text) {
    const path = selectionPath(text);
    if (!path) return null;
    const { items } = await halo2.fs.stat({ paths: [path] });
    const item = items[0];
    if (!item?.exists) return null;
    if (/\.app$/i.test(path)) {
      const app = await halo2.app.resolve({ path });
      return { path: item.path, isDir: true, bundleId: app.bundleId };
    }
    return { path: item.path, isDir: !!item.isDir };
  }
  halo2.onSelection(async (_text, params) => {
    if (params.kind !== "filePath") return [];
    try {
      const file = params.file;
      if (!file?.exists || !selectionPath(file.path)) return [];
      const target = { path: file.path, isDir: file.isDir };
      if (/\.app$/i.test(file.path)) target.bundleId = (await halo2.app.resolve({ path: file.path })).bundleId;
      const [rawState, rawFiles, config] = await Promise.all([stored("state"), stored("files"), settings()]);
      const state = normalizeState(rawState);
      const files = rawFiles;
      const result = [];
      const add = (operation, title, remove = false) => result.push({ title, kind: "action", subtitle: target.path, action: { type: "capability", value: "actions.selection-update", params: { operation, path: target.path, remove } } });
      const inShelf = files?.shelf?.includes(target.path) ?? false;
      if (config.showShelf || inShelf) add("shelf", inShelf ? "\u4ECE\u4EFB\u52A1\u680F\u4E2D\u8F6C\u7AD9\u79FB\u9664" : "\u653E\u8FDB\u4EFB\u52A1\u680F\u4E2D\u8F6C\u7AD9", inShelf);
      if (target.bundleId) {
        if (!config.messagingApps.includes(target.bundleId)) add("pin", state.pins.includes(target.bundleId) ? "\u4ECE\u4EFB\u52A1\u680F\u53D6\u6D88\u56FA\u5B9A" : "\u56FA\u5B9A\u5230\u4EFB\u52A1\u680F", state.pins.includes(target.bundleId));
        add("launcher", state.launcher.includes(target.bundleId) ? "\u4ECE\u4EFB\u52A1\u680F\u62BD\u5C49\u53D6\u6D88\u56FA\u5B9A" : "\u56FA\u5B9A\u5230\u4EFB\u52A1\u680F\u62BD\u5C49", state.launcher.includes(target.bundleId));
      } else if (target.isDir) {
        const exists = config.pinnedFolders.some((f) => f.path.replace(/^~(?=\/)/, (0, import_node_os.homedir)()) === target.path);
        add("folder", exists ? "\u4ECE\u4EFB\u52A1\u680F\u79FB\u9664\u6587\u4EF6\u5939\u5806\u6808" : "\u52A0\u4E3A\u4EFB\u52A1\u680F\u6587\u4EF6\u5939\u5806\u6808", exists);
      }
      return result;
    } catch (error) {
      halo2.warn("\u4EFB\u52A1\u680F\u9009\u533A\u8BFB\u53D6\u5931\u8D25\uFF1A" + String(error));
      return [];
    }
  });
  let pending = Promise.resolve();
  halo2.command("selection-update", (params) => {
    const work = pending.then(async () => {
      const target = await resolve(params.path);
      if (!target) throw new Error("\u9009\u4E2D\u7684\u6587\u4EF6\u5DF2\u4E0D\u5B58\u5728");
      const config = await settings();
      if (params.operation === "shelf") {
        const raw = await stored("files");
        const shelf = Array.isArray(raw?.shelf) ? raw.shelf.filter((p) => typeof p === "string") : [];
        await halo2.storage.set({ key: "files", value: { ...raw, shelf: params.remove ? shelf.filter((p) => p !== target.path) : shelfAdd(shelf, [target.path]) } });
      } else if (params.operation === "folder" && target.isDir && !target.bundleId) {
        const existing = config.pinnedFolders.find((f) => f.path.replace(/^~(?=\/)/, (0, import_node_os.homedir)()) === target.path);
        const folders = params.remove ? foldersRemove(config.pinnedFolders, existing?.path ?? target.path) : existing ? config.pinnedFolders : foldersAdd(config.pinnedFolders, target.path);
        await halo2.call("halo.config.update", { values: { pinnedFolders: folders } });
      } else if ((params.operation === "pin" || params.operation === "launcher") && target.bundleId) {
        const state = normalizeState(await stored("state"));
        const field = params.operation === "pin" ? "pins" : "launcher";
        if (field === "pins" && config.messagingApps.includes(target.bundleId)) throw new Error("\u5E38\u9A7B\u6D88\u606F\u5E94\u7528\u8BF7\u5728\u4EFB\u52A1\u680F\u8BBE\u7F6E\u4E2D\u4FEE\u6539");
        state[field] = params.remove ? state[field].filter((b) => b !== target.bundleId) : [.../* @__PURE__ */ new Set([...state[field], target.bundleId])];
        if (!params.remove) state.drawer = state.drawer.filter((b) => b !== target.bundleId);
        await halo2.storage.set({ key: "state", value: state });
      } else throw new Error("\u6B64\u9009\u533A\u4E0D\u652F\u6301\u8BE5\u52A8\u4F5C");
      return { toast: { style: "success", message: "\u4EFB\u52A1\u680F\u5DF2\u66F4\u65B0" } };
    });
    pending = work.catch(() => {
    });
    return work.catch((error) => ({ toast: { style: "error", message: String(error) } }));
  });
}

// src/backend/taskbar.ts
var usageKey = (w) => w.bundleId + "" + (w.title || "");
var message = (e) => e instanceof Error ? e.message : String(e);
function startTaskbarBackend(halo2) {
  let config = normalizeConfig(null);
  let autoHideOverride = null;
  let windows = [];
  let displays = [];
  let shown = false;
  registerSelection(halo2);
  const effectiveAutoHide = () => autoHideOverride == null ? config.autoHide : autoHideOverride;
  const publishAutoHide = () => halo2.storage.set({ key: "autoHideEffective", value: effectiveAutoHide() }).catch(() => {
  });
  async function applyBar() {
    try {
      const params = barParams(config, effectiveAutoHide());
      if (shown) await halo2.edgebar.update(params);
      else {
        await halo2.edgebar.show(params);
        shown = true;
      }
    } catch (e) {
      halo2.warn("\u8D34\u8FB9\u680F\u5931\u8D25\uFF1A" + message(e));
    }
  }
  async function getStorage(key, fallback) {
    try {
      const v = (await halo2.storage.get({ key })).value;
      return v == null ? fallback : v;
    } catch {
      return fallback;
    }
  }
  async function applyHotkeys() {
    await halo2.hotkey.unregister().catch(() => {
    });
    const reg = (token, modifiers, key, action, params) => halo2.hotkey.register({ token, modifiers, key, action, params }).catch((e) => halo2.warn("\u6CE8\u518C " + token + " \u5931\u8D25\uFF1A" + message(e)));
    if (config.nthHotkeys) {
      for (let n = 1; n <= 9; n++) await reg("nth-" + n, ["option"], String(n), "focus-nth", { n });
    }
    await reg("toggle-autohide", ["option", "shift", "command"], "D", "toggle-autohide", {});
  }
  async function refreshWindows() {
    try {
      const res = await halo2.windows.list({});
      if (res && Array.isArray(res.windows)) windows = res.windows;
      if (res && Array.isArray(res.displays)) displays = res.displays;
    } catch (e) {
      halo2.warn("\u8BFB\u53D6\u7A97\u53E3\u5931\u8D25\uFF1A" + message(e));
    }
  }
  halo2.on("windows.changed", (p) => {
    if (!p) return;
    const all = p.windows;
    if (Array.isArray(all)) windows = all;
    const ds = p.displays;
    if (Array.isArray(ds)) displays = ds;
  });
  async function bumpUsage(id) {
    const usage = await getStorage("usage", {});
    const w = windows.find((x) => x.id === id);
    if (!w) return;
    const k = usageKey(w);
    usage[k] = (usage[k] || 0) + 1;
    await halo2.storage.set({ key: "usage", value: usage }).catch(() => {
    });
  }
  async function activate(card) {
    if (card.kind === "app") return halo2.app.launch({ bundleId: card.bundleId });
    const w = card.window;
    if (w.focused && !w.minimized && !w.hidden) return halo2.windows.minimize({ id: w.id });
    await bumpUsage(w.id);
    return halo2.windows.focus({ id: w.id });
  }
  halo2.command("focus-nth", async (params) => {
    const n = Math.floor(+(params || {}).n) || 0;
    if (n < 1) return {};
    await refreshWindows();
    const state = normalizeState(await getStorage("state", null));
    let displayId = null;
    let uuid = null;
    if (isPerDisplay(config.mode, displays.length)) {
      const f = windows.find((w) => w.focused);
      const d = f ? displays.find((x) => x.id === f.displayId) : displays.find((x) => x.isMain);
      if (d) {
        displayId = d.id;
        uuid = d.uuid || null;
      } else if (f && f.displayId != null) displayId = f.displayId;
    }
    const card = buildCards(windows, state, { displayId: config.windowScope === "all" ? null : displayId, orderKey: orderKeyFor(displayId != null, uuid), messagingApps: config.messagingApps }).cards[n - 1];
    if (card) await activate(card).catch((e) => halo2.warn("\u5207\u5361\u5931\u8D25\uFF1A" + message(e)));
    return {};
  });
  halo2.command("toggle-autohide", async () => {
    autoHideOverride = !effectiveAutoHide();
    await halo2.storage.set({ key: "autoHideOverride", value: autoHideOverride }).catch(() => {
    });
    await applyBar();
    await publishAutoHide();
    return { toast: { style: "info", message: autoHideOverride ? "\u4EFB\u52A1\u680F\uFF1A\u81EA\u52A8\u9690\u85CF" : "\u4EFB\u52A1\u680F\uFF1A\u5E38\u663E" } };
  });
  halo2.command("focus-window", async (params) => {
    const id = +(params || {}).id;
    await bumpUsage(id);
    const res = await halo2.windows.focus({ id }).catch((e) => ({ ok: false, error: message(e) }));
    if (res && res.ok) return {};
    return { toast: { style: "error", message: res && res.error || "\u5207\u6362\u5931\u8D25" } };
  });
  halo2.command("use-window", async (params) => {
    await bumpUsage(+(params || {}).id);
    return {};
  });
  halo2.onQuery(async (raw, { keyword }) => {
    const text = (raw || "").trim().toLowerCase();
    if (!keyword && !text) return [];
    await refreshWindows();
    const usage = await getStorage("usage", {});
    const score = (w) => usage[usageKey(w)] || 0;
    const list = windows.filter((w) => !text || (w.title || "").toLowerCase().includes(text) || (w.appName || "").toLowerCase().includes(text)).sort((a, b) => score(b) - score(a)).slice(0, 30).map((w) => ({
      title: w.title || w.appName,
      subtitle: w.appName + (w.minimized ? " \xB7 \u5DF2\u6700\u5C0F\u5316" : w.hidden ? " \xB7 \u5DF2\u9690\u85CF" : "") + " \xB7 \u56DE\u8F66\u5207\u6362",
      icon: "app:" + w.bundleId,
      action: { type: "capability", value: "actions.focus-window", params: { id: w.id } },
      kind: "action"
    }));
    list.push({
      title: "\u4EFB\u52A1\u680F\u8BBE\u7F6E",
      subtitle: "\u4F4D\u7F6E \xB7 \u663E\u793A\u6A21\u5F0F \xB7 \u81EA\u52A8\u9690\u85CF \xB7 \u907F\u8BA9\u7A97\u53E3 \xB7 \u5927\u5C0F \xB7 \u70ED\u952E",
      action: { type: "plugin-settings", value: PLUGIN },
      kind: "command"
    });
    return list;
  });
  halo2.onConfigure(async (params) => {
    const prevNth = config.nthHotkeys;
    const prevAutoHide = config.autoHide;
    config = normalizeConfig(params);
    if (prevAutoHide !== config.autoHide && autoHideOverride != null) {
      autoHideOverride = null;
      await halo2.storage.remove({ key: "autoHideOverride" }).catch(() => {
      });
    }
    await applyBar();
    await publishAutoHide();
    if (prevNth !== config.nthHotkeys) await applyHotkeys();
  });
  const boot = (async () => {
    const stored = await getStorage("autoHideOverride", null);
    autoHideOverride = typeof stored === "boolean" ? stored : null;
    await applyBar();
    await publishAutoHide();
    await halo2.windows.subscribe({}).catch((e) => halo2.warn("\u8BA2\u9605\u7A97\u53E3\u5931\u8D25\uFF1A" + message(e)));
    await refreshWindows();
    await applyHotkeys();
  })().catch((e) => halo2.warn("\u521D\u59CB\u5316\u5931\u8D25\uFF1A" + message(e)));
  halo2.run();
  return boot;
}

// src/backend/index.ts
void startTaskbarBackend(import_halo.default);
