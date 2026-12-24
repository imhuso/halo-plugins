// @ts-nocheck
// 截图 harness 专用：在挂载真实视图前，把 window.halo 换成喂样例数据的假桥接。
// 仅用于本地像素对照参考图，不参与插件构建。

const hoursAgo = (h: number) => new Date(Date.now() - h * 3600_000).toISOString();

const halo = {
  iconColor: "#0b0b0c",
  iconFile: "halo.png",
};

function src(name: string, iconColor = "#0b0b0c") {
  return { name, bundleId: "com.imhuso.halo", iconFile: "halo.png", iconColor };
}

function textItem(id: string, text: string, hAgo: number, extra: Record<string, unknown> = {}) {
  return {
    id,
    hash: id,
    text,
    title: text.slice(0, 60),
    preview: text,
    kind: "text",
    types: ["public.utf8-plain-text"],
    charCount: [...text].length,
    lineCount: text.split(/\n/).length,
    source: src("Halo"),
    boards: [],
    createdAt: hoursAgo(hAgo),
    updatedAt: hoursAgo(hAgo),
    lastUsedAt: null,
    useCount: 0,
    pinned: false,
    ...extra,
  };
}

const ITEMS = [
  textItem(
    "1",
    "/Users/me/Projects/demo/Sources/App/Store.swift:113:34 Main actor-isolated static property 'shared' can not be referenced from a nonisolated context; this is an error in the Swift 6 language mode",
    2,
  ),
  textItem("2", "example text", 3),
  textItem("3", "插件优先使用 TypeScript 模块化开发，前端视图组件化，并通过 lint 检测。", 3),
  textItem("4", "// @ts-nocheck", 3),
  textItem("5", "/Users/me/Projects/demo/plugins/clipboard-history/", 4),
  textItem("6", "/Users/me/.halo/storage/com.example.clipboard/appicons/", 4),
  textItem(
    "8",
    "拖拽卡片时显示半透明副本，移出卡片区域时缩小，移出主界面后隐藏主界面，释放到目标应用即可粘贴。",
    4,
  ),
  {
    id: "9",
    hash: "9",
    text: "",
    title: "截图",
    preview: "2560×332",
    kind: "image",
    types: ["public.png"],
    charCount: 0,
    lineCount: 1,
    source: src("Halo"),
    boards: [],
    thumbFile: "shot.png",
    imageFile: "shot.png",
    width: 2560,
    height: 332,
    createdAt: hoursAgo(4),
    updatedAt: hoursAgo(4),
    lastUsedAt: null,
    useCount: 0,
    pinned: false,
  },
];

const BOARDS = [
  { id: "ai", name: "AI", color: "#a78bdb" },
  { id: "links", name: "实用链接", color: "#e6857c" },
  { id: "secret", name: "本地密码", color: "#78d79b" },
];

const STATE = {
  items: location.search.includes("empty") ? [] : ITEMS,
  boards: BOARDS,
  selectedIDs: [],
  config: { maxItems: 300, preserveClipboardOnPaste: false, hotkeyEnabled: true },
};

// 宿主图标服务：返回描边风格 inline SVG（仅 harness 用到的几个）
const ICON_PATHS: Record<string, string> = {
  search: '<circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3"/>',
  history: '<path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/><path d="M12 7v5l4 2"/>',
  ellipsis: '<circle cx="5" cy="12" r="1.4"/><circle cx="12" cy="12" r="1.4"/><circle cx="19" cy="12" r="1.4"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  star: '<path d="M12 17.3 6.2 20l1.1-6.3L2.5 9.2l6.4-.9L12 2.5l3.1 5.8 6.4.9-4.8 4.5L17.8 20z"/>',
  play: '<path d="M7 4v16l13-8z"/>',
  x: '<path d="M18 6 6 18M6 6l12 12"/>',
  check: '<path d="m20 6-11 11-5-5"/>',
  filter: '<path d="M3 4h18l-7 8v7l-4-2v-5z"/>',
  calendar: '<rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/>',
  folder: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
  copy: '<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V5a2 2 0 0 1 2-2h10"/>',
};

function svgIcon(name: string, opts: { size?: number; fill?: boolean } = {}): string {
  const size = opts.size || 16;
  const inner = ICON_PATHS[name] || '<circle cx="12" cy="12" r="8"/>';
  const fill = opts.fill ? "currentColor" : "none";
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 24 24" fill="${fill}" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${inner}</svg>`;
}

// harness 复现宿主主题：?light 时注入浅色 --halo-* 变量 + 浅色玻璃底
if (location.search.includes("light")) {
  const r = document.documentElement;
  const set: Record<string, string> = {
    "--halo-scheme": "light",
    "--halo-bg": "#e7edf1",
    "--halo-bg-top": "#f3f6f8",
    "--halo-text": "rgba(0,0,0,0.9)",
    "--halo-muted": "rgba(0,0,0,0.55)",
    "--halo-line": "rgba(0,0,0,0.16)",
    "--halo-fill": "rgba(0,0,0,0.06)",
  };
  for (const k in set) r.style.setProperty(k, set[k]);
  const app = () => document.getElementById("app");
  setTimeout(() => { const a = app(); if (a) a.style.background = "rgba(244,247,249,0.5)"; }, 0);
}

const listeners: Record<string, ((p: unknown) => void)[]> = {};

window.halo = {
  plugin: {
    request: (method: string) => {
      if (method === "actions.state") return Promise.resolve(STATE);
      return Promise.resolve({ ok: true });
    },
  },
  plugins: { call: () => Promise.resolve({ translations: [] }) },
  app: { frontmost: () => Promise.resolve({ name: "Code", bundleId: "com.example.Editor" }) },
  clipboard: { write: () => Promise.resolve({ ok: true }) },
  searchBar: { onChange: () => () => {}, onSubmit: () => () => {} },
  on: (event: string, cb: (p: unknown) => void) => {
    (listeners[event] ||= []).push(cb);
    if (event === "container.change") {
      // harness 模拟托盘窗口形态（带搜索框 + 透明磨砂底）
      setTimeout(() => cb({ container: "window" }), 0);
    }
    return () => {};
  },
  resize: () => Promise.resolve(),
  toast: () => Promise.resolve(),
  warn: () => {},
  icon: (name: string, opts: { size?: number; fill?: boolean }) => svgIcon(name, opts),
  data: (file: string) => {
    const rel = String(file || "").replace(/^\/+/, "");
    return rel ? `/__data__/${rel}` : "";
  },
};
