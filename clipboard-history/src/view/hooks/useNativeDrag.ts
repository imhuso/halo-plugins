import { useCallback, useLayoutEffect, useRef, type MouseEvent as ReactMouseEvent, type RefObject } from "react";
import type { ClipboardItem } from "../../shared/types";
import { cleanPreview, colorValue, itemKind } from "../lib/item";

const halo = window.halo;
const DRAG_ARM_DISTANCE = 6;
const DRAG_GHOST_EDGE_GAP = 8;
const DRAG_COMPACT_SCALE = 0.75;

interface DragCandidate {
  item: ClipboardItem;
  x: number;
  y: number;
  started: boolean;
  armed: boolean;
  cell: HTMLElement;   // .clip-cell（article，满高）——拖拽态 class 挂这里
  card: HTMLElement;   // .card（正方形可视卡）——副本克隆、缩放中心、出卡判定都以它为准
  rect: DOMRect;       // 正方形卡的矩形（非满高 cell），让出卡后的缩放与视觉一致
  offsetX: number;
  offsetY: number;
  ghost: HTMLElement | null;
  compact: boolean;
}

interface NativeDragParams {
  texts: string[];
  files: string[];
  count: number;
  imageDataURL: string;
  location: { x: number; y: number };
  previewRect: { x: number; y: number; width: number; height: number };
  hideSourceRect?: { x: number; y: number; width: number; height: number };
  cursorOffset: { x: number; y: number };
  compactScale: number;
  previewSize: number;
}

interface NativeDragOptions {
  allItems: ClipboardItem[];
  marked: string[];
  appRef: RefObject<HTMLElement>;
  onPrepareDrag: (item: ClipboardItem, event: ReactMouseEvent<HTMLElement>) => void;
}

