import { type Dispatch, type MouseEvent as ReactMouseEvent, type ReactNode, type SetStateAction, useEffect, useRef, useState } from "react";
import type { Board, FilterToken, Suggestion, ClipboardItem } from "../../shared/types";
import { GROUP_COLORS, DATE_BUCKETS } from "../../shared/constants";
import { Icon } from "../lib/icons";
import {
  boardDotColor,
  computeSuggest,
  consumeLastToken,
  distinctApps,
  distinctTypes,
  tokenIcon,
  typeIcon,
  typeLabel,
} from "../lib/item";
import { FloatingLayer } from "./FloatingLayer";
import { dataUrl } from "../lib/resource";

interface HeaderProps {
  all: ClipboardItem[];
  boards: Board[];
  board: string;
  setBoard: (board: string) => void;
  query: string;
  setQuery: (query: string) => void;
  filters: FilterToken[];
  setFilters: Dispatch<SetStateAction<FilterToken[]>>;
  toggleFilter: (dim: FilterToken["dim"], value: string, label: string) => void;
  addDateRange: (from: string, to: string) => void;
  searchOpen: boolean;
  setSearchOpen: (open: boolean) => void;
  onMoreMenu: (event: ReactMouseEvent) => void;
  onBoardMenu: (event: ReactMouseEvent, board: Board) => void;
  onNewBoard: () => void;
  onDateRange: () => void;
  move: (delta: number) => void;
  activateSelected: () => void;
}

export function Header({
  all,
  boards,
  board,
  setBoard,
  query,
  setQuery,
  filters,
  setFilters,
  toggleFilter,
  searchOpen,
  setSearchOpen,
  onMoreMenu,
  onBoardMenu,
  onNewBoard,
  onDateRange,
  move,
  activateSelected,
}: HeaderProps) {
  // 内置只有「剪贴板」（用时钟图标，无色点）；收藏不再占头部 chip，置顶项已在列表里靠前排（对齐 Paste）
  const builtin: Board[] = [
    { id: "clipboard", name: "剪贴板", fixed: true },
  ];
  const chips = builtin.concat(boards.map((entry) => ({ ...entry, color: entry.color || boardDotColor(entry) })));

  return (
    <header className="top">
      <div className="top-center">
        <SearchBox
          all={all}
          boards={boards}
          query={query}
          setQuery={setQuery}
          filters={filters}
          setFilters={setFilters}
          toggleFilter={toggleFilter}
          searchOpen={searchOpen}
          setSearchOpen={setSearchOpen}
          onDateRange={onDateRange}
          move={move}
          activateSelected={activateSelected}
        />
        <FilterTokens filters={filters} setFilters={setFilters} />
        <nav className="boards" aria-label="分组">
          {chips.map((entry) => (
            <button
              key={entry.id}
              className={`chip ${board === entry.id ? "active" : ""}`}
              title={entry.fixed ? entry.name : `${entry.name}（右键可重命名/删除）`}
              onClick={() => setBoard(entry.id)}
              onContextMenu={entry.fixed ? undefined : (event) => onBoardMenu(event, entry)}
            >
              {entry.id === "clipboard"
                ? <span className="chip-ico"><Icon name="history" size={15} /></span>
                : <span className="chip-dot" style={{ background: entry.color || boardDotColor(entry) }} />}
              <span className="chip-name">{entry.name}</span>
            </button>
          ))}
          <button className="chip chip-add" title="新建分组" onClick={onNewBoard}>
            <Icon name="plus" size={14} />
          </button>
        </nav>
      </div>
      <div className="top-actions">
        <button className="icon-btn ghost" title="更多" onClick={onMoreMenu}>
          <Icon name="ellipsis" size={22} />
        </button>
      </div>
    </header>
  );
}

