"use strict";
// 交互翻译（免 key），国内快、额度相对宽松。
// 必须带 client_key，否则会 Auth-Failed。仅用 Node 内置 fetch。

const UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 " +
  "(KHTML, like Gecko) Chrome/120.0 Safari/537.36";

const MAP = {
  "zh-Hans": "zh", "zh-Hant": "zh", en: "en", ja: "ja", ko: "ko",
  fr: "fr", de: "de", es: "es", ru: "ru", auto: "auto",
};

async function translate(text, from, to, _cfg) {
  const res = await fetch("https://transmart.qq.com/api/imt", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "User-Agent": UA,
      Referer: "https://transmart.qq.com/",
      Origin: "https://transmart.qq.com",
    },
    body: JSON.stringify({
      header: { fn: "auto_translation", client_key: "browser-chrome" },
      source: { lang: MAP[from] || "auto", text_list: [text] },
      target: { lang: MAP[to] || to },
    }),
  });
  if (!res.ok) throw new Error("交互翻译 HTTP " + res.status);
  const data = await res.json();
  const code = data && data.header && data.header.ret_code;
  if (code !== "succ") {
    throw new Error("交互翻译：" + (data.message || code || "失败"));
  }
  const parts = data.auto_translation;
  const out = Array.isArray(parts) ? parts.join("") : "";
  if (!out) throw new Error("交互翻译无译文");
  return { text: String(out), detected: data.src_lang || null };
}

module.exports = { translate };
