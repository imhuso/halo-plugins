import { autoUpdate, computePosition, flip, offset, shift, size, type VirtualElement } from "@floating-ui/dom";
import { type ReactNode, useLayoutEffect, useRef, useState } from "react";
import { Portal } from "./Portal";

interface FloatingLayerProps {
  point?: { x: number; y: number };
  anchor?: HTMLElement | null;
  className: string;
  children: ReactNode;
  onMouseDown?: (event: React.MouseEvent<HTMLDivElement>) => void;
  onClick?: (event: React.MouseEvent<HTMLDivElement>) => void;
  placement?: "bottom-start" | "bottom" | "right-start";
  /** 把浮层夹在可视区内（按可用空间限高/限宽）：菜单等高内容多时不被托盘窗口裁切，超出则内部滚动 */
  constrain?: boolean;
}

export function FloatingLayer({
  point,
  anchor,
  className,
  children,
  onMouseDown,
  onClick,
  placement = "bottom-start",
  constrain = false,
}: FloatingLayerProps) {
  const ref = useRef<HTMLDivElement>(null);
  const [style, setStyle] = useState<React.CSSProperties>({ left: 0, top: 0, visibility: "hidden" });

  useLayoutEffect(() => {
    const floating = ref.current;
    const reference = anchor || (point ? virtualPoint(point.x, point.y) : null);
    if (!floating || !reference) return;
    const update = () => {
      const boundary = constrain ? document.querySelector<HTMLElement>(".shell") ?? undefined : undefined;
      const overflow = boundary ? { padding: 8, boundary } : { padding: 8 };
      computePosition(reference, floating, {
        placement,
        strategy: "fixed",
        middleware: [
          offset(6),
          flip(overflow),
          ...(constrain
            ? [size({
                ...overflow,
                apply({ availableWidth, availableHeight, elements }) {
                  Object.assign(elements.floating.style, {
                    maxWidth: `${Math.max(160, availableWidth)}px`,
                    maxHeight: `${Math.max(140, availableHeight)}px`,
                  });
                },
              })]
            : []),
          shift(overflow),
        ],
      }).then(({ x, y }) => {
        setStyle({ left: Math.round(x), top: Math.round(y), visibility: "visible" });
      });
    };
    const cleanup = anchor ? autoUpdate(anchor, floating, update) : undefined;
    update();
    return () => cleanup?.();
  }, [anchor, placement, point, constrain]);

  return (
    <Portal>
      <div
        ref={ref}
        className={className}
        style={{ position: "fixed", ...style }}
        onMouseDown={onMouseDown}
        onClick={onClick}
      >
        {children}
      </div>
    </Portal>
  );
}

function virtualPoint(x: number, y: number): VirtualElement {
  return {
    getBoundingClientRect() {
      return {
        x,
        y,
        left: x,
        top: y,
        right: x,
        bottom: y,
        width: 0,
        height: 0,
      } as DOMRect;
    },
  };
}