function SearchBox({
  all,
  boards,
  query,
  setQuery,
  filters,
  setFilters,
  toggleFilter,
  searchOpen,
  setSearchOpen,
  onDateRange,
  move,
  activateSelected,
}: Pick<HeaderProps,
  "all" | "boards" | "query" | "setQuery" | "filters" | "setFilters" | "toggleFilter"
  | "searchOpen" | "setSearchOpen" | "onDateRange" | "move" | "activateSelected"
>) {
  const suggestions = computeSuggest(query, all, boards, filters);
  const suggestOpen = searchOpen && suggestions.length > 0;
  const [suggestIndex, setSuggestIndex] = useState(-1);
  const [filterAnchor, setFilterAnchor] = useState<HTMLElement | null>(null);
  const [searchAnchor, setSearchAnchor] = useState<HTMLLabelElement | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const activeSuggestIndex = suggestIndex >= suggestions.length ? -1 : suggestIndex;

  const applySuggest = (suggestion: Suggestion) => {
    setQuery(consumeLastToken(query));
    if (suggestion.dim === "board") {
      // 分组建议通过筛选按钮之外的 chip 管理，避免把 board 同时塞进 filters。
      const event = new CustomEvent("clipboard-history:set-board", { detail: suggestion.value });
      window.dispatchEvent(event);
    } else if (!filters.some((filter) => filter.dim === suggestion.dim && filter.value === suggestion.value)) {
      setFilters((current) => [...current, { dim: suggestion.dim, value: suggestion.value, label: suggestion.label }]);
    }
    setSuggestIndex(-1);
    requestAnimationFrame(() => inputRef.current?.focus());
  };

  return (
    <>
      <label className="search" ref={setSearchAnchor}>
        <span className="search-icon"><Icon name="search" size={15} /></span>
        <input
          ref={inputRef}
          className="search-input"
          value={query}
          placeholder="搜索…"
          onFocus={() => setSearchOpen(true)}
          onBlur={() => window.setTimeout(() => setSearchOpen(false), 120)}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            if (suggestOpen) {
              if (event.key === "ArrowDown") {
                event.preventDefault();
                setSuggestIndex((value) => (value + 1) % suggestions.length);
                return;
              }
              if (event.key === "ArrowUp") {
                event.preventDefault();
                setSuggestIndex((value) => (value - 1 + suggestions.length) % suggestions.length);
                return;
              }
              if (event.key === "Enter" && activeSuggestIndex >= 0) {
                event.preventDefault();
                applySuggest(suggestions[activeSuggestIndex]);
                return;
              }
              if (event.key === "Escape") {
                event.preventDefault();
                setSearchOpen(false);
                inputRef.current?.blur();
                return;
              }
            }
            if (event.key === "ArrowDown" || event.key === "ArrowRight") {
              event.preventDefault();
              move(1);
            } else if (event.key === "ArrowUp" || event.key === "ArrowLeft") {
              event.preventDefault();
              move(-1);
            } else if (event.key === "Enter") {
              event.preventDefault();
              activateSelected();
            } else if (event.key === "Escape") {
              event.preventDefault();
              inputRef.current?.blur();
            } else if (event.key === "Backspace" && !event.currentTarget.value && filters.length) {
              event.preventDefault();
              setFilters((current) => current.slice(0, -1));
            }
          }}
        />
        <button
          className={`filter-btn ${filters.length ? "on" : ""}`}
          title="筛选（类型 / 分组 / 日期 / 应用）"
          onMouseDown={(event) => event.preventDefault()}
          onClick={(event) => {
            event.preventDefault();
            setFilterAnchor((value) => value ? null : event.currentTarget);
          }}
        >
          <Icon name="filter" size={15} />
        </button>
      </label>
      {suggestOpen ? (
        <FloatingLayer anchor={searchAnchor} className="suggest">
          {suggestions.map((suggestion, index) => (
            <div
              key={`${suggestion.dim}:${suggestion.value}`}
              className={`suggest-item ${index === activeSuggestIndex ? "on" : ""}`}
              onMouseDown={(event) => {
                event.preventDefault();
                applySuggest(suggestion);
              }}
              onMouseEnter={() => setSuggestIndex(index)}
            >
              {suggestion.iconFile
                ? <img className="suggest-app" src={dataUrl(suggestion.iconFile)} alt="" onError={(event) => event.currentTarget.remove()} />
                : <Icon name={suggestion.icon} size={15} />}
              <span className="suggest-dim">{suggestion.dimLabel}</span>
              <span className="suggest-val">{suggestion.label}</span>
            </div>
          ))}
        </FloatingLayer>
      ) : null}
      {filterAnchor ? (
        <FilterPanel
          anchor={filterAnchor}
          all={all}
          boards={boards}
          filters={filters}
          toggleFilter={toggleFilter}
          onDateRange={() => {
            setFilterAnchor(null);
            onDateRange();
          }}
          onClose={() => setFilterAnchor(null)}
        />
      ) : null}
    </>
  );
}

