"use strict";
// 翻译插件后端（按需子进程）。职责：持有适配器、接收可视化配置、跑所有 HTTP、
// 中继前端的 translate 请求、参与划词（onSelection）。
// 划词热键由宿主按 plugin.json 的 capabilities.hotkeys 声明式持有（宿主进程常驻、本进程可不在），
// 触发时宿主拉起本进程跑 open-selection action——插件不再常驻、也不再命令式注册热键。
// 前端富面板（index.html）经 halo.plugin.request("actions.translate", {text}) 调本进程，自身不发网络请求。

const halo = require("halo");
const { detectLang, resolveTarget, primary, looksNaturalText } = require("./lib/lang");
const web = require("./adapters/web");
const interactive = require("./adapters/interactive");
const shortText = require("./adapters/short-text");

const DEFAULTS = {
  targetLang: "zh-Hans",
  secondaryLang: "en",
  // 超级面板划词只用这一个引擎（首选不可用时退到第一个开启的）
  primaryEngine: "web",
  // 自动出译文卡的字数上限：超过就只给入口（大段文字翻起来慢、卡片也卡，交给完整窗口）
  selectionAutoMax: 500,
  // 只保留免费、免登录、速度快的网页引擎（对方仍可能临时限流）
  enableWeb: true,
  proxyInstance: "",
  enableInteractive: true,
  enableShortText: true,
  // 划词热键由宿主声明式持有（plugin.json hotkeys），开关/键位走 hotkeyEnabled/hotkeyCombo 配置，
  // 宿主直接读取，本进程不再消费这两个键。
};

let config = { ...DEFAULTS };

// 适配器注册表：每个具名服务一行（id / 展示名 / 启用判定 / 取自己那几个扁平配置键来跑）。
// 顺序即结果展示顺序；需 key/地址的服务在缺配置时直接判为未启用，不发空请求。
const ADAPTERS = [
  {
    id: "web",
    label: "通用翻译",
    enabled: (c) => c.enableWeb,
    run: (text, from, to, c) => web.translate(text, from, to, { proxyInstance: c.proxyInstance }),
  },
  {
    id: "interactive",
    label: "交互翻译",
    enabled: (c) => c.enableInteractive,
    run: (text, from, to, c) => interactive.translate(text, from, to, c),
  },
  {
    id: "short-text",
    label: "短句翻译",
    enabled: (c) => c.enableShortText,
    run: (text, from, to, c) => shortText.translate(text, from, to, c),
  },
];

/// 前端 translate 请求：并发跑所有启用引擎，任一失败只标记该引擎、不影响其它。
/// 可选 params.from / params.to 覆盖语向（窗口里手动切换用）；不传则自动检测 + 解析目标。
async function doTranslate(params) {
  const p = params || {};
  const text = String(p.text || "").trim();
  if (!text) return { source: { text: "", lang: "" }, target: { lang: "" }, translations: [] };

  const manualFrom = p.from && p.from !== "auto" ? p.from : null;
  const srcLang = manualFrom || detectLang(text);
  const target = p.to || resolveTarget(srcLang, config);
  const fromArg = manualFrom || "auto"; // 无手动指定则交给各引擎自检
  const active = ADAPTERS.filter((a) => a.enabled(config));

  const translations = await Promise.all(
    active.map(async (a) => {
      try {
        const r = await a.run(text, fromArg, target, config);
        return { id: a.id, engine: a.label, text: r.text, detected: r.detected || null, error: null };
      } catch (e) {
        return { id: a.id, engine: a.label, text: "", error: (e && e.message) || String(e) };
      }
    })
  );

  return { source: { text, lang: srcLang }, target: { lang: target }, translations, dict: null, tts: null };
}

halo.command("translate", doTranslate);

// 语向码 → 展示名（内联列表副标题用；窗口里的全量名表在网页侧）
const LANG_LABELS = {
  "zh-Hans": "简体中文", "zh-Hant": "繁体中文", zh: "中文",
  en: "English", ja: "日本語", ko: "한국어",
  fr: "Français", de: "Deutsch", es: "Español", ru: "Русский",
};
const langLabel = (c) => LANG_LABELS[c] || (c ? String(c).toUpperCase() : "自动");

// 内联列表与窗口共用同一批免费快引擎。
const INLINE_IDS = ["web", "interactive", "short-text"];

