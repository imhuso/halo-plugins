#!/usr/bin/env node
// 专注调暗插件：高亮当前窗口、调暗背景窗口。
//
// 插件只保存业务状态、配置、热键与搜索项（"调暗"的强度区间/预设/文案都是本插件的业务语义）；
// 遮罩渲染、前台窗口追踪和辅助功能授权由通用宿主图元 halo.spotlight.* 提供，这里只把业务配置
// 映射成通用参数（intensity→opacity、dimOtherDisplays→coverage…）。
const halo = require("halo");

const DEFAULT_CONFIG = {
  autoStart: false,
  intensity: 0.45,
  padding: 4,
  updateInterval: 0.2,
  dimOtherDisplays: true,
  hotkeyEnabled: true,
  // hotkeyCombo 是 `control+option+shift+d` 这类 token，由宿主 `hotkey` 字段录制写回
  hotkeyCombo: "control+option+shift+d",
  showBanner: true,
};

let config = { ...DEFAULT_CONFIG };
let enabled = false;
let lastError = null;
let autoStartAttempted = false;
let accessibilityTrusted = false;

function clamp(value, min, max) {
  return Math.min(Math.max(Number(value), min), max);
}

function normalize(raw) {
  const cfg = { ...DEFAULT_CONFIG, ...(raw || {}) };
  cfg.autoStart = cfg.autoStart === true;
  cfg.intensity = clamp(cfg.intensity, 0.05, 0.9);
  cfg.padding = clamp(cfg.padding, 0, 120);
  cfg.updateInterval = clamp(cfg.updateInterval, 0.12, 1.5);
  cfg.dimOtherDisplays = cfg.dimOtherDisplays !== false;
  cfg.hotkeyEnabled = cfg.hotkeyEnabled !== false;
  cfg.hotkeyCombo = String(cfg.hotkeyCombo || DEFAULT_CONFIG.hotkeyCombo);
  cfg.showBanner = cfg.showBanner !== false;
  return cfg;
}

// 业务配置 → 通用聚焦遮罩参数：把"调暗"语义映射到去业务化的 spotlight 图元。
function spotlightParams() {
  return {
    opacity: config.intensity,
    padding: config.padding,
    followInterval: config.updateInterval,
    coverage: config.dimOtherDisplays ? "all" : "focusedScreen",
    color: "#000000",
    feature: "专注调暗",
  };
}

function percent() {
  return Math.round(config.intensity * 100) + "%";
}

function stateSubtitle() {
  if (lastError) return lastError;
  if (enabled) return "当前窗口保持清晰，背景窗口已调暗";
  if (!accessibilityTrusted) return "需要辅助功能授权后才能避开当前窗口";
  return "搜索「专注调暗」或用状态栏菜单开启";
}

async function refreshStatus() {
  const menu = [
    { title: enabled ? "关闭专注调暗" : "开启专注调暗", action: "toggle" },
    { title: "调暗一点", action: "set-intensity", params: { value: config.intensity + 0.05 }, disabled: config.intensity >= 0.9 },
    { title: "调亮一点", action: "set-intensity", params: { value: config.intensity - 0.05 }, disabled: config.intensity <= 0.05 },
  ];
  if (!accessibilityTrusted) {
    menu.push({ separator: true });
    menu.push({ title: "申请辅助功能授权", action: "request-access" });
  }
  await halo.status.set({
    title: "专注调暗",
    value: enabled ? percent() : "关闭",
    subtitle: stateSubtitle(),
    state: lastError ? "error" : (enabled ? "active" : "idle"),
    group: "专注",
    menu,
  }).catch((e) => halo.warn("状态栏更新失败：" + e.message));
}

async function refreshAccess() {
  const res = await halo.spotlight.info().catch(() => null);
  if (res && typeof res.accessibilityTrusted === "boolean") {
    accessibilityTrusted = res.accessibilityTrusted;
    if (accessibilityTrusted && lastError && lastError.includes("辅助功能")) {
      lastError = null;
    }
  }
  return accessibilityTrusted;
}

