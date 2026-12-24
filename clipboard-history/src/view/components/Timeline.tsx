import clsx from "clsx";
import { useMemo, useState, type CSSProperties } from "react";
import type { ClipboardItem } from "../../shared/types";
import { Icon } from "../lib/icons";
import { dataUrl } from "../lib/resource";
import {
  cleanPreview,
  colorValue,
  hostFor,
  iconAccent,
  isCodeLike,
  itemKind,
  linePreview,
  meta,
  relativeTime,
  typeTitle,
} from "../lib/itemVisual";
import { sanitizeRich } from "../lib/richText";
import { highlightCode } from "../lib/highlight";

interface TimelineProps {
  allCount: number;
  items: ClipboardItem[];
  selected: number;
  marked: string[];
  quickSelectActive: boolean;
  onSelect: (index: number, mode?: "range" | "toggle") => void;
  onActivate: (item: ClipboardItem) => void;
  onContextMenu: (event: React.MouseEvent, item: ClipboardItem) => void;
  onMouseDown: (event: React.MouseEvent<HTMLElement>, item: ClipboardItem) => void;
  consumeSuppressedClick: () => boolean;
}

export function Timeline({
  allCount,
  items,
  selected,
  marked,
  quickSelectActive,
  onSelect,
  onActivate,
  onContextMenu,
  onMouseDown,
  consumeSuppressedClick,
}: TimelineProps) {
  if (!items.length) {
    return (
      <main className="empty">
        <div className="empty-mark"><Icon name={allCount ? "search" : "copy"} size={22} /></div>
        <div className="empty-title">{allCount ? "没有匹配记录" : "还没有剪贴板记录"}</div>
        <div className="empty-text">{allCount ? "换个关键词或分组试试" : "复制文本后会自动进入这条时间线"}</div>
      </main>
    );
  }

  return (
    <main className="timeline-wrap">
      <div className="timeline">
        {items.map((item, index) => (
          <ClipboardCard
            key={item.id}
            item={item}
            index={index}
            active={index === selected}
            marked={marked.includes(item.id)}
            quickSelectActive={quickSelectActive}
            onSelect={onSelect}
            onActivate={onActivate}
            onContextMenu={onContextMenu}
            onMouseDown={onMouseDown}
            consumeSuppressedClick={consumeSuppressedClick}
          />
        ))}
      </div>
    </main>
  );
}

interface ClipboardCardProps {
  item: ClipboardItem;
  index: number;
  active: boolean;
  marked: boolean;
  quickSelectActive: boolean;
  onSelect: (index: number, mode?: "range" | "toggle") => void;
  onActivate: (item: ClipboardItem) => void;
  onContextMenu: (event: React.MouseEvent, item: ClipboardItem) => void;
  onMouseDown: (event: React.MouseEvent<HTMLElement>, item: ClipboardItem) => void;
  consumeSuppressedClick: () => boolean;
}

function ClipboardCard({
  item,
  index,
  active,
  marked,
  quickSelectActive,
  onSelect,
  onActivate,
  onContextMenu,
  onMouseDown,
  consumeSuppressedClick,
}: ClipboardCardProps) {
  const kind = itemKind(item);
  // 来源 App 图标色相 → 标题栏纯色背景（白字）。纯灰图标无色相（accent=null）→ 标题栏保持中性。
  const accent = iconAccent(item);
  const cardStyle = accent ? ({ "--card-accent": `hsl(${accent.h} 55% 45%)` } as CSSProperties) : undefined;
  return (
    <article
      className={clsx("clip-cell", kind, active && "active", marked && "marked", accent && "tinted")}
      data-card={item.id}
      style={cardStyle}
      title={`${typeTitle(item)} · ${relativeTime(item.updatedAt)}${item.source?.name ? ` · ${item.source.name}` : ""}`}
      onClick={(event) => {
        if (consumeSuppressedClick()) {
          event.preventDefault();
          return;
        }
        if (event.shiftKey) onSelect(index, "range");
        else if (event.altKey || event.metaKey) onSelect(index, "toggle");
        else onSelect(index);
      }}
      onDoubleClick={() => onActivate(item)}
      onContextMenu={(event) => onContextMenu(event, item)}
      onMouseDown={(event) => onMouseDown(event, item)}
    >
      <div className="card">
        <div className="card-head">
          <span className="head-type">
            <span className="head-name">{typeTitle(item)}</span>
            <span className="head-time">{relativeTime(item.updatedAt)}</span>
          </span>
          <div className="head-right">
            {item.pinned ? <span className="pin" title="已收藏"><Icon name="star" fill size={13} /></span> : null}
            <SourceIcon item={item} />
          </div>
        </div>
        <div className="card-body"><PreviewContent item={item} /></div>
        <div className="card-foot">
          <span className="foot-meta">{meta(item)}</span>
          {quickSelectActive && index < 9 ? <span className="foot-ord">{index + 1}</span> : null}
        </div>
      </div>
    </article>
  );
}

