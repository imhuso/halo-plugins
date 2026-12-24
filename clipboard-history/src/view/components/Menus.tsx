import { useEffect, type SyntheticEvent } from "react";
import type { Board, ClipboardItem } from "../../shared/types";
import { itemKind } from "../lib/item";
import { FloatingLayer } from "./FloatingLayer";

interface ContextMenuState {
  point: { x: number; y: number };
  item?: ClipboardItem;
  board?: Board;
  type: "item" | "batch" | "board" | "more";
}

interface MenusProps {
  menu: ContextMenuState | null;
  onClose: () => void;
  boards: Board[];
  marked: string[];
  frontmostName: string;
  onActivate: (item: ClipboardItem) => void;
  onPastePlain: (item: ClipboardItem) => void;
  onCopy: (item: ClipboardItem) => void;
  onCopyImage: (item: ClipboardItem) => void;
  onPasteImage: (item: ClipboardItem) => void;
  onPasteImageTerminal: (item: ClipboardItem) => void;
  onPasteImagePath: (item: ClipboardItem) => void;
  onCopyImagePath: (item: ClipboardItem) => void;
  onTranslate: (item: ClipboardItem) => void;
  onTogglePin: (item: ClipboardItem) => void;
  onPeek: () => void;
  onDelete: (item: ClipboardItem) => void;
  onAssignBoard: (item: ClipboardItem, boardId: string, on: boolean) => void;
  onNewBoardForItem: (item: ClipboardItem) => void;
  onBatchPaste: (ids: string[]) => void;
  onBatchDelete: (ids: string[]) => void;
  onBatchAssign: (ids: string[], boardId: string) => void;
  onBatchCreateBoard: (ids: string[]) => void;
  onRenameBoard: (board: Board) => void;
  onRemoveBoard: (board: Board) => void;
  onNewBoard: () => void;
  onRefresh: () => void;
}

export function Menus(props: MenusProps) {
  const { menu, onClose } = props;
  if (!menu) return null;
  return (
    <>
      <MenuBlocker onClose={onClose} />
      <FloatingLayer point={menu.point} className="ctxmenu" constrain>
        {menu.type === "item" && menu.item ? <ItemMenu {...props} item={menu.item} /> : null}
        {menu.type === "batch" ? <BatchMenu {...props} /> : null}
        {menu.type === "board" && menu.board ? <BoardMenu {...props} board={menu.board} /> : null}
        {menu.type === "more" ? <MoreMenu {...props} /> : null}
        <CloseOnOutside onClose={onClose} />
      </FloatingLayer>
    </>
  );
}

function ItemMenu(props: MenusProps & { item: ClipboardItem }) {
  const item = props.item;
  const isImage = itemKind(item) === "image";
  const member = Array.isArray(item.boards) ? item.boards : [];
  return (
    <>
      <MenuItem label={props.frontmostName ? `粘贴到 ${props.frontmostName}` : "粘贴"} shortcut="↩" onClick={() => props.onActivate(item)} />
      {!isImage && item.rich
        ? <MenuItem label="粘贴为纯文本" onClick={() => props.onPastePlain(item)} />
        : null}
      {isImage
        ? <MenuItem label="复制图片" shortcut="⌘C" onClick={() => props.onCopyImage(item)} />
        : <MenuItem label="复制" shortcut="⌘C" onClick={() => props.onCopy(item)} />}
      {isImage ? (
        <>
          <MenuItem label="粘贴 @图片路径" onClick={() => props.onPasteImagePath(item)} />
          <MenuItem label="复制图片路径" onClick={() => props.onCopyImagePath(item)} />
          <MenuItem label="智能图片粘贴" shortcut="⌘V" onClick={() => props.onPasteImage(item)} />
          <MenuItem label="只粘贴 @图片路径" shortcut="@" onClick={() => props.onPasteImageTerminal(item)} />
        </>
      ) : (
        <MenuItem label="翻译" onClick={() => props.onTranslate(item)} />
      )}
      <MenuItem label={item.pinned ? "取消收藏" : "收藏"} shortcut={item.pinned ? "★" : "☆"} onClick={() => props.onTogglePin(item)} />
      <MenuItem label="预览" shortcut="Space" onClick={props.onPeek} />
      <Separator />
      {props.boards.map((board) => {
        const on = member.includes(board.id);
        return (
          <MenuItem
            key={board.id}
            label={`${on ? "✓ " : ""}分组：${board.name}`}
            onClick={() => props.onAssignBoard(item, board.id, !on)}
          />
        );
      })}
      <MenuItem label="新建分组并加入…" shortcut="＋" onClick={() => props.onNewBoardForItem(item)} />
      <Separator />
      <MenuItem label="删除" shortcut="⌫" tone="danger" onClick={() => props.onDelete(item)} />
    </>
  );
}