async function showBanner(title, subtitle = "", icon = "eye") {
  if (!config.showBanner) return;
  await halo.banner.show({ title, subtitle, icon, duration: 2 }).catch(() => {});
}

async function syncHotkey() {
  await halo.hotkey.unregister({ token: "toggle" }).catch(() => {});
  if (!config.hotkeyEnabled) return;
  const { modifiers, key } = halo.parseHotkey(config.hotkeyCombo, DEFAULT_CONFIG.hotkeyCombo);
  if (!key) return;
  await halo.hotkey.register({ token: "toggle", modifiers, key, action: "toggle" })
    .catch((e) => halo.warn("注册专注调暗热键失败：" + e.message));
}

async function enable(reason = "manual") {
  const res = await halo.spotlight.show(spotlightParams())
    .catch((e) => ({ ok: false, error: e && e.message }));
  if (res && res.ok === false) {
    enabled = false;
    accessibilityTrusted = res.accessibilityTrusted === true;
    lastError = res.error || "开启失败";
    await refreshStatus();
    return { ok: false, error: lastError };
  }
  enabled = true;
  accessibilityTrusted = res.accessibilityTrusted !== false;
  lastError = null;
  // 真正开启了才记「开启」；启动恢复(startup)无需重写，但写一次也无害
  if (reason !== "startup") await persistEnabled(true);
  await refreshStatus();
  if (reason !== "startup") await showBanner("专注调暗已开启", percent(), "eye");
  return { ok: true };
}

async function disable(reason = "manual") {
  await halo.spotlight.hide().catch(() => {});
  enabled = false;
  lastError = null;
  if (reason !== "startup") await persistEnabled(false); // 记住关闭，重启不再自动开启
  await refreshStatus();
  if (reason !== "startup") await showBanner("专注调暗已关闭", "", "eye.slash");
  return { ok: true };
}

async function toggle() {
  return enabled ? disable() : enable();
}

// 开关持久化：每插件沙箱 KV（~/.halo/storage/<plugin>/），跨重启保留用户的开关选择。
// get 返回 {value:true/false/null}；未设置过为 null → 调用方回退 config.autoStart。
async function readEnabledPref() {
  try {
    const res = await halo.storage.get({ key: "enabled" });
    const v = res && res.value;
    return v === true ? true : v === false ? false : null;
  } catch {
    return null;
  }
}

async function persistEnabled(value) {
  try {
    await halo.storage.set({ key: "enabled", value: !!value });
  } catch {
    // 持久化失败不影响运行（下次仍按 autoStart 兜底）
  }
}

async function setIntensity(value) {
  config.intensity = clamp(value, 0.05, 0.9);
  if (enabled) {
    await halo.spotlight.update(spotlightParams()).catch((e) => {
      lastError = e && e.message;
    });
  }
  await refreshStatus();
  await showBanner("调暗强度", percent(), "circle.lefthalf.filled");
  return { ok: true };
}

async function adjustIntensity(delta) {
  return setIntensity(config.intensity + delta);
}

async function requestAccess() {
  const res = await halo.spotlight.requestAccess({ feature: "专注调暗" }).catch((e) => ({ error: e && e.message }));
  if (res && typeof res.accessibilityTrusted === "boolean") {
    accessibilityTrusted = res.accessibilityTrusted;
  } else {
    await refreshAccess();
  }
  if (res && res.error) {
    lastError = res.error;
  } else if (accessibilityTrusted) {
    lastError = null;
  }
  await refreshStatus();
  return res || { ok: true };
}

async function configure(raw) {
  config = normalize(raw);
  syncHotkey();
  await refreshAccess();
  if (enabled) {
    halo.spotlight.update(spotlightParams()).catch((e) => {
      lastError = e && e.message;
      refreshStatus();
    });
  } else if (!autoStartAttempted) {
    autoStartAttempted = true;
    // 用户上次的开关持久化优先（跨重启）；首次无记录回退 config.autoStart
    const stored = await readEnabledPref();
    const wantOn = stored === null ? config.autoStart === true : stored;
    if (wantOn) enable("startup");
  }
  refreshStatus();
}