export function useNativeDrag({ allItems, marked, appRef, onPrepareDrag }: NativeDragOptions) {
  const candidateRef = useRef<DragCandidate | null>(null);
  const suppressClickRef = useRef(false);
  const mouseMoveRef = useRef<(event: MouseEvent) => void>(() => {});
  const mouseUpRef = useRef<(event: MouseEvent) => void>(() => {});
  const mouseLeaveRef = useRef<(event: MouseEvent) => void>(() => {});
  const onDocumentMouseMove = useCallback((event: MouseEvent) => mouseMoveRef.current(event), []);
  const onDocumentMouseUp = useCallback((event: MouseEvent) => mouseUpRef.current(event), []);
  const onAppMouseLeave = useCallback((event: MouseEvent) => mouseLeaveRef.current(event), []);

  const currentUIRect = useCallback(() => {
    const app = appRef.current;
    if (!app) return null;
    const shell = app.querySelector<HTMLElement>(".shell");
    return (shell ?? app).getBoundingClientRect();
  }, [appRef]);

  const clearDragCandidate = useCallback((cancelNative = true) => {
    const candidate = candidateRef.current;
    document.removeEventListener("mousemove", onDocumentMouseMove, true);
    document.removeEventListener("mouseup", onDocumentMouseUp, true);
    appRef.current?.removeEventListener("mouseleave", onAppMouseLeave, true);
    candidate?.cell.classList.remove("drag-preparing", "drag-exporting");
    candidate?.ghost?.remove();
    candidateRef.current = null;
    if (cancelNative) {
      halo.drag.cancel().catch(() => {});
    }
  }, [appRef, onAppMouseLeave, onDocumentMouseMove, onDocumentMouseUp]);

  const isPointerOutsideCard = useCallback((event: MouseEvent) => {
    const candidate = candidateRef.current;
    if (!candidate) return false;
    return isPointerOutsideRect(event, candidate.rect);
  }, []);

  const ensureDragGhost = useCallback(() => {
    const candidate = candidateRef.current;
    if (!candidate || candidate.ghost) return;
    const { width, height } = candidate.rect;
    const dragCount = marked.length > 1 && marked.includes(candidate.item.id) ? marked.length : 1;

    const cloneCard = () => {
      // 克隆整个 .clip-cell（保留 .clip-cell.<kind> 上下文，让图片/颜色卡的专属样式生效），
      // 但尺寸压到正方形卡（cell 原本满高，会拖出一条空白）。
      const node = candidate.cell.cloneNode(true) as HTMLElement;
      node.removeAttribute("data-card");
      node.classList.remove("active", "marked", "drag-preparing", "drag-exporting");
      node.classList.add("drag-snapshot-source");
      node.style.width = `${width}px`;
      node.style.height = `${height}px`;
      return node;
    };

    let ghost: HTMLElement;
    if (dragCount > 1) {
      // 多选：扑克牌扇形堆叠——后两张克隆卡绕底部旋转「探」出，前张正放压顶 + 数量徽标。
      ghost = document.createElement("div");
      ghost.className = "drag-floating-copy drag-fan";
      ghost.style.width = `${width}px`;
      ghost.style.height = `${height}px`;
      const backs = Math.min(dragCount - 1, 2);
      for (let i = backs; i >= 1; i -= 1) {
        const back = cloneCard();
        back.classList.add("fan-card", `fan-back-${i}`);
        ghost.appendChild(back);
      }
      const front = cloneCard();
      front.classList.add("fan-card", "fan-front");
      ghost.appendChild(front);
    } else {
      ghost = cloneCard();
      ghost.classList.add("drag-floating-copy");
    }
    ghost.style.setProperty("--drag-scale", "1");
    document.body.appendChild(ghost);
    candidate.ghost = ghost;
  }, [marked]);

  const updateDragGhost = useCallback((event: MouseEvent) => {
    const candidate = candidateRef.current;
    if (!candidate?.ghost) return;
    const compact = isPointerOutsideCard(event);
    const scale = compact ? DRAG_COMPACT_SCALE : 1;
    const x = compact ? event.clientX - candidate.rect.width / 2 : event.clientX - candidate.offsetX;
    const y = compact ? event.clientY - candidate.rect.height / 2 : event.clientY - candidate.offsetY;
    const point = clampDragGhostPoint({ x, y }, candidate.rect, scale, currentUIRect());
    candidate.ghost.style.left = `${point.x}px`;
    candidate.ghost.style.top = `${point.y}px`;
    candidate.ghost.style.setProperty("--drag-scale", String(scale));
    candidate.ghost.classList.toggle("compact", compact);
    candidate.compact = compact;
  }, [currentUIRect, isPointerOutsideCard]);

  const nativeDragParams = useCallback((candidate: DragCandidate, event: MouseEvent): NativeDragParams => {
    const item = candidate.item;
    const previewSize = candidate.rect.width;
    const uiRect = currentUIRect();
    const ids = marked.length > 1 && marked.includes(item.id) ? marked.slice() : [item.id];
    const list = ids.map((id) => allItems.find((entry) => entry.id === id)).filter((entry): entry is ClipboardItem => Boolean(entry));
    const texts: string[] = [];
    const files: string[] = [];
    for (const entry of list) {
      if (itemKind(entry) === "image") {
        if (entry.imagePath) files.push(entry.imagePath);
      } else if (entry.text) {
        texts.push(entry.text);
      }
    }
    return {
      texts,
      files,
      count: list.length,
      imageDataURL: dragPreviewDataURL(item, list.length),
      location: { x: event.clientX, y: event.clientY },
      previewRect: {
        x: candidate.rect.left,
        y: candidate.rect.top,
        width: candidate.rect.width,
        height: candidate.rect.height,
      },
      hideSourceRect: uiRect
        ? {
            x: uiRect.left,
            y: uiRect.top,
            width: uiRect.width,
            height: uiRect.height,
          }
        : undefined,
      cursorOffset: {
        x: candidate.offsetX,
        y: candidate.offsetY,
      },
      compactScale: DRAG_COMPACT_SCALE,
      // 卡片屏上边长 → 宿主据此生成清晰预览底图（不再是固定小图）
      previewSize,
    };
  }, [allItems, currentUIRect, marked]);

  const prepareNativeDrag = useCallback((candidate: DragCandidate, event: MouseEvent) => {
    halo.drag.prepare(nativeDragParams(candidate, event)).catch((error: unknown) => {
      halo.toast("error", `拖拽失败：${error}`).catch(() => {});
    });
  }, [nativeDragParams]);

  function onCardMouseMove(event: MouseEvent) {
    const candidate = candidateRef.current;
    if (!candidate || candidate.started) return;
    const dx = event.clientX - candidate.x;
    const dy = event.clientY - candidate.y;
    if (Math.hypot(dx, dy) < DRAG_ARM_DISTANCE) return;
    event.preventDefault();
    candidate.armed = true;
    candidate.cell.classList.add("drag-preparing");
    ensureDragGhost();
    updateDragGhost(event);
  }

  function onAppDragMouseLeave(event: MouseEvent) {
    const candidate = candidateRef.current;
    if (!candidate || candidate.started) return;
    const dx = event.clientX - candidate.x;
    const dy = event.clientY - candidate.y;
    if (!candidate.armed && Math.hypot(dx, dy) < DRAG_ARM_DISTANCE) return;
    event.preventDefault();
    candidate.armed = true;
    candidate.cell.classList.add("drag-preparing");
    ensureDragGhost();
    updateDragGhost(event);
  }

  function onCardMouseUp(event: MouseEvent) {
    const candidate = candidateRef.current;
    if (candidate && candidate.armed) {
      event.preventDefault();
      suppressClickRef.current = true;
      setTimeout(() => {
        suppressClickRef.current = false;
      }, 250);
    }
    if (!candidate || !candidate.started) clearDragCandidate();
  }

  useLayoutEffect(() => {
    mouseMoveRef.current = onCardMouseMove;
    mouseUpRef.current = onCardMouseUp;
    mouseLeaveRef.current = onAppDragMouseLeave;
  });

  const beginCandidate = useCallback((event: ReactMouseEvent<HTMLElement>, item: ClipboardItem) => {
    if (event.button !== 0) return;
    clearDragCandidate(false);
    onPrepareDrag(item, event);
    const cell = event.currentTarget;
    // 副本/缩放/出卡判定以正方形 .card 为准（cell 满高，下方空白会让「出卡缩 50%」失灵）
    const card = cell.querySelector<HTMLElement>(".card") ?? cell;
    const rect = card.getBoundingClientRect();
    candidateRef.current = {
      item,
      x: event.clientX,
      y: event.clientY,
      started: false,
      armed: false,
      cell,
      card,
      rect,
      offsetX: event.clientX - rect.left,
      offsetY: event.clientY - rect.top,
      ghost: null,
      compact: false,
    };
    prepareNativeDrag(candidateRef.current, event.nativeEvent);
    document.addEventListener("mousemove", onDocumentMouseMove, true);
    document.addEventListener("mouseup", onDocumentMouseUp, true);
    appRef.current?.addEventListener("mouseleave", onAppMouseLeave, true);
  }, [appRef, clearDragCandidate, onAppMouseLeave, onDocumentMouseMove, onDocumentMouseUp, onPrepareDrag, prepareNativeDrag]);

  useLayoutEffect(() => {
    const offStart = halo.on("drag.start", () => {
      const candidate = candidateRef.current;
      if (!candidate) return;
      candidate.started = true;
      suppressClickRef.current = true;
      candidate.cell.classList.add("drag-exporting");
      candidate.ghost?.remove();
      candidate.ghost = null;
      document.removeEventListener("mousemove", onDocumentMouseMove, true);
      document.removeEventListener("mouseup", onDocumentMouseUp, true);
      appRef.current?.removeEventListener("mouseleave", onAppMouseLeave, true);
    });
    const offEnd = halo.on("drag.end", () => {
      clearDragCandidate(false);
      window.setTimeout(() => {
        suppressClickRef.current = false;
      }, 250);
    });
    return () => {
      offStart();
      offEnd();
    };
  }, [appRef, clearDragCandidate, onAppMouseLeave, onDocumentMouseMove, onDocumentMouseUp]);

  const consumeSuppressedClick = useCallback(() => {
    if (!suppressClickRef.current) return false;
    suppressClickRef.current = false;
    return true;
  }, []);

  return { beginCandidate, consumeSuppressedClick };
}

