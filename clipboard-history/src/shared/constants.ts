import type { ClipboardConfig } from "./types";

export const DEFAULT_CONFIG: ClipboardConfig = {
  maxItems: 300,
  maxTextLength: 20000,
  pollInterval: 0.8,
  preserveClipboardOnPaste: false,
  hotkeyEnabled: true,
  hotkeyCombo: "command+shift+v",
};

export const MAX_ITEMS_LIMIT = 500;
export const MAX_TEXT_LENGTH_LIMIT = 20000;
export const UI_TEXT_LIMIT = 1200;
export const UI_ITEM_LIMIT = 120;

// 富文本采集上限：超限直接丢弃富文本只留纯文本，避免历史 JSON 膨胀拖慢热路径。
export const MAX_RICH_HTML = 200000;     // 渲染用 HTML（字符）
export const MAX_RICH_RTF_B64 = 700000;  // 粘贴用 RTF base64（字符，≈512KB 二进制）
export const UI_RICH_HTML_LIMIT = 4000;  // 下发 UI 的 HTML 截断长度（卡片/预览渲染足够）

export const GROUP_COLORS = [
  "#8edbad",
  "#76d8df",
  "#91bfff",
  "#e4bd6c",
  "#e78aa0",
  "#a78bdb",
  "#e6857c",
];

export const DATE_BUCKETS = [
  { value: "today", label: "今天" },
  { value: "yesterday", label: "昨天" },
  { value: "7d", label: "近 7 天" },
  { value: "older", label: "更早" },
] as const;
