// 配置归一 + 贴边栏参数：后端（edgebar.show/update）与网页共用。
import type { BarMode, Position, TaskbarConfig, WindowAvoid } from "./types";
import { normalizeFolders, panelHeight } from "./model";

export const PLUGIN = "com.imhuso.halo.taskbar";

export const MODES: BarMode[] = ["auto", "pointer", "perDisplay", "pinned"];
export const POSITIONS: Position[] = ["bottom", "left", "right"];
export const WINDOW_AVOIDS: WindowAvoid[] = ["overlay", "maximized", "all"];

export const DEFAULT_CONFIG: TaskbarConfig = {
  mode: "auto",
  position: "bottom",
  autoHide: false,
  autoHideDelay: 0.6,
  height: 54,
  windowAvoid: "maximized",
  windowScope: "display",
  hideOnFullscreen: true,
  revealOnEdge: true,
  showTitles: true,
  hoverTips: true,
  showBadges: true,
  messagingApps: ["com.tencent.xinWeChat", "com.tencent.WeWorkMac", "com.tencent.qq", "ru.keepcoder.Telegram"],
  nthHotkeys: true,
  showShelf: true,
  shelfAutoRemove: true,
  showTrash: true,
  folderOpenApp: "",
  pinnedFolders: [{ path: "~/Downloads", view: "auto" }],
  pinnedDisplayUUID: "",
};

const clamp = (v: unknown, lo: number, hi: number, d: number): number =>
  (Number.isFinite(+(v as number)) && v !== null && v !== "" ? Math.min(hi, Math.max(lo, +(v as number))) : d);

const pick = <T extends string>(v: unknown, list: readonly T[], d: T): T => (list.includes(v as T) ? (v as T) : d);

/**
 * 旧配置 avoidMaximized（布尔）迁移到 windowAvoid：显式 windowAvoid 优先；
 * 否则 avoidMaximized === false → overlay，其余（true / 未设置）→ maximized。
 */
export function migrateWindowAvoid(raw: { windowAvoid?: unknown; avoidMaximized?: unknown }): WindowAvoid {
  if (WINDOW_AVOIDS.includes(raw.windowAvoid as WindowAvoid)) return raw.windowAvoid as WindowAvoid;
  return raw.avoidMaximized === false ? "overlay" : "maximized";
}

/** 宿主下发的配置（含用户旧值）→ 完整配置。 */
export function normalizeConfig(raw: unknown): TaskbarConfig {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const bool = (k: keyof TaskbarConfig) => (typeof r[k] === "boolean" ? (r[k] as boolean) : (DEFAULT_CONFIG[k] as boolean));
  return {
    mode: pick(r.mode, MODES, "auto"),
    position: pick(r.position, POSITIONS, "bottom"),
    autoHide: bool("autoHide"),
    autoHideDelay: clamp(r.autoHideDelay, 0, 5, DEFAULT_CONFIG.autoHideDelay),
    height: Math.round(clamp(r.height, 32, 120, DEFAULT_CONFIG.height)),
    windowAvoid: migrateWindowAvoid(r),
    windowScope: r.windowScope === "all" ? "all" : "display",
    hideOnFullscreen: bool("hideOnFullscreen"),
    revealOnEdge: bool("revealOnEdge"),
    showTitles: bool("showTitles"),
    hoverTips: bool("hoverTips"),
    showBadges: bool("showBadges"),
    messagingApps: Array.isArray(r.messagingApps)
      ? [...new Set(r.messagingApps.map((item: unknown) => typeof item === "string" ? item.trim() : item && typeof item === "object" && "bundleId" in item && typeof item.bundleId === "string" ? item.bundleId.trim() : "").filter(Boolean))]
      : [...DEFAULT_CONFIG.messagingApps],
    nthHotkeys: bool("nthHotkeys"),
    showShelf: bool("showShelf"),
    shelfAutoRemove: bool("shelfAutoRemove"),
    showTrash: bool("showTrash"),
    folderOpenApp: typeof r.folderOpenApp === "string" ? r.folderOpenApp.trim() : "",
    pinnedFolders: normalizeFolders(Array.isArray(r.pinnedFolders) ? r.pinnedFolders : null),
    pinnedDisplayUUID: typeof r.pinnedDisplayUUID === "string" ? r.pinnedDisplayUUID : "",
  };
}

export interface BarParams {
  view: "bar";
  edge: Position;
  height: number;
  mode: BarMode;
  autoHide: boolean;
  autoHideDelay: number;
  revealOnEdge: boolean;
  windowAvoid: WindowAvoid;
  hideOnFullscreenTransition: boolean;
  pinnedDisplayUUID?: string;
}

/** edgebar.show / update 参数。height 为面板厚度：底边时是高，左右边时是宽。 */
export function barParams(config: TaskbarConfig, autoHide: boolean): BarParams {
  const params: BarParams = {
    view: "bar",
    edge: config.position,
    height: panelHeight(config.height),
    mode: config.mode,
    autoHide,
    autoHideDelay: config.autoHideDelay,
    revealOnEdge: config.revealOnEdge,
    windowAvoid: config.windowAvoid,
    hideOnFullscreenTransition: config.hideOnFullscreen,
  };
  // 固定屏一律按显示器 uuid 持久化（id 在重插 / 重启后会变）
  if (config.mode === "pinned" && config.pinnedDisplayUUID) params.pinnedDisplayUUID = config.pinnedDisplayUUID;
  return params;
}
