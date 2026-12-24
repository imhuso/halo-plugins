export type ItemKind =
  | "text"
  | "multiline"
  | "link"
  | "json"
  | "code"
  | "email"
  | "image"
  | "color";

export interface SourceApp {
  name?: string;
  bundleId?: string;
  iconFile?: string | null;
  iconColor?: string | null;
}

export interface Board {
  id: string;
  name: string;
  color?: string | null;
  fixed?: boolean;
}

export interface ClipboardItem {
  id: string;
  hash: string;
  text: string;
  title: string;
  preview: string;
  kind: ItemKind;
  types: string[];
  charCount: number;
  lineCount: number;
  source: SourceApp | null;
  boards: string[];
  /** 富文本往返：rtf(base64) 仅后端持有供粘贴到 Word 等；html 供 UI 渲染颜色；rich 为下发 UI 的「有富文本」标志 */
  rtf?: string | null;
  html?: string | null;
  rich?: boolean;
  thumbFile?: string | null;
  imageFile?: string | null;
  imagePath?: string | null;
  mediaKind?: string | null;
  filePath?: string | null;
  width?: number | null;
  height?: number | null;
  createdAt: string;
  updatedAt: string;
  lastUsedAt: string | null;
  useCount: number;
  pinned: boolean;
  truncated?: boolean;
}

export interface ClipboardConfig {
  maxItems: number;
  maxTextLength: number;
  pollInterval: number;
  preserveClipboardOnPaste: boolean;
  hotkeyEnabled: boolean;
  hotkeyCombo: string;
  hotkeyKey?: string;
  hotkeyModifiers?: string;
}

export interface PublicState {
  items: ClipboardItem[];
  boards: Board[];
  selectedIDs: string[];
  config: Pick<ClipboardConfig, "maxItems" | "preserveClipboardOnPaste" | "hotkeyEnabled">;
}

export type FilterDim = "type" | "app" | "date" | "board";

export interface FilterToken {
  dim: FilterDim;
  value: string;
  label: string;
}

export interface Suggestion extends FilterToken {
  dimLabel: string;
  icon: string;
  iconFile?: string | null;
}

export type ContainerKind = "panel" | "window";

