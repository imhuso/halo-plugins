// 任务栏总设置（超级菜单）：栏空白右键菜单的设置分区。所有项写 config（宿主持久化并经 configure 实时下发），
// 系统级项走宿主通用能力（dock / loginItem / launcher）。
import type { TaskbarConfig } from "../shared/types";
import type { MenuItem } from "./menu";
import { halo, run } from "./host";

export const AUTO_HIDE_DELAYS = [0.1, 0.3, 0.6, 1, 2, 3];
export const BAR_SIZES = [32, 40, 48, 54, 64, 80, 96, 120];
/** 系统 Dock 唤醒延迟档位；NO_WAKE 即「不唤醒」（Dock 实际不再弹出） */
export const DOCK_DELAYS: Array<[number, string]> = [[0, "立即"], [0.5, "0.5 秒"], [1, "1 秒"], [2, "2 秒"]];
export const NO_WAKE = 1000;
const DOCK_SETTINGS_URL = "x-apple.systempreferences:com.apple.Desktop-Settings.extension";
const LOGIN_SETTINGS_URL = "x-apple.systempreferences:com.apple.LoginItems-Settings.extension";

interface Deps {
  config: TaskbarConfig;
  /** 当前生效的自动隐藏（含 ⌥⇧⌘D 临时切换） */
  autoHide: boolean;
}

const update = (values: Partial<TaskbarConfig>) => { void run(halo().config.update({ values })); };
const seconds = (v: number) => `${v} 秒`;

function customItem(id: string, value: string, matched: boolean): MenuItem[] {
  return matched ? [] : [{ id: `${id}-custom`, label: `自定义：${value}`, checked: true, disabled: true }];
}

/** 切到常驻 / 自动隐藏：配置值已等于目标但临时切换覆盖着时，用切换动作把覆盖翻回目标。 */
function setAutoHide(config: TaskbarConfig, effective: boolean, target: boolean): void {
  if (config.autoHide !== target) update({ autoHide: target });
  else if (effective !== target) void run(halo().plugin.request("actions.toggle-autohide"));
}

async function dockItems(): Promise<MenuItem[]> {
  const dock = await halo().dock.get();
  const delay = dock.autohideDelay;
  const set = (values: { autohide?: boolean; autohideDelay?: number | null }) => { void run(halo().dock.set(values)); };
  return [
    { id: "dock-autohide", label: "自动隐藏系统 Dock", checked: dock.autohide, onSelect: () => set({ autohide: !dock.autohide }) },
    { id: "dock-delay", label: "唤醒延迟", disabled: !dock.autohide, children: [
      { id: "dock-default", label: "系统默认", checked: delay === null, onSelect: () => set({ autohideDelay: null }) },
      ...DOCK_DELAYS.map(([value, label]): MenuItem => ({ id: `dock-${value}`, label, checked: delay === value, onSelect: () => set({ autohideDelay: value }) })),
      { id: "dock-nowake", label: "不唤醒…", checked: delay !== null && delay >= NO_WAKE, children: [
        { id: "dock-nowake-confirm", label: "确认：系统 Dock 将不再弹出", danger: true, onSelect: () => set({ autohideDelay: NO_WAKE }) },
      ] },
      ...customItem("dock", seconds(delay ?? 0), delay === null || delay >= NO_WAKE || DOCK_DELAYS.some(([value]) => delay === value)),
    ] },
    { id: "sep", separator: true },
    { id: "dock-restore", label: "还原任务栏改过的 Dock 设置", onSelect: () => { void run(halo().dock.restore()); } },
    { id: "dock-settings", label: "打开系统 Dock 设置…", onSelect: () => { void run(halo().open({ target: DOCK_SETTINGS_URL })); } },
  ];
}

async function loginItems(): Promise<MenuItem[]> {
  const state = await halo().loginItem.get();
  const unsupported = state.status === "notFound";
  const set = async (enabled: boolean) => {
    // run 同时处理 rejected Promise 与宿主 {ok:false,error}，将失败原因交给菜单通用 toast。
    const result = await run(halo().loginItem.set({ enabled }));
    if (result?.ok && result.status === "requiresApproval") {
      await run(halo().open({ target: LOGIN_SETTINGS_URL }));
    }
  };
  return [
    { id: "login-on", label: state.status === "requiresApproval" ? "开启（前往系统设置允许）" : "开启", checked: state.enabled, disabled: unsupported, onSelect: () => state.status === "requiresApproval" ? run(halo().open({ target: LOGIN_SETTINGS_URL })).then(() => {}) : set(true) },
    { id: "login-off", label: "关闭", checked: !state.enabled, disabled: unsupported, onSelect: () => set(false) },
    ...(unsupported ? [{ id: "login-note", label: "当前运行方式不支持，请使用安装版 Halo", disabled: true }] : []),
  ];
}

export function superMenu({ config, autoHide }: Deps): MenuItem[] {
  return [
    { id: "visibility", label: "显隐方式", children: [
      { id: "pinned", label: "常驻", checked: !autoHide, onSelect: () => setAutoHide(config, autoHide, false) },
      { id: "autohide", label: "自动隐藏", checked: autoHide, onSelect: () => setAutoHide(config, autoHide, true) },
      { id: "sep", separator: true },
      { id: "reveal", label: "抵边唤出", checked: config.revealOnEdge, onSelect: () => update({ revealOnEdge: !config.revealOnEdge }) },
      { id: "delay", label: "唤出延迟", disabled: !config.revealOnEdge, children: [
        ...AUTO_HIDE_DELAYS.map((value): MenuItem => ({ id: `delay-${value}`, label: seconds(value), checked: config.autoHideDelay === value, onSelect: () => update({ autoHideDelay: value }) })),
        ...customItem("delay", seconds(config.autoHideDelay), AUTO_HIDE_DELAYS.includes(config.autoHideDelay)),
      ] },
    ] },
    { id: "size", label: "栏尺寸", children: [
      ...BAR_SIZES.map((height): MenuItem => ({ id: `size-${height}`, label: height === 54 ? `${height}（同系统 Dock）` : String(height), checked: config.height === height, onSelect: () => update({ height }) })),
      ...customItem("size", String(config.height), BAR_SIZES.includes(config.height)),
    ] },
    { id: "show", label: "显示", children: [
      { id: "titles", label: "窗口标题", checked: config.showTitles, onSelect: () => update({ showTitles: !config.showTitles }) },
      { id: "tips", label: "悬停显示名称", checked: config.hoverTips, onSelect: () => update({ hoverTips: !config.hoverTips }) },
      { id: "badges", label: "未读角标", checked: config.showBadges, onSelect: () => update({ showBadges: !config.showBadges }) },
      { id: "shelf", label: "中转站", checked: config.showShelf, onSelect: () => update({ showShelf: !config.showShelf }) },
      { id: "trash", label: "废纸篓", checked: config.showTrash, onSelect: () => update({ showTrash: !config.showTrash }) },
    ] },
    { id: "system-dock", label: "系统 Dock", loadChildren: dockItems },
    { id: "login", label: "登录时启动 Halo", loadChildren: loginItems },
    { id: "sep-settings", separator: true },
    { id: "settings", label: "任务栏设置…", onSelect: () => { void run(halo().launcher.openSettings()); } },
  ];
}