function isPointerOutsideRect(event: MouseEvent, rect: DOMRect, margin = 0): boolean {
  return event.clientX < rect.left - margin
    || event.clientX > rect.right + margin
    || event.clientY < rect.top - margin
    || event.clientY > rect.bottom + margin;
}

function clampDragGhostPoint(
  point: { x: number; y: number },
  cardRect: DOMRect,
  scale: number,
  uiRect: DOMRect | null,
): { x: number; y: number } {
  if (!uiRect) return point;
  const visualWidth = cardRect.width * scale;
  const visualHeight = cardRect.height * scale;
  const transformInsetX = (cardRect.width - visualWidth) / 2;
  const transformInsetY = (cardRect.height - visualHeight) / 2;
  const minX = uiRect.left + DRAG_GHOST_EDGE_GAP - transformInsetX;
  const maxX = uiRect.right - DRAG_GHOST_EDGE_GAP - visualWidth - transformInsetX;
  const minY = uiRect.top + DRAG_GHOST_EDGE_GAP - transformInsetY;
  const maxY = uiRect.bottom - DRAG_GHOST_EDGE_GAP - visualHeight - transformInsetY;
  return {
    x: clamp(point.x, minX, maxX),
    y: clamp(point.y, minY, maxY),
  };
}

function clamp(value: number, min: number, max: number): number {
  if (max < min) return (min + max) / 2;
  return Math.min(Math.max(value, min), max);
}

