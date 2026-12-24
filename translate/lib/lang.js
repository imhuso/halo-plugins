"use strict";
// 语种识别与目标语言解析。识别用轻量启发式（按字符区间），够"中→外 / 外→中"分流即可；
// 精确识别交给各引擎的 auto-detect（adapters 传 from="auto"）。

/// 识别源语言（粗粒度）：含中日韩字符按对应语种，否则当拉丁文（英文兜底）。
/// 返回内部中性码（zh-Hans / ja / ko / en）。
function detectLang(text) {
  if (/[぀-ヿ]/.test(text)) return "ja"; // 平/片假名优先于汉字（日文常混汉字）
  if (/[가-힯]/.test(text)) return "ko";
  if (/[一-鿿㐀-䶿]/.test(text)) return "zh-Hans";
  return "en";
}

/// 判断选中内容像不像"自然语言文本"（值得给翻译动作）。
/// 反例是 JSON / 代码 / 日志 / 标识符 / 数字串——它们 kind 也是 text，但翻译无意义。
/// 启发式按字符构成统计：
///   - 字面字符（CJK + 各语系字母）占比过低 → 拒（数字串、纯符号）；
///   - 结构符号（{}[]<>=/\_ 等，不含自然语言标点）占比过高 → 拒（JSON、代码、路径）。
function looksNaturalText(text) {
  // 硬性代码信号：自然语句几乎不含赋值号/反引号/竖线（代码、SQL、shell、Markdown 表格的标志）
  if (/[=`|]/.test(text)) return false;
  let total = 0, literal = 0, structural = 0;
  for (const ch of text) {
    if (/\s/.test(ch)) continue;
    total++;
    if (/[぀-ヿ가-힯一-鿿㐀-䶿]/.test(ch)) literal++;
    // 拉丁（含西欧变音）/ 西里尔 / 希腊
    else if (/[a-zA-ZÀ-ɏͰ-ϿЀ-ӿ]/.test(ch)) literal++;
    else if (/[0-9]/.test(ch)) continue; // 数字中性：不加分也不扣分
    // 自然语言标点白名单（中英句读、引号、连字符、省略号等），其余记为结构符号
    else if (!/[.,!?;:'’‘"“”\-–—()（）《》〈〉「」『』。，！？、；：…·&%]/.test(ch)) structural++;
  }
  if (total === 0) return false;
  if (literal / total < 0.55) return false;
  if (structural / total > 0.12) return false;
  return true;
}

/// 取语种主码用于"源==目标"判定（zh-Hans/zh-Hant 同归 zh）。
function primary(code) {
  const c = String(code || "").toLowerCase();
  if (c.startsWith("zh")) return "zh";
  return c.slice(0, 2);
}

/// 目标语言解析：源语言与目标同语系 → 用副语言（如中文输入 → 译成英文）；否则用目标语言。
function resolveTarget(srcLang, cfg) {
  const target = cfg.targetLang || "zh-Hans";
  const secondary = cfg.secondaryLang || "en";
  return primary(srcLang) === primary(target) ? secondary : target;
}

module.exports = { detectLang, resolveTarget, primary, looksNaturalText };
