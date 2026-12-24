import type { ClipboardItem, ItemKind } from "./types";

export function isColorText(text: string): boolean {
  return /^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(text)
    || /^(rgb|rgba|hsl|hsla)\(\s*[\d.,%\s/]+\)$/i.test(text);
}

// 跨语言代码识别：强语法信号（普通自然语言几乎不出现）单行即判；否则多行下看缩进/花括号/分号等结构。
// 刻意收紧 import/print 等「也是英文词」的信号——要求带引号模块路径或括号，避免把含这些词的句子误判成代码。
export function looksLikeCode(text: string): boolean {
  const trimmed = String(text).trim();
  if (!trimmed) return false;

  const syntax = [
    /=>|->|::|:=|===|!==|<=|>=|\+=|-=|\*=|\|\||&&|\?\?/,                   // 运算符组合
    /<\/?[a-zA-Z][\w-]*(\s[^<>]*)?\/?>/,                                    // HTML/XML/JSX 标签
    /#include\b|#define\b|#import\b|<\?php|#!\s*\/|using\s+namespace/,       // 预处理/脚本头
    /\b(function|class|interface|enum|struct|namespace)\s+[\w$]/,           // 定义带名字
    /\b(def|fn|func|sub|proc)\s+[\w$]+\s*\(/,                               // 函数定义带括号
    /\b(const|let|var|val|final)\s+[\w$]+\s*[:=]/,                          // 声明赋值
    /\bimport\s+[\w*{][^\n]*\bfrom\s+['"]|\bfrom\s+[\w.]+\s+import\s+[\w*(]|\brequire\s*\(['"]/, // import/require
    /\bprint(ln|f)?\s*\(|\bconsole\.\w+\s*\(|System\.out\.print|fmt\.Print|\becho\s+["'$]/, // 打印
    /\b(SELECT|INSERT|UPDATE|DELETE|CREATE|ALTER|DROP)\b[\s\S]*\b(FROM|INTO|TABLE|SET|VALUES|WHERE)\b/i, // SQL
    /[\w$\])]\s*\([^)]*\)\s*[{;]/,                                          // 调用/定义后接 { 或 ;
  ];
  if (syntax.some((pattern) => pattern.test(trimmed))) return true;

  const lines = trimmed.split(/\r?\n/);
  if (lines.length < 2) return false;
  // 多行结构信号：≥2 行「带代码标点的缩进」（排除普通缩进列表/引用），或花括号块/行尾分号/独占闭合括号/CSS 块
  if (lines.filter((line) => /^[ \t]+.*[=(){}[\];]/.test(line)).length >= 2) return true;
  const structural = [
    /\{[\s\S]*\}/,
    /;\s*$/m,
    /^\s*[}\])];?\s*$/m,
    /^\s*[.#@][\w-]+[^\n]*\{/m,
  ];
  return structural.some((pattern) => pattern.test(trimmed));
}

export function textKind(text: string): ItemKind {
  const trimmed = String(text).trim();
  if (isColorText(trimmed)) return "color";
  if (/^https?:\/\/\S+$/i.test(trimmed)) return "link";
  if (/^[{[][\s\S]*[\]}]$/.test(trimmed)) {
    try {
      JSON.parse(trimmed);
      return "json";
    } catch {
      // fall through
    }
  }
  if (looksLikeCode(trimmed)) return "code";
  if (trimmed.includes("\n")) return "multiline";
  if (/^[\w.+-]+@[\w.-]+\.[a-z]{2,}$/i.test(trimmed)) return "email";
  return "text";
}

export function collapse(text: string, limit = 180): string {
  const clean = String(text)
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .join(" ");
  const out = clean || String(text).trim();
  return out.length > limit ? `${out.slice(0, limit - 1)}…` : out;
}

export function titleFor(text: string): string {
  return collapse(text, 80) || "空白文本";
}

export function itemKind(item: Pick<ClipboardItem, "kind">): ItemKind {
  return item.kind || "text";
}

export function kindLabel(kind: string): string {
  return {
    text: "文本",
    multiline: "多行",
    link: "链接",
    json: "JSON",
    code: "代码",
    email: "邮箱",
    image: "图片",
    color: "颜色",
  }[kind] || "文本";
}

export function kindIcon(kind: string): string {
  return {
    text: "type",
    multiline: "align-left",
    link: "link",
    json: "braces",
    code: "code",
    email: "mail",
    image: "image",
    color: "palette",
  }[kind] || "type";
}

export function effectiveType(item: Pick<ClipboardItem, "kind" | "mediaKind">): string {
  return item.mediaKind === "video" ? "video" : itemKind(item);
}

export function typeLabel(type: string): string {
  return type === "video" ? "视频" : kindLabel(type);
}

export function typeIcon(type: string): string {
  return type === "video" ? "video" : kindIcon(type);
}

export function colorValue(item: Pick<ClipboardItem, "text">): string | null {
  const text = String(item.text || "").trim();
  if (/^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(text)) return text;
  if (/^(rgb|rgba|hsl|hsla)\(\s*[\d.,%\s/]+\)$/i.test(text)) return text;
  return null;
}

export function hostFor(item: Pick<ClipboardItem, "text">): string {
  const text = String(item.text || "").trim();
  if (!/^https?:\/\//i.test(text)) return "";
  try {
    return new URL(text).host.replace(/^www\./, "");
  } catch {
    return "";
  }
}

export function cleanPreview(item: ClipboardItem, limit: number): string {
  const text = String(item.text || item.preview || "");
  const compact = item.kind === "code" || item.kind === "json"
    ? text.trim()
    : text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean).join(" ");
  const out = compact || String(item.preview || item.title || "").trim();
  return out.length > limit ? `${out.slice(0, limit - 1)}…` : out;
}

/** 保留换行的预览：复制时是几行，渲染就按几行（与 cleanPreview 折叠成单行相对）。
 *  仅去掉行首尾空白与首尾空行，内部换行原样保留，再按字数截断。 */
export function linePreview(item: Pick<ClipboardItem, "text" | "preview" | "title">, limit: number): string {
  const raw = String(item.text || item.preview || "").replace(/\r\n?/g, "\n");
  const out = (raw.replace(/^\n+|\s+$/g, "") || String(item.preview || item.title || "").trim());
  return out.length > limit ? `${out.slice(0, limit - 1)}…` : out;
}

export function isCodeLike(item: Pick<ClipboardItem, "kind">): boolean {
  return item.kind === "code" || item.kind === "json";
}

export function relativeTime(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime();
  if (!Number.isFinite(diff) || diff < 0) return "刚刚";
  const sec = Math.floor(diff / 1000);
  if (sec < 60) return "刚刚";
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min} 分钟前`;
  const hour = Math.floor(min / 60);
  if (hour < 24) return `${hour} 小时前`;
  const day = Math.floor(hour / 24);
  if (day < 7) return `${day} 天前`;
  return new Date(iso).toLocaleDateString("zh-CN", { month: "short", day: "numeric" });
}

export function groupColor(id: string, colors: readonly string[]): string {
  let hash = 0;
  for (let index = 0; index < id.length; index += 1) {
    hash = (hash * 31 + id.charCodeAt(index)) >>> 0;
  }
  return colors[hash % colors.length];
}