function dragPreviewDataURL(item: ClipboardItem, count: number): string {
  const size = 112;
  // 3× 背板：原生拖拽图会放大到约 1/2 卡片显示，高分辨率底图保证放大后依旧清晰（修「拖出去糊/小」）
  const ratio = 3;
  const canvas = document.createElement("canvas");
  canvas.width = size * ratio;
  canvas.height = size * ratio;
  const ctx = canvas.getContext("2d");
  if (!ctx) return "";
  ctx.scale(ratio, ratio);
  ctx.clearRect(0, 0, size, size);

  // 多选：先在主卡后面画扇形「探」出的背卡，营造扑克牌堆叠观感。
  if (count > 1) {
    const backs = Math.min(count - 1, 2);
    const angles = [-9, 9];
    for (let i = backs - 1; i >= 0; i -= 1) {
      ctx.save();
      ctx.translate(56, 92);
      ctx.rotate((angles[i] * Math.PI) / 180);
      ctx.translate(-56, -92);
      ctx.globalAlpha = 0.5;
      roundedRect(ctx, 8, 8, 96, 96, 13);
      ctx.fillStyle = "rgba(24, 27, 31, 0.94)";
      ctx.fill();
      ctx.restore();
    }
  }

  ctx.globalAlpha = 0.74;
  roundedRect(ctx, 8, 8, 96, 96, 13);
  ctx.fillStyle = "rgba(24, 27, 31, 0.94)";
  ctx.fill();

  if (itemKind(item) === "color") {
    ctx.fillStyle = colorValue(item) || "#444";
    roundedRect(ctx, 14, 14, 84, 84, 10);
    ctx.fill();
  } else if (itemKind(item) === "image") {
    const img = document.querySelector<HTMLImageElement>(`[data-card="${item.id}"] img.thumb`);
    if (img && img.complete && img.naturalWidth) {
      coverImage(ctx, img, 14, 14, 84, 84);
    } else {
      drawIconPreview(ctx, "IMG");
    }
  } else {
    drawTextPreview(ctx, cleanPreview(item, 64));
  }

  return canvas.toDataURL("image/png");
}

function roundedRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function coverImage(ctx: CanvasRenderingContext2D, img: HTMLImageElement, x: number, y: number, w: number, h: number): void {
  const scale = Math.max(w / img.naturalWidth, h / img.naturalHeight);
  const sw = w / scale;
  const sh = h / scale;
  const sx = (img.naturalWidth - sw) / 2;
  const sy = (img.naturalHeight - sh) / 2;
  roundedRect(ctx, x, y, w, h, 10);
  ctx.save();
  ctx.clip();
  ctx.drawImage(img, sx, sy, sw, sh, x, y, w, h);
  ctx.restore();
}

function drawTextPreview(ctx: CanvasRenderingContext2D, text: string): void {
  ctx.fillStyle = "rgba(255,255,255,0.9)";
  ctx.font = "600 12px -apple-system, BlinkMacSystemFont, sans-serif";
  ctx.textAlign = "left";
  ctx.textBaseline = "top";
  const words = String(text || "文本").split(/\s+/);
  let line = "";
  let y = 24;
  for (const word of words) {
    const next = line ? `${line} ${word}` : word;
    if (ctx.measureText(next).width > 80 && line) {
      ctx.fillText(line, 22, y);
      y += 17;
      line = word;
      if (y > 86) break;
    } else {
      line = next;
    }
  }
  if (line && y <= 86) ctx.fillText(line, 22, y);
}

function drawIconPreview(ctx: CanvasRenderingContext2D, label: string): void {
  ctx.fillStyle = "rgba(255,255,255,0.16)";
  roundedRect(ctx, 30, 32, 68, 58, 10);
  ctx.fill();
  ctx.fillStyle = "rgba(255,255,255,0.82)";
  ctx.font = "700 15px -apple-system, BlinkMacSystemFont, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(label, 64, 61);
}
