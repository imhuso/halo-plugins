"use strict";
// 通用翻译适配器（免 key）。两条路径：
//  · 配置了 proxyInstance → 走该代理（返回干净 JSON，国内免代理更稳）；
//  · 否则走官方非公开网页接口 translate_a/single（国内通常需代理）。
// 仅用 Node 内置 fetch。

const UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 " +
  "(KHTML, like Gecko) Chrome/120.0 Safari/537.36";

// 中性码 → 各接口语言码
const DIRECT = {
  "zh-Hans": "zh-CN", "zh-Hant": "zh-TW", en: "en", ja: "ja", ko: "ko",
  fr: "fr", de: "de", es: "es", ru: "ru", auto: "auto",
};
const PROXY = {
  "zh-Hans": "zh", "zh-Hant": "zh_HANT", en: "en", ja: "ja", ko: "ko",
  fr: "fr", de: "de", es: "es", ru: "ru", auto: "auto",
};

async function translate(text, from, to, cfg) {
  if (cfg && cfg.proxyInstance) return viaProxy(text, from, to, cfg.proxyInstance);
  return viaDirect(text, from, to);
}

async function viaDirect(text, from, to) {
  const sl = DIRECT[from] || "auto";
  const tl = DIRECT[to] || to;
  // gtx 接口经常 429；词典接口目前更稳，失败再回退 gtx。
  try {
    return await viaClients5(text, sl, tl);
  } catch (_) {
    return await viaGtx(text, sl, tl);
  }
}

async function viaClients5(text, sl, tl) {
  const url =
    "https://clients5.google.com/translate_a/t?client=dict-chrome-ex" +
    `&sl=${sl}&tl=${tl}&q=${encodeURIComponent(text)}`;
  const res = await fetch(url, { headers: { "User-Agent": UA } });
  if (!res.ok) throw new Error("通用翻译 HTTP " + res.status);
  const data = await res.json();
  // 形态：[["你好世界","en"]]
  const row = Array.isArray(data) ? data[0] : null;
  const out = Array.isArray(row) ? row[0] : "";
  if (!out) throw new Error("通用翻译无译文");
  return { text: String(out), detected: row[1] || null };
}

async function viaGtx(text, sl, tl) {
  const url =
    "https://translate.googleapis.com/translate_a/single?client=gtx" +
    `&sl=${sl}&tl=${tl}&dt=t&q=${encodeURIComponent(text)}`;
  const res = await fetch(url, { headers: { "User-Agent": UA } });
  if (!res.ok) throw new Error("通用翻译 HTTP " + res.status);
  const data = await res.json();
  const segs = (data && data[0]) || [];
  const out = segs.map((s) => (s && s[0]) || "").join("");
  if (!out) throw new Error("通用翻译无译文");
  return { text: out, detected: data[2] };
}

async function viaProxy(text, from, to, instance) {
  let base = instance.startsWith("http") ? instance : "https://" + instance;
  base = base.replace(/\/+$/, "");
  const sl = PROXY[from] || "auto";
  const tl = PROXY[to] || to;
  const enc = encodeURIComponent(text.replace(/\//g, "@@")); // 代理把 / 当路径分隔，先转义
  const res = await fetch(`${base}/api/v1/${sl}/${tl}/${enc}`, { headers: { "User-Agent": UA } });
  if (!res.ok) throw new Error("翻译代理 HTTP " + res.status);
  const data = await res.json();
  if (!data || !data.translation) throw new Error("翻译代理无译文");
  return { text: String(data.translation).replace(/@@/g, "/") };
}

module.exports = { translate };
