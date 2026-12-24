export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Display {
  id: number;
  uuid: string;
  name: string;
  scale: number;
  isMain: boolean;
  frame: Rect;
  visibleFrame: Rect;
}

export interface WindowInfo {
  id: number;
  pid?: number;
  bundleId: string;
  appName: string;
  title: string;
  minimized?: boolean;
  hidden?: boolean;
  onScreen?: boolean;
  spaceCurrent?: boolean;
  displayId?: number;
  displayUUID?: string;
  fullscreen?: boolean;
  frame?: Rect;
  focused?: boolean;
  /** 原生标签页组（宿主标注）：同一窗口的各标签共用 */
  tabGroup?: number;
  tabSelected?: boolean;
  /** 合并后的卡片代表：组内全部标签（按宿主顺序），仅 collapseTabs 产出 */
  tabs?: WindowInfo[];
}

export interface RunningApp {
  bundleId: string;
  name?: string;
  pid?: number;
  active?: boolean;
  hidden?: boolean;
  launching?: boolean;
}

export interface WindowsSnapshot {
  windows: WindowInfo[];
  displays: Display[];
  runningApps: RunningApp[];
}

export type Segment = { single: string[]; multi: string[] };

export interface TaskbarState {
  orders: Record<string, Segment>;
  pins: string[];
  drawer: string[];
  /** 固定在抽屉里的启动器应用（不离开任务条） */
  launcher: string[];
}

export type Zone = "single" | "multi";

export interface Card {
  key: string;
  /** group：栏宽不够时把同 App 的多个窗口合成一张图标卡（windows 为组内窗口），点击弹窗口列表 */
  kind: "window" | "app" | "group";
  windows?: WindowInfo[];
  bundleId: string;
  appName: string;
  window?: WindowInfo;
  compact: boolean;
  pinned: boolean;
  zone: Zone;
  running: boolean;
  launching: boolean;
}

export interface DrawerApp {
  bundleId: string;
  appName: string;
  windows: WindowInfo[];
  running?: boolean;
}

export type BarMode = "auto" | "pointer" | "perDisplay" | "pinned";
export type Position = "bottom" | "left" | "right";
export type WindowAvoid = "overlay" | "maximized" | "all";
export type FolderView = "auto" | "fan" | "grid" | "list";

export interface PinnedFolder {
  path: string;
  view: FolderView;
}

export interface TaskbarConfig {
  mode: BarMode;
  position: Position;
  autoHide: boolean;
  autoHideDelay: number;
  height: number;
  windowAvoid: WindowAvoid;
  /** 每屏一栏时各栏列哪些窗口：display = 只列本屏，all = 全部窗口（同 Windows「所有任务栏」） */
  windowScope?: "display" | "all";
  hideOnFullscreen: boolean;
  /** 自动隐藏时指针抵边是否唤出；false = 「不唤醒」 */
  revealOnEdge: boolean;
  showTitles: boolean;
  /** 悬停卡片 / 抽屉按钮时显示名称气泡 */
  hoverTips: boolean;
  showBadges: boolean;
  messagingApps: string[];
  nthHotkeys: boolean;
  showShelf: boolean;
  shelfAutoRemove?: boolean;
  showTrash: boolean;
  pinnedFolders: PinnedFolder[];
  folderOpenApp?: string;
  pinnedDisplayUUID?: string;
}

export interface FileItem {
  path: string;
  name: string;
  exists: boolean;
  isDir?: boolean;
  size?: number;
  modified?: number;
  kind?: string;
}
