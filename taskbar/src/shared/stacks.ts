// 文件夹堆栈面板（网格 / 列表）尺寸：纯函数。扇形几何在 motion.ts（fanLayout / fanSlots / resolveStackView）。

/** 自动视图：不超过该项数用扇形，更多用网格（列表只由用户显式选择） */
export const FAN_MAX = 10;

export const SK = {
  cell: 92, cellH: 96, icon: 56, head: 32, foot: 38, pad: 8, gridMaxRows: 4, gridMinCols: 3, gridMaxCols: 6,
  listW: 288, listRow: 34, scrollbar: 8, listMaxRows: 9, fanIcon: 64, fanGap: 8, panelGap: 8, margin: 12,
} as const;

export const autoView = (count: number): "fan" | "grid" => ((count | 0) > FAN_MAX ? "grid" : "fan");

export interface PanelLayout { cols: number; rows: number; visibleRows: number; scroll: boolean; width: number; bodyH: number }

export function gridLayout(n: number): PanelLayout {
  const cols = n <= SK.gridMinCols ? Math.max(1, n) : Math.min(SK.gridMaxCols, Math.max(SK.gridMinCols, Math.ceil(Math.sqrt(n))));
  const rows = Math.max(1, Math.ceil(n / cols));
  const visibleRows = Math.min(rows, SK.gridMaxRows);
  return {
    cols, rows, visibleRows, scroll: rows > visibleRows,
    // 可滚动时为细滚动条预留宽度，否则最后一列被挤出、反而冒出横向滚动条。
    width: Math.max(220, cols * SK.cell + SK.pad * 2 + (rows > visibleRows ? SK.scrollbar : 0)), bodyH: visibleRows * SK.cellH + SK.pad * 2,
  };
}

export function listLayout(n: number): PanelLayout {
  const rows = Math.min(Math.max(1, n), SK.listMaxRows);
  return { cols: 1, rows, visibleRows: rows, scroll: n > SK.listMaxRows, width: SK.listW, bodyH: rows * SK.listRow + SK.pad * 2 };
}

export const emptyLayout: PanelLayout = { cols: 1, rows: 1, visibleRows: 1, scroll: false, width: 240, bodyH: 64 };
