#!/usr/bin/env node
const halo = require("halo");
const { WakeLeases } = require("./leases.cjs");
const leases = new WakeLeases();
let manualEnabled = false;
let effectiveEnabled = false;
let queue = Promise.resolve();
let lastStatus = "";
const compatibilityMessage = "请更新并重新打开 Halo，当前宿主无法读取防休眠状态";

function serial(work) {
  const next = queue.then(work);
  queue = next.catch(() => {});
  return next;
}
function subtitle() {
  // 这一行和搜索结果只回答"我的手动开关"。其它插件经租约持有的断言归它们自己的状态行。
  return manualEnabled ? "手动保持唤醒，允许屏幕熄灭" : "手动已关闭，遵循系统休眠设置";
}
async function status() {
  const state = {
    title: "保持唤醒", value: manualEnabled ? "已开启" : "已关闭", subtitle: subtitle(),
    state: manualEnabled ? "active" : "idle", group: "系统",
    menu: [
      { title: manualEnabled ? "关闭手动防休眠" : "开启手动防休眠",
        action: "toggle", params: { enabled: !manualEnabled } },
      { title: "保持唤醒并锁屏", action: "awake-lock" },
      { title: "锁屏", action: "lock" },
    ],
  };
  const key = JSON.stringify(state);
  if (key === lastStatus) return;
  await halo.status.set(state).then(() => { lastStatus = key; })
    .catch(error => halo.warn("更新防休眠状态失败：" + error.message));
}
async function apply() {
  effectiveEnabled = (await halo.power.set({ enabled: manualEnabled || leases.active() })).enabled;
  await status();
}
function items() {
  return [
    { title: manualEnabled ? "关闭手动防休眠" : "开启手动防休眠",
      subtitle: subtitle(), kind: "action",
      action: { type: "capability", value: "actions.toggle", params: { enabled: !manualEnabled } } },
    { title: "保持唤醒并锁屏", subtitle: "开启手动防休眠后请求 macOS 原生锁屏",
      kind: "action", action: { type: "capability", value: "actions.awake-lock" } },
    { title: "锁屏", subtitle: "使用系统认证，不改变手动或自动防休眠状态",
      kind: "action", action: { type: "capability", value: "actions.lock" } },
  ];
}
async function invoke(action, params = {}) {
  try {
    if (action === "toggle" || action === "awake-lock") {
      const target = action === "awake-lock" ? true
        : typeof params.enabled === "boolean" ? params.enabled : !manualEnabled;
      // 断言成功后才提交手动偏好；自动策略单独保留，任何一方需要都不释放。
      effectiveEnabled = (await halo.power.set({ enabled: target || leases.active() })).enabled;
      manualEnabled = target;
      await status();
    }
    if (action === "lock" || action === "awake-lock") {
      await halo.system.lockScreen();
      return { items: items(), toast: { style: "success", message: "已发送系统锁屏请求" } };
    }
    const message = manualEnabled ? "手动防休眠已开启"
      : leases.active() ? "手动防休眠已关闭，其它插件仍需保持唤醒" : "防休眠已关闭";
    return { items: items(), toast: { style: "success", message } };
  } catch (error) {
    return { items: items(), toast: { style: "error", message: error.message } };
  }
}
halo.onConfigure(() => serial(apply).catch(async error => {
  halo.warn("防休眠初始化失败：" + error.message);
  await halo.status.set({ title: "保持唤醒", value: "初始化失败", subtitle: error.message,
    state: "error", group: "系统" }).catch(() => {});
}));
// 跨插件租约只操作自己的持有项，不知道调用方的规则条件。
halo.command("lease", params => serial(async () => {
  leases.update(params);
  await apply();
  return { enabled: effectiveEnabled, manual: manualEnabled, automatic: leases.active() };
}));
halo.onQuery(async text => {
  try { await halo.power.info(); }
  catch (error) { return [{ title: compatibilityMessage, subtitle: error.message, kind: "hint" }]; }
  const query = (text || "").trim().toLowerCase();
  const result = items();
  if (/^(xm|fxm|防休眠|禁止休眠|awake)$/.test(query)) return [result[0]];
  if (/^(sp|锁屏|lock)$/.test(query)) return [result[2]];
  return query ? result.filter(item => item.title.includes(query) || item.subtitle.includes(query)) : result;
});
for (const action of ["toggle", "awake-lock", "lock"]) {
  halo.command(action, params => serial(() => invoke(action, params)));
}
halo.command("state", () => serial(async () => ({
  version: 1, enabled: (await halo.power.info()).enabled,
  manual: manualEnabled, automatic: leases.active(),
})));
setInterval(() => {
  void serial(async () => {
    const wanted = manualEnabled || leases.active();
    if (wanted !== effectiveEnabled) await apply();
  }).catch(error => halo.warn("防休眠租约清理失败：" + error.message));
}, 5000);
halo.run();