function SourceIcon({ item }: { item: ClipboardItem }) {
  const source = item.source;
  const [failed, setFailed] = useState(false);
  const name = source?.name || "";
  // 有图标且未加载失败 → 显示真实 App 图标
  if (source?.iconFile && !failed) {
    return (
      <span className="source-icon" title={name}>
        <img
          className="source-img"
          src={dataUrl(source.iconFile)}
          alt=""
          onError={() => setFailed(true)}
        />
      </span>
    );
  }
  // 无图标/加载失败 → 回退到首字母色块（不再整块消失，至少标明来源）
  if (!name) return null;
  return <span className="source-icon fallback" title={name}>{name.slice(0, 1).toUpperCase()}</span>;
}

function PreviewContent({ item }: { item: ClipboardItem }) {
  const kind = itemKind(item);
  // 富文本消毒（保留行内颜色 + 推断适配底色）。按 html 记忆，避免每次卡片重渲染都重跑 DOMParser。
  const rich = useMemo(
    () => (kind !== "image" && kind !== "color" && item.html ? sanitizeRich(item.html, 1200) : null),
    [kind, item.html],
  );
  // 纯文本来源的代码（无源端富文本）用语法高亮库上色。highlightCode 自带模块缓存，useMemo 再省一层。
  const codeHTML = useMemo(
    () => (!rich && isCodeLike(item) ? highlightCode(item.id, cleanPreview(item, 520)) : ""),
    [rich, item],
  );
  if (kind === "color") {
    return <div className="color-fill" style={{ background: colorValue(item) || "#000" }} />;
  }
  if (kind === "image") {
    return <ImageThumb item={item} />;
  }
  if (kind === "link") {
    return (
      <div className="link-preview">
        <div className="link-host">{hostFor(item) || "链接"}</div>
        <div className="link-title">{cleanPreview(item, 110)}</div>
      </div>
    );
  }
  // 带配色的富文本（IDE 代码等）：渲染消毒后的 HTML，保留颜色 + 适配底色
  if (rich) {
    return <div className={`rich-preview ${rich.surface}`} dangerouslySetInnerHTML={{ __html: rich.html }} />;
  }
  if (isCodeLike(item)) {
    // 语法高亮成功用 hljs HTML（我们自己高亮的可信内容），否则回退纯等宽文本
    if (codeHTML) {
      return <pre className="code-preview hljs" dangerouslySetInnerHTML={{ __html: codeHTML }} />;
    }
    return <pre className="code-preview">{cleanPreview(item, 520)}</pre>;
  }
  // 文本/多行：保留原始换行按行渲染（复制几行就显示几行）
  return <div className="text-preview">{linePreview(item, 360)}</div>;
}

function ImageThumb({ item }: { item: ClipboardItem }) {
  // 先 thumbFile，失败回退 imageFile，再失败显示占位图标——避免只剩棋盘格让人以为"没渲染"
  const sources = [item.thumbFile, item.imageFile].filter(Boolean) as string[];
  const [stage, setStage] = useState(0);
  const src = sources[stage];
  return (
    <div className="thumb-wrap">
      {src ? (
        <img
          className="thumb"
          src={dataUrl(src)}
          alt=""
          onLoad={(event) => {
            const img = event.currentTarget;
            const wrap = img.parentElement;
            // 用「源图真实像素」(item.width/height) 判断是否天生小图——而非缩略图自身尺寸：
            // 缩略图被降到 ≤320px，window 大卡(可达480)下会误判成小图套 object-fit:none 不填满。
            // 仅当源图本身就小于展示区时才按原尺寸居中(natural)，大图一律 contain 填满。
            const sw = item.width || img.naturalWidth;
            const sh = item.height || img.naturalHeight;
            if (wrap && wrap.clientWidth > 0 && sw <= wrap.clientWidth && sh <= wrap.clientHeight) {
              img.classList.add("natural");
            } else {
              img.classList.remove("natural");
            }
          }}
          onError={() => setStage((value) => value + 1)}
        />
      ) : (
        <span className="thumb-missing"><Icon name="image" size={26} /></span>
      )}
      {item.mediaKind === "video" ? <span className="play-badge"><Icon name="play" fill size={18} /></span> : null}
    </div>
  );
}
