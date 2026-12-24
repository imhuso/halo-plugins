import { useEffect, useMemo, useRef, useState } from "react";
import type { ClipboardItem } from "../../shared/types";
import { Icon } from "../lib/icons";
import { isCodeLike, itemIcon, itemKind, meta, relativeTime, typeTitle } from "../lib/item";
import { dataUrl } from "../lib/resource";
import { sanitizeRich } from "../lib/richText";
import { highlightCode } from "../lib/highlight";

interface PeekOverlayProps {
  item: ClipboardItem | null;
  onClose: () => void;
  onSave: (item: ClipboardItem, text: string) => void;
}

export function PeekOverlay({ item, onClose, onSave }: PeekOverlayProps) {
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const [text, setText] = useState(() => item?.text || "");
  const [editing, setEditing] = useState(false);
  const isImage = item ? itemKind(item) === "image" : false;
  // 只读彩色视图：源端富文本(带颜色) 优先，其次纯文本代码用语法高亮库上色；都默认只读、可切到纯文本编辑。
  const rich = useMemo(
    () => (item && !isImage && item.html ? sanitizeRich(item.html, 8000) : null),
    [item, isImage],
  );
  const codeHTML = useMemo(
    () => (item && !isImage && !rich && isCodeLike(item) ? highlightCode(item.id, item.text || "") : ""),
    [item, isImage, rich],
  );
  // 只读彩色视图（富文本/高亮代码）。memo 化保持引用稳定，避免聚焦 effect 每次渲染都重跑。
  const readonly = useMemo(
    () => (rich
      ? { html: rich.html, className: `peek-rich ${rich.surface}` }
      : codeHTML
        ? { html: codeHTML, className: "peek-code hljs" }
        : null),
    [rich, codeHTML],
  );

  // 进入纯文本编辑态时聚焦输入框（PeekOverlay 由 App 用 key=item.id 重挂，text/editing 靠惰性初值复位）。
  useEffect(() => {
    if (item && !isImage && (!readonly || editing)) textareaRef.current?.focus();
  }, [item, isImage, readonly, editing]);

  if (!item) return null;
  const metaText = meta(item);
  const showReadonly = Boolean(readonly) && !editing;

  return (
    <div className="peek" onClick={onClose}>
      <section className="peek-panel" onClick={(event) => event.stopPropagation()}>
        <header className="peek-head">
          <div className={`kind ${itemKind(item)}`}><Icon name={itemIcon(item)} size={18} /></div>
          <div className="peek-title">
            <strong>{typeTitle(item)}</strong>
            <span>{metaText ? `${metaText} · ` : ""}{relativeTime(item.updatedAt)}</span>
          </div>
          {!isImage && readonly && !editing
            ? <IconButton label="编辑纯文本" name="type" onClick={() => setEditing(true)} />
            : null}
          {!isImage && (!readonly || editing)
            ? <IconButton label="保存（⌘↵）" name="check" onClick={() => onSave(item, text)} />
            : null}
          <IconButton label="关闭" name="x" onClick={onClose} />
        </header>
        {isImage ? (
          <div className="peek-image">
            <img src={dataUrl(item.imageFile || item.thumbFile)} alt="" />
          </div>
        ) : showReadonly && readonly ? (
          <div
            className={`peek-content ${readonly.className}`}
            dangerouslySetInnerHTML={{ __html: readonly.html }}
          />
        ) : (
          <textarea
            ref={textareaRef}
            className={`peek-content peek-edit ${isCodeLike(item) ? "mono" : ""}`}
            spellCheck={false}
            value={text}
            onChange={(event) => setText(event.target.value)}
            onKeyDown={(event) => {
              if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
                event.preventDefault();
                onSave(item, text);
              } else if (event.key === "Escape") {
                event.preventDefault();
                onClose();
              }
            }}
          />
        )}
      </section>
    </div>
  );
}

function IconButton({
  label,
  name,
  onClick,
}: {
  label: string;
  name: string;
  onClick: () => void;
}) {
  return (
    <button className="icon-btn" title={label} onClick={onClick}>
      <Icon name={name} />
    </button>
  );
}
