import type { ClipboardItem } from "../../shared/types";
import type { CSSProperties } from "react";
import {
  cleanPreview,
  colorValue,
  hostFor,
  isCodeLike,
  itemIcon,
  itemKind,
  linePreview,
  meta,
  relativeTime,
  typeTitle,
} from "./item";

export {
  cleanPreview,
  colorValue,
  hostFor,
  isCodeLike,
  itemIcon,
  itemKind,
  linePreview,
  meta,
  relativeTime,
  typeTitle,
};

export interface IconAccent {
  hex: string;
  h: number;
}

export function iconAccent(item: ClipboardItem): IconAccent | null {
  const color = item.source && item.source.iconColor;
  if (!color) return null;
  const match = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(String(color).trim());
  if (!match) return null;
  const r = parseInt(match[1], 16) / 255;
  const g = parseInt(match[2], 16) / 255;
  const b = parseInt(match[3], 16) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const delta = max - min;
  const saturation = max <= 0 ? 0 : delta / max;
  if (saturation < 0.22 || max < 0.18) return null;
  let hue = 0;
  if (delta > 0) {
    if (max === r) hue = ((g - b) / delta) % 6;
    else if (max === g) hue = (b - r) / delta + 2;
    else hue = (r - g) / delta + 4;
    hue = Math.round(hue * 60);
    if (hue < 0) hue += 360;
  }
  return { hex: color, h: hue };
}

export function titleColor(item: ClipboardItem): CSSProperties | undefined {
  const accent = iconAccent(item);
  if (!accent) return undefined;
  const light = document.documentElement.classList.contains("scheme-light")
    || document.documentElement.dataset.haloScheme === "light";
  return {
    color: light ? `hsl(${accent.h} 58% 34%)` : `hsl(${accent.h} 62% 71%)`,
  };
}
