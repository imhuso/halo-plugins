// 富文本（来自 IDE/浏览器等带配色源）HTML 消毒器：只保留语义标签 + 行内颜色/粗细/斜体/下划线，
// 丢弃 script/style/事件属性/外联资源等一切可执行或外联内容。运行在 WKWebView，用 DOMParser 重建一棵
// 全新的安全树（白名单标签才创建，未知标签拆壳保留文字，危险标签整段丢弃），再序列化回字符串。
//
// 额外推断「适配底色」：源端颜色或为深色编辑器配色（浅字）、或为浅色编辑器配色（深字）。按全文前景色
// 的亮度加权平均决定预览底色——浅字配深底、深字配浅底——避免「黑字落到深色卡上看不见」。

export interface RichResult {
  html: string;
  surface: "dark" | "light";
}

const ALLOWED_TAGS = new Set([
  "SPAN", "FONT", "B", "I", "U", "EM", "STRONG", "BR",
  "PRE", "CODE", "DIV", "P", "S", "STRIKE", "SUB", "SUP", "MARK",
]);
// 直接整段丢弃（连同其文字）——可执行 / 外联 / 结构噪音
const DROP_TAGS = new Set([
  "SCRIPT", "STYLE", "LINK", "META", "IFRAME", "OBJECT", "EMBED",
  "HEAD", "TITLE", "NOSCRIPT", "SVG", "IMG", "VIDEO", "AUDIO", "TABLE",
]);
const ALLOWED_STYLE = new Set([
  "color", "font-weight", "font-style",
  "text-decoration", "text-decoration-line", "text-decoration-color",
]);

function relLum(r: number, g: number, b: number): number {
  return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
}

// 解析 CSS 颜色 → 相对亮度 0..1；解析不出返回 null
function colorLuminance(value: string): number | null {
  const v = value.trim().toLowerCase();
  if (v === "black") return 0;
  if (v === "white") return 1;
  let m = /^#([0-9a-f]{3})$/.exec(v);
  if (m) {
    const hex = m[1];
    return relLum(
      parseInt(hex[0] + hex[0], 16),
      parseInt(hex[1] + hex[1], 16),
      parseInt(hex[2] + hex[2], 16),
    );
  }
  m = /^#([0-9a-f]{6})$/.exec(v);
  if (m) {
    return relLum(
      parseInt(m[1].slice(0, 2), 16),
      parseInt(m[1].slice(2, 4), 16),
      parseInt(m[1].slice(4, 6), 16),
    );
  }
  m = /^rgba?\(\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)/.exec(v);
  if (m) return relLum(Number(m[1]), Number(m[2]), Number(m[3]));
  return null;
}

function sanitizeStyle(raw: string | null): string {
  if (!raw) return "";
  const out: string[] = [];
  for (const decl of raw.split(";")) {
    const idx = decl.indexOf(":");
    if (idx < 0) continue;
    const prop = decl.slice(0, idx).trim().toLowerCase();
    const val = decl.slice(idx + 1).trim();
    if (!ALLOWED_STYLE.has(prop) || !val) continue;
    if (/url\(|expression|javascript:|@import/i.test(val)) continue;
    out.push(`${prop}: ${val}`);
  }
  return out.join("; ");
}

function colorFromStyle(style: string): string | null {
  const m = /(?:^|;)\s*color\s*:\s*([^;]+)/i.exec(style);
  return m ? m[1].trim() : null;
}

interface Ctx {
  budget: number;
  lumSum: number;   // Σ(前景色亮度 × 该段文字长度)
  lumLen: number;   // Σ(有已知前景色的文字长度)
  hasColor: boolean;
}

function clean(node: Node, ctx: Ctx, inheritedColor: number | null): Node | null {
  if (ctx.budget <= 0) return null;
  if (node.nodeType === Node.TEXT_NODE) {
    const text = node.textContent || "";
    const take = text.length > ctx.budget ? `${text.slice(0, ctx.budget)}…` : text;
    const len = Math.min(text.length, ctx.budget);
    ctx.budget -= len;
    if (inheritedColor != null && take.trim()) {
      ctx.lumSum += inheritedColor * len;
      ctx.lumLen += len;
    }
    return document.createTextNode(take);
  }
  if (node.nodeType !== Node.ELEMENT_NODE) return null;
  const el = node as Element;
  const tag = el.tagName.toUpperCase();
  if (DROP_TAGS.has(tag)) return null;

  let style = sanitizeStyle(el.getAttribute("style"));
  // <font color> 旧式着色归一到 style.color
  if (tag === "FONT") {
    const color = el.getAttribute("color");
    if (color && /^[#\w(),.%\s]+$/.test(color)) {
      style = [style, `color: ${color}`].filter(Boolean).join("; ");
    }
  }
  const declared = colorFromStyle(style);
  let childColor = inheritedColor;
  if (declared) {
    ctx.hasColor = true;
    const lum = colorLuminance(declared);
    if (lum != null) childColor = lum;
  }

  const children: Node[] = [];
  for (const child of Array.from(node.childNodes)) {
    const cleaned = clean(child, ctx, childColor);
    if (cleaned) children.push(cleaned);
    if (ctx.budget <= 0) break;
  }

  if (!ALLOWED_TAGS.has(tag)) {
    const frag = document.createDocumentFragment();
    children.forEach((child) => frag.appendChild(child));
    return frag;
  }
  const out = document.createElement(tag.toLowerCase());
  if (style) out.setAttribute("style", style);
  children.forEach((child) => out.appendChild(child));
  return out;
}

/** 消毒 HTML、按字数预算截断，并推断适配底色。无颜色信息时返回 null（调用方回退纯文本渲染）。 */
export function sanitizeRich(html: string, limit = 2000): RichResult | null {
  if (!html) return null;
  let doc: Document;
  try {
    doc = new DOMParser().parseFromString(html, "text/html");
  } catch {
    return null;
  }
  const body = doc.body;
  if (!body) return null;
  const ctx: Ctx = { budget: limit, lumSum: 0, lumLen: 0, hasColor: false };
  const holder = document.createElement("div");
  for (const child of Array.from(body.childNodes)) {
    const cleaned = clean(child, ctx, null);
    if (cleaned) holder.appendChild(cleaned);
    if (ctx.budget <= 0) break;
  }
  if (!ctx.hasColor) return null;
  const out = holder.innerHTML.trim();
  if (!out) return null;
  // 前景平均亮度高（浅字）→ 深底；偏暗（深字）→ 浅底。无可解析颜色时默认深底。
  const avg = ctx.lumLen > 0 ? ctx.lumSum / ctx.lumLen : 0.7;
  return { html: out, surface: avg >= 0.5 ? "dark" : "light" };
}