function BatchMenu(props: MenusProps) {
  const ids = props.marked.slice();
  const count = ids.length;
  return (
    <>
      <MenuItem
        label={props.frontmostName ? `粘贴 ${count} 项到 ${props.frontmostName}` : `粘贴 ${count} 项`}
        shortcut="↩"
        onClick={() => props.onBatchPaste(ids)}
      />
      <MenuItem label={`删除选中 ${count} 项`} shortcut="⌫" tone="danger" onClick={() => props.onBatchDelete(ids)} />
      <Separator />
      <div className="menu-label">加入分组（{count} 项）</div>
      {props.boards.map((board) => (
        <MenuItem key={board.id} label={board.name} onClick={() => props.onBatchAssign(ids, board.id)} />
      ))}
      <MenuItem label="新建分组并加入…" shortcut="＋" onClick={() => props.onBatchCreateBoard(ids)} />
    </>
  );
}

function BoardMenu(props: MenusProps & { board: Board }) {
  return (
    <>
      <MenuItem label="重命名…" onClick={() => props.onRenameBoard(props.board)} />
      <Separator />
      <MenuItem label="删除分组" shortcut="⌫" tone="danger" onClick={() => props.onRemoveBoard(props.board)} />
    </>
  );
}

function MoreMenu(props: MenusProps) {
  return (
    <>
      <MenuItem label="新建分组…" shortcut="＋" onClick={props.onNewBoard} />
      <MenuItem label="刷新" shortcut="↻" onClick={props.onRefresh} />
    </>
  );
}

function MenuItem({
  label,
  shortcut,
  tone,
  onClick,
}: {
  label: string;
  shortcut?: string;
  tone?: "danger";
  onClick: () => void;
}) {
  return (
    <div
      className={`menu-item ${tone || ""}`}
      onClick={(event) => {
        event.stopPropagation();
        onClick();
      }}
    >
      <span>{label}</span>
      {shortcut ? <span className="mk">{shortcut}</span> : null}
    </div>
  );
}

function Separator() {
  return <div className="menu-sep" />;
}

function MenuBlocker({ onClose }: { onClose: () => void }) {
  const block = (event: SyntheticEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
  };
  return (
    <div
      className="ctxmenu-blocker"
      onMouseDown={block}
      onMouseUp={block}
      onClick={(event) => {
        block(event);
        onClose();
      }}
      onContextMenu={(event) => {
        block(event);
        onClose();
      }}
      onWheel={block}
    />
  );
}

function CloseOnOutside({ onClose }: { onClose: () => void }) {
  useEffect(() => {
    const closeOnOutsideScroll = (event: Event) => {
      const target = event.target as HTMLElement | null;
      if (target?.closest(".ctxmenu")) return;
      onClose();
    };
    document.addEventListener("scroll", closeOnOutsideScroll, true);
    return () => {
      document.removeEventListener("scroll", closeOnOutsideScroll, true);
    };
  }, [onClose]);
  return null;
}

export type { ContextMenuState };