/// 给「长耗时」的引擎调用套一个超时：到点即失败，让兜底链/上层继续（不卡死面板）。
/// 注：Promise.race 不取消底层 fetch（孤儿请求自然结束、结果被忽略），但 UX 上已解阻塞。
const ENGINE_TIMEOUT_MS = 3500;
function withTimeout(promise, ms, label) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${label} 超时(${ms}ms)`)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}
const runEngine = (a, text, from, to, c) => withTimeout(a.run(text, from, to, c), ENGINE_TIMEOUT_MS, a.label);

/// 免 key 快引擎扇出译文行（「fy …」列表与超级面板预览卡共用，调用方各自贴 kind）。
/// 返回 { rows, reason }：rows 每个可用引擎一行译文（action.type=copy）；
/// reason 为 "no-engine"（没开任何快引擎）/ "failed"（全失败）/ null（有结果）。
async function inlineRows(text) {
  const active = ADAPTERS.filter((a) => a.enabled(config) && INLINE_IDS.includes(a.id));
  if (!active.length) return { rows: [], reason: "no-engine" };
  const srcLang = detectLang(text);
  const target = resolveTarget(srcLang, config);
  const results = await Promise.allSettled(active.map((a) => runEngine(a, text, "auto", target, config)));
  const dir = `${langLabel(srcLang)}→${langLabel(target)}`;
  const rows = [];
  active.forEach((a, i) => {
    const r = results[i];
    if (r.status === "fulfilled" && r.value && r.value.text) {
      rows.push({
        title: r.value.text,
        subtitle: `${a.label} · ${dir}`,
        action: { type: "copy", value: r.value.text },
      });
    }
  });
  return { rows, reason: rows.length ? null : "failed" };
}

/// 选出划词首选引擎：取配置的 primaryEngine，若未开启则退到第一个开启的适配器。
function pickPrimaryAdapter() {
  const want = String(config.primaryEngine || "web");
  return (
    ADAPTERS.find((a) => a.id === want && a.enabled(config)) ||
    ADAPTERS.find((a) => a.enabled(config)) ||
    null
  );
}

/// 用首选引擎翻一条（超级面板预览卡用）：首选优先，失败/空就按注册序退到其它已启用引擎，
/// 取第一条成功译文（修掉首选引擎挂掉就整条不翻的问题）。成功回单行，全挂回 null。
async function primaryRow(text) {
  const head = pickPrimaryAdapter();
  if (!head) return null;
  const chain = [head, ...ADAPTERS.filter((a) => a.enabled(config) && a.id !== head.id)];
  const srcLang = detectLang(text);
  const target = resolveTarget(srcLang, config);
  for (const a of chain) {
    try {
      const r = await runEngine(a, text, "auto", target, config);
      // 划词预览卡只放纯译文，引擎/语向等修饰不进卡片（保持简洁）
      if (r && r.text) return { title: r.text, action: { type: "copy", value: r.text } };
    } catch (e) {
      halo.warn(`划词翻译 ${a.label} 失败：` + ((e && e.message) || e));
    }
  }
  return null;
}

/// 关键词「fy …」走原生可选列表：每个快引擎一行译文，回车/点击即复制（action.type=copy）。
halo.onQuery(async (text, { keyword }) => {
  text = String(text || "").trim();
  if (!text) {
    return [{ title: "输入要翻译的文本", subtitle: "回车 / 点击任一引擎结果即复制译文", kind: "hint" }];
  }
  const { rows, reason } = await inlineRows(text);
  if (reason === "no-engine") {
    return [{ title: "没有可用的快速引擎", subtitle: "在设置里开启 至少一个翻译引擎", kind: "hint" }];
  }
  if (!rows.length) {
    return [{ title: "翻译失败", subtitle: "所有引擎都没返回结果，稍后再试", kind: "hint" }];
  }
  return rows.map((r) => ({ ...r, kind: "copy" }));
});

// 可视化配置变更：合并默认值即可（热键由宿主声明式持有，改键/开关宿主自行重注册）
halo.onConfigure((params) => {
  config = { ...DEFAULTS, ...(params || {}) };
});

halo.command("open-selection", async () => {
  try {
    await halo.launcher.enter({ plugin: "com.imhuso.halo.translate", source: "selection", as: "window" });
    return { ok: true };
  } catch (e) {
    return { toast: { style: "error", message: "热键唤起失败：" + ((e && e.message) || e) } };
  }
});

// 超级面板划词，两层门控：
// 出不出动作——不像自然语言的文本（JSON/代码/日志/标识符/数字串）直接不参与，连入口都不出；
// 自动不自动——像自然语言后再分：1) 太长不自动翻（避免巨卡）；2) 选中已是目标语言（母语）
//   不自动翻（避免选啥都翻的噪音）；3) 外语短文本才自动翻，且引擎链兜底。
// 像自然语言时末尾恒留一条「翻译」入口：母语→外语、大段文字都能手动开完整窗口。
halo.onSelection(async (text) => {
  const t = String(text || "").trim();
  if (!t || !looksNaturalText(t)) return [];
  const enterRow = {
    title: "翻译",
    subtitle: "打开完整翻译：多引擎 / AI / 切换语向",
    action: { type: "enter", value: "com.imhuso.halo.translate" },
    kind: "command",
  };
  // 大段文字 / 母语文本：不自动翻，只留入口
  const autoMax = Number(config.selectionAutoMax) || DEFAULTS.selectionAutoMax;
  if ([...t].length > autoMax) return [enterRow];
  if (primary(detectLang(t)) === primary(config.targetLang || "zh-Hans")) return [enterRow];
  // 外语短文本：自动翻（引擎链兜底）
  const card = await primaryRow(t);
  return card ? [{ ...card, kind: "preview" }, enterRow] : [enterRow];
});

halo.run();
