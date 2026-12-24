const halo = require("halo");
const os = require("os");
const path = require("path");

const DEFAULTS = {
  copyByDefault: true,
  openEditor: true,
  autoSave: false,
  saveDirectory: "",
  areaHotkeyEnabled: true,
  recordHotkeyEnabled: true,
  areaHotkey: "option+command+a",
  recordHotkey: "control+option+shift+r",
  webMaxHeight: 14000,
};

let config = { ...DEFAULTS };
let recording = false;
let stopping = false;
let lastRecordingPath = "";

function mergedConfig(next) {
  return { ...DEFAULTS, ...(next || {}) };
}

function baseCaptureOptions(extra = {}) {
  const options = {
    copy: config.copyByDefault,
    openEditor: config.openEditor,
    autoSave: config.autoSave,
    ...extra,
  };
  const directory = String(config.saveDirectory || "").trim();
  if (directory) options.saveDirectory = directory;
  return options;
}

// 区域截图 / 录屏热键由宿主按 plugin.json 的 capabilities.hotkeys 声明式持有（宿主常驻、本进程可不在），
// 触发时宿主拉起本进程跑对应 action。开关/键位走 areaHotkey(Enabled)/recordHotkey(Enabled) 配置，
// 宿主直接读取并随改动重注册——插件不再常驻、也不再命令式注册热键。

async function updateStatus() {
  const menu = [
    { title: "区域截图", action: "area" },
    { title: "全屏截图", action: "fullscreen" },
    { title: "贴剪贴板图片", action: "pin-clipboard" },
    { separator: true },
  ];
  if (!recording && lastRecordingPath) {
    menu.push({ title: "打开录屏目录", action: "reveal-recording" });
  }
  menu.push({ title: recording ? (stopping ? "正在停止录屏" : "停止录屏") : "开始录屏", action: "record-toggle" });

  await halo.status.set({
    title: "截图工作台",
    value: recording ? (stopping ? "停止中" : "录屏中") : "就绪",
    subtitle: recording
      ? (stopping ? "3 秒后保存录屏" : "点击停止录屏")
      : (lastRecordingPath ? "最近录屏：" + compactPath(lastRecordingPath) : "区域截图 / 贴图 / 网页长截图"),
    state: recording ? "running" : "idle",
    group: "创作工具",
    menu,
  });
}

function compactPath(filePath) {
  const home = os.homedir();
  return filePath && home && filePath.startsWith(home) ? "~" + filePath.slice(home.length) : filePath;
}

function normalize(text) {
  return String(text || "").trim().toLowerCase();
}

