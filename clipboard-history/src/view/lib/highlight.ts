// 纯文本来源的代码（终端 / 不带富文本的编辑器）做语法高亮渲染——补上「IDE 自带 RTF」
// 之外的着色缺口。性能护栏：① 只注册常用语言控制体积；② 按 id+长度模块级缓存，120 张卡片只高亮一次；
// ③ 限制输入长度，超长代码截断后再高亮；④ 只在视图渲染时调用，绝不进后端 poll 热路径。
import hljs from "highlight.js/lib/core";
import type { LanguageFn } from "highlight.js";
import bash from "highlight.js/lib/languages/bash";
import c from "highlight.js/lib/languages/c";
import cpp from "highlight.js/lib/languages/cpp";
import csharp from "highlight.js/lib/languages/csharp";
import css from "highlight.js/lib/languages/css";
import go from "highlight.js/lib/languages/go";
import java from "highlight.js/lib/languages/java";
import javascript from "highlight.js/lib/languages/javascript";
import json from "highlight.js/lib/languages/json";
import kotlin from "highlight.js/lib/languages/kotlin";
import php from "highlight.js/lib/languages/php";
import python from "highlight.js/lib/languages/python";
import ruby from "highlight.js/lib/languages/ruby";
import rust from "highlight.js/lib/languages/rust";
import sql from "highlight.js/lib/languages/sql";
import swift from "highlight.js/lib/languages/swift";
import typescript from "highlight.js/lib/languages/typescript";
import xml from "highlight.js/lib/languages/xml";
import yaml from "highlight.js/lib/languages/yaml";

const LANGUAGES: Array<[string, LanguageFn]> = [
  ["bash", bash], ["c", c], ["cpp", cpp], ["csharp", csharp], ["css", css],
  ["go", go], ["java", java], ["javascript", javascript], ["json", json],
  ["kotlin", kotlin], ["php", php], ["python", python], ["ruby", ruby],
  ["rust", rust], ["sql", sql], ["swift", swift], ["typescript", typescript],
  ["xml", xml], ["yaml", yaml],
];
for (const [name, lang] of LANGUAGES) hljs.registerLanguage(name, lang);
const SUBSET = LANGUAGES.map(([name]) => name);

const MAX_INPUT = 12000;
const cache = new Map<string, string>();

/** 返回语法高亮后的 HTML（hljs 类名 span，配 styles.css 的主题色）。失败/为空返回 ""，调用方回退纯文本。 */
export function highlightCode(id: string, code: string): string {
  const input = code.length > MAX_INPUT ? code.slice(0, MAX_INPUT) : code;
  if (!input.trim()) return "";
  const key = `${id}:${input.length}`;
  const hit = cache.get(key);
  if (hit !== undefined) return hit;
  let html: string;
  try {
    html = hljs.highlightAuto(input, SUBSET).value;
  } catch {
    html = "";
  }
  if (cache.size > 400) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
  cache.set(key, html);
  return html;
}
