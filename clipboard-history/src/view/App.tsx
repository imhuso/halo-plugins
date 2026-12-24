import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type MouseEvent as ReactMouseEvent } from "react";
import type { Board, ClipboardItem } from "../shared/types";
import { useClipboardHistory } from "./hooks/useClipboardHistory";
import { useNativeDrag } from "./hooks/useNativeDrag";
import { Header } from "./components/Header";
import { Timeline } from "./components/Timeline";
import { PeekOverlay } from "./components/PeekOverlay";
import {
  ConfirmDialog,
  DateRangeDialog,
  GroupDialog,
  type ConfirmDialogState,
  type DateRangeDialogState,
  type GroupDialogState,
} from "./components/Dialogs";
import { Menus, type ContextMenuState } from "./components/Menus";

const TRAY_HEIGHT = 320;

export function App() {
  const appRef = useRef<HTMLDivElement>(null);
  const history = useClipboardHistory();
  const [menu, setMenu] = useState<ContextMenuState | null>(null);
  const [groupDialog, setGroupDialog] = useState<GroupDialogState | null>(null);
  const [confirmDialog, setConfirmDialog] = useState<ConfirmDialogState | null>(null);
  const [dateDialog, setDateDialog] = useState<DateRangeDialogState | null>(null);

  const selectedItem = history.selectedItem;
  const selectedIDs = useMemo(() => history.marked.slice(), [history.marked]);

  useEffect(() => {
    history.setSuspended(Boolean(menu || groupDialog || confirmDialog || dateDialog));
  }, [confirmDialog, dateDialog, groupDialog, history, menu]);

  const onPrepareDrag = useCallback((item: ClipboardItem, event: ReactMouseEvent<HTMLElement>) => {
    if (event.shiftKey || event.altKey || event.metaKey) return;
    // 拖动开始前先把这张卡片设为选中(蓝色边框),让用户清楚正在拖哪一张
    const index = history.items.findIndex((entry) => entry.id === item.id);
    if (index >= 0) history.setSelected(index);
    if (!(history.marked.length > 1 && history.marked.includes(item.id))) {
      history.setMarked([]);
    }
  }, [history]);

  const drag = useNativeDrag({
    allItems: history.all,
    marked: history.marked,
    appRef,
    onPrepareDrag,
  });

  // 跟随宿主明暗：把 --halo-scheme 映射成 html.scheme-light，让浅色变量(卡片/托盘/墨彩)生效。
  // 主题切换由 useClipboardHistory 的 theme.change 监听触发重渲染。
  useEffect(() => {
    const root = document.documentElement;
    const light = getComputedStyle(root).getPropertyValue("--halo-scheme").trim() === "light";
    root.classList.toggle("scheme-light", light);
  });

  useEffect(() => {
    const handler = (event: Event) => {
      const custom = event as CustomEvent<string>;
      if (custom.detail) history.setBoard(custom.detail);
    };
    window.addEventListener("clipboard-history:set-board", handler);
    return () => window.removeEventListener("clipboard-history:set-board", handler);
  }, [history]);

  useEffect(() => {
    const updateSize = (retry = 0) => {
      const timeline = document.querySelector<HTMLElement>(".timeline");
      if (!timeline) return;
      const style = getComputedStyle(timeline);
      const padV = parseFloat(style.paddingTop || "0") + parseFloat(style.paddingBottom || "0");
      const available = timeline.clientHeight - padV;
      if (available <= 1 && retry < 6) {
        requestAnimationFrame(() => updateSize(retry + 1));
        return;
      }
      const side = Math.min(480, Math.max(140, Math.round(available)));
      document.documentElement.style.setProperty("--card-size", `${side}px`);
    };
    updateSize();
    const id = requestAnimationFrame(() => updateSize());
    const onResize = () => updateSize();
    window.addEventListener("resize", onResize);
    return () => {
      cancelAnimationFrame(id);
      window.removeEventListener("resize", onResize);
    };
  }, [history.items.length, history.container, history.peek]);

  const { consumeSelectionScrollBehavior } = history;
  useLayoutEffect(() => {
    const item = history.items[history.selected];
    if (!item) return;
    const node = document.querySelector(`[data-card="${item.id}"]`);
    node?.scrollIntoView({
      block: "nearest",
      inline: "nearest",
      behavior: consumeSelectionScrollBehavior(),
    });
  }, [consumeSelectionScrollBehavior, history.items, history.selected]);

  useEffect(() => {
    const timeline = document.querySelector<HTMLElement>(".timeline");
    if (!timeline) return;
    // 竖向滚轮转横向滚动（横向滚轮/触控板由 overflow-x 原生处理）。
    // 注意：每次 items 变化都重新绑定——之前用 railRef 守卫会在 cleanup 移除后跳过重绑，导致首次加载后滚轮失效。
    const wheel = (event: WheelEvent) => {
      if (Math.abs(event.deltaY) <= Math.abs(event.deltaX)) return;
      event.preventDefault();
      timeline.scrollLeft += event.deltaY;
    };
    timeline.addEventListener("wheel", wheel, { passive: false });
    return () => timeline.removeEventListener("wheel", wheel);
  }, [history.items]);

  useEffect(() => {
    const keydown = (event: KeyboardEvent) => {
      if (menu) {
        if (event.key === "Escape") {
          event.preventDefault();
          setMenu(null);
        }
        return;
      }
      if (groupDialog || confirmDialog || dateDialog) return;
      const target = event.target as HTMLElement | null;
      const editing = target && /^(INPUT|TEXTAREA)$/.test(target.tagName);
      if (editing) return;
      const key = event.key;
      if (!history.searchOpen && key.length === 1 && key !== " " && !event.metaKey && !event.ctrlKey && !event.altKey) {
        event.preventDefault();
        history.setQuery(history.query + key);
        history.setSearchOpen(true);
        // 聚焦输入框：否则搜索框不展开、后续字符会落到 document 上被吞（只首字符生效）。
        // 展开后续输入交给原生 input，caret 置末尾。
        requestAnimationFrame(() => {
          const input = document.querySelector<HTMLInputElement>(".search-input");
          if (!input) return;
          input.focus();
          const end = input.value.length;
          input.setSelectionRange(end, end);
        });
        return;
      }
      if (key === "ArrowDown" || key === "ArrowRight") {
        event.preventDefault();
        history.move(1);
      } else if (key === "ArrowUp" || key === "ArrowLeft") {
        event.preventDefault();
        history.move(-1);
      } else if (key === "Enter") {
        event.preventDefault();
        history.activateSelection();
      } else if (key === " ") {
        event.preventDefault();
        history.togglePeek();
      } else if ((event.metaKey || event.ctrlKey) && /^[1-9]$/.test(key)) {
        event.preventDefault();
        history.quickPaste(Number(key));
      } else if ((event.metaKey || event.ctrlKey) && key.toLowerCase() === "c") {
        event.preventDefault();
        history.copy(selectedItem);
      } else if (key === "Backspace" || key === "Delete") {
        event.preventDefault();
        history.deleteSelection();
      }
    };
    document.addEventListener("keydown", keydown);
    return () => document.removeEventListener("keydown", keydown);
  }, [confirmDialog, dateDialog, groupDialog, history, menu, selectedItem]);

  useEffect(() => {
    const contextMenu = (event: MouseEvent) => {
      const target = event.target as HTMLElement | null;
      if (target && /^(INPUT|TEXTAREA)$/.test(target.tagName)) return;
      if (!event.defaultPrevented) event.preventDefault();
    };
    document.addEventListener("contextmenu", contextMenu);
    return () => document.removeEventListener("contextmenu", contextMenu);
  }, []);

  const openGroupDialog = useCallback((state: GroupDialogState) => {
    setMenu(null);
    setGroupDialog(state);
  }, []);

  const confirmRemoveBoard = useCallback((board: Board) => {
    const count = history.all.filter((item) => Array.isArray(item.boards) && item.boards.includes(board.id)).length;
    setMenu(null);
    setConfirmDialog({
      title: "删除分组",
      message: `确定删除「${board.name}」分组吗？`,
      detail: count > 0
        ? `该分组内的 ${count} 项剪贴板记录也会一并删除。`
        : "该分组内没有剪贴板记录。",
      confirmLabel: "删除",
      tone: "danger",
      onConfirm: () => history.removeBoard(board.id),
    });
  }, [history]);

  const showItemMenu = useCallback((event: ReactMouseEvent, item: ClipboardItem) => {
    event.preventDefault();
    event.stopPropagation();
    if (history.marked.length > 1 && history.marked.includes(item.id)) {
      setMenu({ type: "batch", point: { x: event.clientX, y: event.clientY } });
      return;
    }
    const index = history.items.indexOf(item);
    if (history.marked.length) {
      history.setMarked([]);
      if (index >= 0) history.setSelected(index);
    } else if (index >= 0) {
      history.setSelected(index);
    }
    setMenu({ type: "item", point: { x: event.clientX, y: event.clientY }, item });
  }, [history]);

  const showBoardMenu = useCallback((event: ReactMouseEvent, board: Board) => {
    event.preventDefault();
    event.stopPropagation();
    setMenu({ type: "board", point: { x: event.clientX, y: event.clientY }, board });
  }, []);

  const showMoreMenu = useCallback((event: ReactMouseEvent) => {
    event.preventDefault();
    event.stopPropagation();
    setMenu({ type: "more", point: { x: event.clientX, y: event.clientY } });
  }, []);

  return (
    <div id="clipboard-history-root" ref={appRef}>
      <div className={`shell ${history.container}`} tabIndex={-1}>
        <Header
          all={history.all}
          boards={history.boards}
          board={history.board}
          setBoard={history.setBoard}
          query={history.query}
          setQuery={history.setQuery}
          filters={history.filters}
          setFilters={history.setFilters}
          toggleFilter={history.toggleFilter}
          addDateRange={history.addDateRange}
          searchOpen={history.searchOpen}
          setSearchOpen={history.setSearchOpen}
          onMoreMenu={showMoreMenu}
          onBoardMenu={showBoardMenu}
          onNewBoard={() => openGroupDialog({
            title: "新建分组",
            value: "",
            color: null,
            onSubmit: (name, color) => history.createBoard(name, color),
          })}
          onDateRange={() => setDateDialog({ onSubmit: history.addDateRange })}
          move={history.move}
          activateSelected={history.activateSelection}
        />
        <Timeline
          allCount={history.all.length}
          items={history.items}
          selected={history.selected}
          marked={history.marked}
          quickSelectActive={history.quickSelectActive}
          onSelect={history.selectCard}
          onActivate={history.activate}
          onContextMenu={showItemMenu}
          onMouseDown={drag.beginCandidate}
          consumeSuppressedClick={drag.consumeSuppressedClick}
        />
        {history.peek ? (
          <PeekOverlay
            key={selectedItem?.id || "none"}
            item={selectedItem}
            onClose={() => history.setPeek(false)}
            onSave={(item, text) => history.updateItem(item, text)}
          />
        ) : null}
      </div>
      <Menus
        menu={menu}
        onClose={() => setMenu(null)}
        boards={history.boards}
        marked={selectedIDs}
        frontmostName={history.frontmost.name}
        onActivate={(item) => { setMenu(null); history.activate(item); }}
        onPastePlain={(item) => { setMenu(null); history.pastePlain(item); }}
        onCopy={(item) => { setMenu(null); history.copy(item); }}
        onCopyImage={(item) => { setMenu(null); history.copyImage(item); }}
        onPasteImage={(item) => { setMenu(null); history.pasteImage(item); }}
        onPasteImageTerminal={(item) => { setMenu(null); history.pasteImageTerminal(item); }}
        onPasteImagePath={(item) => { setMenu(null); history.pasteImagePath(item); }}
        onCopyImagePath={(item) => { setMenu(null); history.copyImagePath(item); }}
        onTranslate={(item) => { setMenu(null); history.translateItem(item); }}
        onTogglePin={(item) => { setMenu(null); history.togglePin(item); }}
        onPeek={() => { setMenu(null); history.openPeek(); }}
        onDelete={(item) => { setMenu(null); history.removeItem(item); }}
        onAssignBoard={(item, boardId, on) => { setMenu(null); history.assignBoard(item, boardId, on); }}
        onNewBoardForItem={(item) => openGroupDialog({
          title: "新建分组",
          value: "",
          color: null,
          onSubmit: (name, color) => history.createBoard(name, color, item.id),
        })}
        onBatchPaste={(ids) => { setMenu(null); history.batchPaste(ids); }}
        onBatchDelete={(ids) => { setMenu(null); history.batchDelete(ids); }}
        onBatchAssign={(ids, boardId) => { setMenu(null); history.batchAssign(ids, boardId); }}
        onBatchCreateBoard={(ids) => openGroupDialog({
          title: "新建分组",
          value: "",
          color: null,
          onSubmit: (name, color) => history.batchCreateBoard(name, color, ids),
        })}
        onRenameBoard={(board) => openGroupDialog({
          title: "重命名分组",
          value: board.name,
          color: board.color || null,
          onSubmit: (name, color) => history.renameBoard(board.id, name, color),
        })}
        onRemoveBoard={confirmRemoveBoard}
        onNewBoard={() => openGroupDialog({
          title: "新建分组",
          value: "",
          color: null,
          onSubmit: (name, color) => history.createBoard(name, color),
        })}
        onRefresh={() => { setMenu(null); history.load(); }}
      />
      {groupDialog ? <GroupDialog state={groupDialog} onClose={() => setGroupDialog(null)} /> : null}
      {confirmDialog ? <ConfirmDialog state={confirmDialog} onClose={() => setConfirmDialog(null)} /> : null}
      {dateDialog ? <DateRangeDialog state={dateDialog} onClose={() => setDateDialog(null)} /> : null}
    </div>
  );
}

export { TRAY_HEIGHT };