function looksLikeURL(text) {
  return /^(https?:\/\/)?([\w-]+\.)+[\w-]{2,}([/?#].*)?$/i.test(text.trim());
}

function actions(text, keyword) {
  const q = normalize(text);
  const areaHotkey = config.areaHotkeyEnabled ? halo.hotkeyLabel(config.areaHotkey, DEFAULTS.areaHotkey) + " · " : "";
  const recordHotkey = config.recordHotkeyEnabled ? halo.hotkeyLabel(config.recordHotkey, DEFAULTS.recordHotkey) + " · " : "";
  const all = [
    {
      id: "area",
      title: "区域截图",
      subtitle: areaHotkey + "拖拽选择区域，完成后进入标注编辑器",
      aliases: ["截图", "截屏", "区域", "area", "shot", "screenshot", "capture"],
      kind: "action",
    },
    {
      id: "fullscreen",
      title: "全屏截图",
      subtitle: "捕获当前主屏幕，可继续编辑、复制或贴图",
      aliases: ["全屏", "屏幕", "fullscreen", "screen"],
      kind: "action",
    },
    {
      id: "delayed-area",
      title: "延时 3 秒区域截图",
      subtitle: "给菜单、悬浮层和临时状态留出准备时间",
      aliases: ["延时", "delay", "timer", "菜单"],
      kind: "action",
    },
    {
      id: "pin-clipboard",
      title: "贴出剪贴板图片",
      subtitle: "把剪贴板图片固定成置顶参考图",
      aliases: ["贴图", "pin", "clipboard", "剪贴板"],
      kind: "action",
    },
    {
      id: "edit-clipboard",
      title: "编辑剪贴板图片",
      subtitle: "将剪贴板图片送入截图编辑器",
      aliases: ["编辑", "标注", "edit", "annotate", "markup"],
      kind: "command",
    },
    {
      id: "record-toggle",
      title: recording ? "停止录屏" : "开始录屏",
      subtitle: recordHotkey + (recording ? "结束当前录屏并保存到 Movies/Halo" : "拖拽指定区域后开始录屏"),
      aliases: ["录屏", "录像", "record", "video", "movie"],
      kind: "action",
    },
    {
      id: "record-fullscreen",
      title: "全屏录屏",
      subtitle: recording ? "结束当前录屏并保存到 Movies/Halo" : "使用系统录屏工具栏选择屏幕或窗口",
      aliases: ["全屏录屏", "屏幕录屏", "fullscreen record", "screen record"],
      kind: "action",
    },
  ];

  if (looksLikeURL(text)) {
    return [{
      title: "网页长截图：" + text.trim(),
      subtitle: "加载页面并生成整页截图，完成后打开编辑器",
      action: { type: "capability", value: "actions.webpage", params: { url: text.trim() } },
      kind: "action",
    }];
  }

  const filtered = q
    ? all.filter((item) => item.title.toLowerCase().includes(q) || item.aliases.some((a) => a.includes(q)))
    : (keyword ? all : all.slice(0, 4));

  if (!filtered.length) {
    return [{
      title: "没有匹配的截图动作",
      subtitle: "试试 区域截图 / 录屏 / 贴图 / 输入网页地址",
      kind: "hint",
    }];
  }
  return filtered.map((item) => ({
    title: item.title,
    subtitle: item.subtitle,
    action: { type: "capability", value: "actions." + item.id },
    kind: item.kind,
  }));
}

async function invoke(value, params = {}) {
  if (value === "area") {
    await halo.capture.area(baseCaptureOptions());
    return toast("info", "开始选择截图区域");
  }
  if (value === "fullscreen") {
    await halo.capture.fullscreen(baseCaptureOptions());
    return toast("success", "已捕获全屏");
  }
  if (value === "delayed-area") {
    await halo.capture.area(baseCaptureOptions({ delay: 3 }));
    return toast("info", "3 秒后开始区域截图");
  }
  if (value === "pin-clipboard") {
    await halo.capture.pinClipboard({});
    return toast("success", "已贴出剪贴板图片");
  }
  if (value === "edit-clipboard") {
    await halo.capture.clipboard({ openEditor: true, copy: false });
    return toast("success", "已打开图片编辑器");
  }
  if (value === "record-toggle") {
    return toggleRecord();
  }
  if (value === "record-fullscreen") {
    return toggleRecord({ area: false });
  }
  if (value === "reveal-recording") {
    return revealLastRecording();
  }
  if (value === "webpage") {
    const url = String(params.url || "").trim();
    if (!url) return toast("error", "缺少网页地址");
    await halo.capture.webpage(baseCaptureOptions({
      url,
      maxHeight: Number(config.webMaxHeight) || DEFAULTS.webMaxHeight,
    }));
    return toast("info", "正在生成网页长截图");
  }
  if (String(value).startsWith("webpage:")) {
    const url = String(value).slice("webpage:".length);
    await halo.capture.webpage(baseCaptureOptions({
      url,
      maxHeight: Number(config.webMaxHeight) || DEFAULTS.webMaxHeight,
    }));
    return toast("info", "正在生成网页长截图");
  }
  return toast("error", "未知截图动作");
}

async function toggleRecord(options = {}) {
  if (recording) {
    const result = await halo.capture.record.stop();
    if (result && result.path) lastRecordingPath = result.path;
    if (result && result.stopping) {
      stopping = true;
      await updateStatus();
      return toast("info", "3 秒后停止录屏");
    }
    recording = false;
    stopping = false;
    await updateStatus();
    return toast("success", "录屏已停止，正在保存");
  }
  stopping = false;
  const result = await halo.capture.record.start({ showClicks: true, area: options.area !== false });
  recording = !!(result && result.recording);
  if (result && result.path) lastRecordingPath = result.path;
  await updateStatus();
  if (result && result.selecting) return toast("info", "选择录屏区域");
  if (result && result.permission === false) return toast("error", "录屏需要屏幕录制权限");
  if (recording) {
    return toast("info", lastRecordingPath ? "录屏将保存到 " + compactPath(lastRecordingPath) : "录屏已开始");
  }
  return toast("info", "录屏未开始");
}

async function revealLastRecording() {
  if (!lastRecordingPath) return toast("error", "还没有录屏文件");
  await halo.open({ target: path.dirname(lastRecordingPath) });
  return toast("success", "已打开录屏目录");
}

function toast(style, message) {
  return { toast: { style, message } };
}

halo.onConfigure(async (next) => {
  config = mergedConfig(next);
  await updateStatus();
});

halo.onQuery((text, ctx) => actions(text, ctx && ctx.keyword));
["area", "fullscreen", "delayed-area", "pin-clipboard", "edit-clipboard", "record-toggle", "record-fullscreen", "webpage"]
  .forEach((name) => halo.command(name, (params) => invoke(name, params || {})));
halo.command("reveal-recording", () => invoke("reveal-recording"));
halo.on("host.capture.record.finished", async (event) => {
  recording = false;
  stopping = false;
  if (event && event.path) lastRecordingPath = event.path;
  await updateStatus();
  halo.log(event && event.path ? "录屏已保存：" + compactPath(event.path) : "录屏结束但未生成文件");
});
halo.on("host.capture.record.started", async (event) => {
  recording = true;
  stopping = false;
  if (event && event.path) lastRecordingPath = event.path;
  await updateStatus();
});
halo.on("host.capture.record.cancelled", async () => {
  recording = false;
  stopping = false;
  await updateStatus();
});

halo.run();
