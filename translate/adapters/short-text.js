"use strict";
// 短句翻译（演示接口，免 key），国内快、短句质量好。
// 非正式开放接口，限流时换其它引擎。仅用 Node 内置 fetch。

const UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 " +
  "(KHTML, like Gecko) Chrome/120.0 Safari/537.36";

const MAP = {
  "zh-Hans": "zh-CHS", "zh-Hant": "zh-CHT", en: "en", ja: "ja", ko: "ko",
  fr: "fr", de: "de", es: "es", ru: "ru", auto: "Auto",
};

async function translate(text, from, to, _cfg) {
  const body = new URLSearchParams({
    q: text,
    from: MAP[from] || "Auto",
    to: MAP[to] || to,
  });
  const res = await fetch("https://aidemo.youdao.com/trans", {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      "User-Agent": UA,
    },
    body,
  });
  if (!res.ok) throw new Error("短句翻译 HTTP " + res.status);
  const data = await res.json();
  if (String(data.errorCode) !== "0") throw new Error("短句翻译返回 " + data.errorCode);
  const out = data.translation && data.translation[0];
  if (!out) throw new Error("短句翻译无译文");
  return { text: String(out), detected: data.l || null };
}

module.exports = { translate };