function queryItems(text, keyword) {
  const q = (text || "").trim().toLowerCase();
  if (!keyword && !q) return [];

  const items = [
    {
      title: enabled ? "关闭专注调暗" : "开启专注调暗",
      subtitle: enabled ? "移除背景调暗遮罩" : "调暗背景窗口，突出当前窗口",
      alias: "开 关 启用 停用 on off toggle",
      action: { type: "capability", value: "actions.toggle" },
      kind: "action",
    },
    {
      title: "调暗强度 " + percent(),
      subtitle: "回车切换到 45%，也可选择下面的预设",
      alias: "标准 默认 45",
      action: { type: "capability", value: "actions.set-intensity", params: { value: 0.45 } },
      kind: "action",
    },
    {
      title: "轻度调暗 30%",
      subtitle: "适合浅色界面或多窗口对照",
      alias: "轻 低 亮 30",
      action: { type: "capability", value: "actions.set-intensity", params: { value: 0.30 } },
      kind: "action",
    },
    {
      title: "标准调暗 45%",
      subtitle: "日常专注推荐强度",
      alias: "标准 默认 45",
      action: { type: "capability", value: "actions.set-intensity", params: { value: 0.45 } },
      kind: "action",
    },
    {
      title: "深度调暗 65%",
      subtitle: "减少背景窗口干扰",
      alias: "深 高 暗 65",
      action: { type: "capability", value: "actions.set-intensity", params: { value: 0.65 } },
      kind: "action",
    },
  ];
  if (!accessibilityTrusted) {
    items.push({
      title: "申请辅助功能授权",
      subtitle: "需要读取当前前台窗口位置，用来避开焦点窗口",
      alias: "授权 权限 accessibility access",
      action: { type: "capability", value: "actions.request-access" },
      kind: "action",
    });
  }

  if (!q) return items;
  return items.filter((item) => {
    return item.title.toLowerCase().includes(q)
      || item.subtitle.toLowerCase().includes(q)
      || (item.alias || "").includes(q);
  });
}

async function invoke(value) {
  if (value === "toggle") return resultToast(await toggle());
  if (value === "on") return resultToast(await enable());
  if (value === "off") return resultToast(await disable());
  if (value === "stronger") return resultToast(await adjustIntensity(0.05), "强度 " + percent());
  if (value === "weaker") return resultToast(await adjustIntensity(-0.05), "强度 " + percent());
  if (value === "request-access") {
    const res = await requestAccess();
    return resultToast(res, accessibilityTrusted ? "辅助功能已授权" : "已打开授权引导");
  }
  if (value && value.startsWith("preset:")) {
    const target = Number(value.slice("preset:".length));
    return resultToast(await setIntensity(target), "强度 " + percent());
  }
  return { items: queryItems("", true) };
}

function resultToast(res, successMessage) {
  if (res && res.ok === false) {
    return { toast: { style: "error", message: res.error || "操作失败" } };
  }
  // 回包带刷新后的列表：开关/调强度后标题（开启↔关闭、强度百分比）随状态更新，
  // 只回 toast 的话宿主不动列表，屏上停留的还是旧文案
  return {
    items: queryItems("", true),
    toast: { style: "success", message: successMessage || (enabled ? "专注调暗已开启" : "专注调暗已关闭") },
  };
}

halo.onConfigure(configure);
halo.onQuery((text, { keyword }) => queryItems(text, keyword));
halo.command("toggle", () => invoke("toggle"));
halo.command("request-access", () => invoke("request-access"));
halo.command("set-intensity", (params) => invoke("preset:" + String((params || {}).value ?? "")));

config = normalize({});
syncHotkey();
refreshAccess().then(refreshStatus);
halo.run();