function FilterTokens({ filters, setFilters }: Pick<HeaderProps, "filters" | "setFilters">) {
  if (!filters.length) return null;
  return (
    <div className="filter-tokens">
      {filters.map((filter, index) => (
        <span key={`${filter.dim}:${filter.value}`} className="filter-token">
          <Icon name={tokenIcon(filter)} size={13} />
          <span className="token-label">{filter.label}</span>
          <button
            className="token-x"
            title="移除筛选"
            onClick={() => setFilters((current) => current.filter((_, itemIndex) => itemIndex !== index))}
          >
            <Icon name="x" size={12} />
          </button>
        </span>
      ))}
    </div>
  );
}

function FilterPanel({
  anchor,
  all,
  boards,
  filters,
  toggleFilter,
  onDateRange,
  onClose,
}: {
  anchor: HTMLElement;
  all: ClipboardItem[];
  boards: Board[];
  filters: FilterToken[];
  toggleFilter: (dim: FilterToken["dim"], value: string, label: string) => void;
  onDateRange: () => void;
  onClose: () => void;
}) {
  useEffect(() => {
    const close = (event: globalThis.MouseEvent) => {
      const target = event.target as HTMLElement | null;
      if (target && (target.closest(".filter-panel") || target.closest(".filter-btn"))) return;
      onClose();
    };
    document.addEventListener("mousedown", close, true);
    return () => document.removeEventListener("mousedown", close, true);
  }, [onClose]);

  return (
    <FloatingLayer
      anchor={anchor}
      className="filter-panel"
      placement="bottom"
      // preventDefault：点弹层不让搜索输入框失焦，否则搜索框收起、筛选按钮(锚点)位移 → 弹层乱跑
      onMouseDown={(event) => { event.stopPropagation(); event.preventDefault(); }}
      onClick={(event) => event.stopPropagation()}
    >
      <FilterColumn title="类型">
        {distinctTypes(all).map((value) => (
          <FilterRow
            key={value}
            active={filters.some((filter) => filter.dim === "type" && filter.value === value)}
            icon={typeIcon(value)}
            label={typeLabel(value)}
            onClick={() => toggleFilter("type", value, typeLabel(value))}
          />
        ))}
      </FilterColumn>
      <FilterColumn title="日期">
        {DATE_BUCKETS.map((bucket) => (
          <FilterRow
            key={bucket.value}
            active={filters.some((filter) => filter.dim === "date" && filter.value === bucket.value)}
            icon="calendar"
            label={bucket.label}
            onClick={() => toggleFilter("date", bucket.value, bucket.label)}
          />
        ))}
        <FilterRow active={false} icon="calendar" label="自定义范围…" onClick={onDateRange} />
      </FilterColumn>
      <FilterColumn title="应用">
        {distinctApps(all).map((app) => (
          <FilterRow
            key={app.name}
            active={filters.some((filter) => filter.dim === "app" && filter.value === app.name)}
            label={app.name}
            iconFile={app.iconFile}
            onClick={() => toggleFilter("app", app.name, app.name)}
          />
        ))}
      </FilterColumn>
      <FilterColumn title="分组">
        {boards.length ? boards.map((entry) => (
          <div key={entry.id} className="frow" onClick={() => window.dispatchEvent(new CustomEvent("clipboard-history:set-board", { detail: entry.id }))}>
            <span className="chip-dot" style={{ background: entry.color || GROUP_COLORS[0] }} />
            <span className="frow-label">{entry.name}</span>
          </div>
        )) : <div className="fcol-empty">暂无</div>}
      </FilterColumn>
    </FloatingLayer>
  );
}

function FilterColumn({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="fcol">
      <div className="fcol-title">{title}</div>
      <div className="fcol-list">{children || <div className="fcol-empty">暂无</div>}</div>
    </div>
  );
}

function FilterRow({
  active,
  icon,
  iconFile,
  label,
  onClick,
}: {
  active: boolean;
  icon?: string;
  iconFile?: string;
  label: string;
  onClick: () => void;
}) {
  return (
    <div className={`frow ${active ? "on" : ""}`} onClick={onClick}>
      {iconFile
        ? <img className="frow-app" src={dataUrl(iconFile)} alt="" onError={(event) => event.currentTarget.remove()} />
        : icon ? <Icon name={icon} size={15} /> : null}
      <span className="frow-label">{label}</span>
      {active ? <span className="frow-check"><Icon name="check" size={13} /></span> : null}
    </div>
  );
}
