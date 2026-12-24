import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Board, ClipboardItem, ContainerKind, FilterToken, PublicState } from "../../shared/types";
import { filterItems } from "../lib/item";

const halo = window.halo;

const TRAY_HEIGHT = 320;

interface FrontmostApp {
  name: string;
  bundleId: string;
}

function clampSelected(nextItems: ClipboardItem[], nextSelected: number): number {
  if (!nextItems.length) return 0;
  return Math.max(0, Math.min(nextSelected, nextItems.length - 1));
}

export function useClipboardHistory() {
  const loadPromiseRef = useRef<Promise<void> | null>(null);
  const hiddenResetTimerRef = useRef<number | null>(null);
  const suspendedRef = useRef(false);
  const [all, setAll] = useState<ClipboardItem[]>([]);
  const [boards, setBoards] = useState<Board[]>([]);
  const [config, setConfig] = useState<Record<string, unknown>>({});
  const [query, setQuery] = useState("");
  const [board, setBoardValue] = useState("clipboard");
  const [filters, setFilters] = useState<FilterToken[]>([]);
  const [selectedValue, setSelectedValue] = useState(0);
  const [marked, setMarked] = useState<string[]>([]);
  const [peek, setPeek] = useState(false);
  const [quickSelectActive, setQuickSelectActive] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  // 容器初始为「未定」("")而非 "panel"：window 托盘首屏（含 WebContent 进程回收重载）在收到
  // container.change 前不会误套 .shell.panel 把自带搜索框/图标藏掉。收到事件后才落定真实容器。
  const [container, setContainer] = useState<ContainerKind | "">("");
  const [frontmost, setFrontmost] = useState<FrontmostApp>({ name: "", bundleId: "" });
  const selectionScrollBehaviorRef = useRef<ScrollBehavior>("auto");

  const items = useMemo(() => filterItems(all, query, board, filters), [all, board, filters, query]);
  const selected = clampSelected(items, selectedValue);
  const selectedItem = items[selected] || null;

  const load = useCallback(() => {
    if (loadPromiseRef.current) return loadPromiseRef.current;
    const promise = (async () => {
      const res = await halo.plugin.request("actions.state").catch((error: unknown) => {
        halo.toast("error", `读取剪贴板历史失败：${error}`);
        return null;
      }) as PublicState | null;
      if (!res) return;
      setAll(Array.isArray(res.items) ? res.items : []);
      setBoards(Array.isArray(res.boards) ? res.boards : []);
      setConfig(res.config || {});
      const app = await halo.app.frontmost().catch(() => null);
      setFrontmost({
        name: (app && app.name) || "",
        bundleId: (app && app.bundleId) || "",
      });
    })();
    loadPromiseRef.current = promise;
    promise.finally(() => {
      if (loadPromiseRef.current === promise) loadPromiseRef.current = null;
    });
    return promise;
  }, []);

  const resetSession = useCallback(() => {
    if (hiddenResetTimerRef.current != null) {
      window.clearTimeout(hiddenResetTimerRef.current);
      hiddenResetTimerRef.current = null;
    }
    selectionScrollBehaviorRef.current = "auto";
    setSelectedValue(0);
    setQuery("");
    setSearchOpen(false);
    setPeek(false);
    setFilters([]);
    setMarked([]);
  }, []);

  const primeInstantSelectionScroll = useCallback(() => {
    if (hiddenResetTimerRef.current != null) {
      window.clearTimeout(hiddenResetTimerRef.current);
      hiddenResetTimerRef.current = null;
      resetSession();
      return;
    }
    selectionScrollBehaviorRef.current = "auto";
  }, [resetSession]);

  const scheduleHiddenReset = useCallback(() => {
    document.documentElement.classList.add("session-resetting");
    if (hiddenResetTimerRef.current != null) window.clearTimeout(hiddenResetTimerRef.current);
    hiddenResetTimerRef.current = window.setTimeout(() => {
      hiddenResetTimerRef.current = null;
      resetSession();
    }, 60);
  }, [resetSession]);

  const releaseSessionVisibility = useCallback(() => {
    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => {
        document.documentElement.classList.remove("session-resetting");
      });
    });
  }, []);

  const consumeSelectionScrollBehavior = useCallback((): ScrollBehavior => {
    const behavior = selectionScrollBehaviorRef.current;
    selectionScrollBehaviorRef.current = "smooth";
    return behavior;
  }, []);

  const setBoard = useCallback((next: string) => {
    selectionScrollBehaviorRef.current = "auto";
    setBoardValue(next);
    setSelectedValue(0);
    setPeek(false);
    setMarked([]);
  }, []);

  const setSelected = useCallback((index: number) => {
    selectionScrollBehaviorRef.current = "smooth";
    setSelectedValue(clampSelected(items, index));
    setPeek(false);
  }, [items]);

  const move = useCallback((delta: number) => {
    selectionScrollBehaviorRef.current = "smooth";
    setSelectedValue((value) => {
      if (!items.length) return 0;
      return (value + delta + items.length) % items.length;
    });
    setPeek(false);
    setMarked([]);
  }, [items]);

  const toggleFilter = useCallback((dim: FilterToken["dim"], value: string, label: string) => {
    selectionScrollBehaviorRef.current = "auto";
    setFilters((current) => {
      const index = current.findIndex((filter) => filter.dim === dim && filter.value === value);
      if (index >= 0) return current.filter((_, itemIndex) => itemIndex !== index);
      return [...current, { dim, value, label }];
    });
    setSelectedValue(0);
  }, []);

  const addDateRange = useCallback((from: string, to: string) => {
    if (!from && !to) return;
    selectionScrollBehaviorRef.current = "auto";
    const value = `r:${from || ""}:${to || ""}`;
    const label = `${from || "起始"} ~ ${to || "至今"}`;
    setFilters((current) => current.some((filter) => filter.dim === "date" && filter.value === value)
      ? current
      : [...current, { dim: "date", value, label }]);
    setSelectedValue(0);
    setMarked([]);
  }, []);

  const rangeSelect = useCallback((index: number) => {
    selectionScrollBehaviorRef.current = "smooth";
    const a = Math.min(selected, index);
    const b = Math.max(selected, index);
    setMarked(items.slice(a, b + 1).map((item) => item.id));
    setSelectedValue(index);
    setPeek(false);
  }, [items, selected]);

  const toggleMark = useCallback((index: number) => {
    const item = items[index];
    if (!item) return;
    selectionScrollBehaviorRef.current = "smooth";
    setMarked((current) => current.includes(item.id)
      ? current.filter((id) => id !== item.id)
      : [...current, item.id]);
    setSelectedValue(index);
    setPeek(false);
  }, [items]);

  const selectCard = useCallback((index: number, mode?: "range" | "toggle") => {
    if (mode === "range") {
      rangeSelect(index);
      return;
    }
    if (mode === "toggle") {
      toggleMark(index);
      return;
    }
    setSelected(index);
    setMarked([]);
  }, [rangeSelect, setSelected, toggleMark]);

  const request = useCallback(async <T,>(method: string, params?: Record<string, unknown>) => {
    return halo.plugin.request(`actions.${method}`, params).catch((error) => ({ ok: false, error: String(error) })) as Promise<T>;
  }, []);

  const mergeItem = useCallback((item: ClipboardItem) => {
    setAll((current) => current.map((entry) => (entry.id === item.id ? item : entry)));
  }, []);

  const hydrateItem = useCallback(async (item: ClipboardItem | null) => {
    if (!item || !item.truncated) return item;
    const res = await request<{ ok?: boolean; item?: ClipboardItem; error?: string }>("item", { id: item.id });
    if (res && res.ok === false) {
      await halo.toast("error", res.error || "读取完整记录失败");
      return item;
    }
    if (res && res.item) {
      mergeItem(res.item);
      return res.item;
    }
    return item;
  }, [mergeItem, request]);

  const paste = useCallback(async (item: ClipboardItem | null) => {
    if (!item) return;
    const res = await request<{ ok?: boolean; error?: string }>("paste", { id: item.id });
    if (res && res.ok === false) await halo.toast("error", res.error || "粘贴失败");
  }, [request]);

  const pastePlain = useCallback(async (item: ClipboardItem | null) => {
    if (!item) return;
    const res = await request<{ ok?: boolean; error?: string }>("pastePlain", { id: item.id });
    if (res && res.ok === false) await halo.toast("error", res.error || "粘贴失败");
  }, [request]);

  const copyImage = useCallback(async (item: ClipboardItem | null) => {
    if (!item) return;
    const res = await request<{ ok?: boolean; error?: string }>("copyImage", { id: item.id });
    if (res && res.ok === false) {
      await halo.toast("error", res.error || "复制失败");
      return;
    }
    await halo.toast("success", "图片已复制，⌘V 粘贴");
    await load();
  }, [load, request]);

  const copy = useCallback(async (item: ClipboardItem | null) => {
    if (!item) return;
    if (item.kind === "image") {
      await copyImage(item);
      return;
    }
    const res = await request<{ ok?: boolean; error?: string }>("copy", { id: item.id });
    if (res && res.ok === false) {
      await halo.toast("error", res.error || "复制失败");
      return;
    }
    await halo.toast("success", "已复制");
    await load();
  }, [copyImage, load, request]);

  const pasteImage = useCallback(async (item: ClipboardItem | null) => {
    if (!item) return;
    const res = await request<{ ok?: boolean; error?: string }>("pasteImage", { id: item.id });
    if (res && res.ok === false) await halo.toast("error", res.error || "粘贴失败");
  }, [request]);

  const pasteImageTerminal = useCallback(async (item: ClipboardItem | null) => {
    if (!item) return;
    const res = await request<{ ok?: boolean; error?: string }>("pasteImageTerminal", { id: item.id });
    if (res && res.ok === false) await halo.toast("error", res.error || "粘贴失败");
  }, [request]);

  const pasteImagePath = useCallback(async (item: ClipboardItem | null) => {
    if (!item) return;
    const res = await request<{ ok?: boolean; error?: string }>("pasteImagePath", { id: item.id });
    if (res && res.ok === false) await halo.toast("error", res.error || "粘贴图片引用失败");
  }, [request]);

  const copyImagePath = useCallback(async (item: ClipboardItem | null) => {
    if (!item) return;
    const res = await request<{ ok?: boolean; error?: string }>("copyImagePath", { id: item.id });
    if (res && res.ok === false) {
      await halo.toast("error", res.error || "复制路径失败");
      return;
    }
    await halo.toast("success", "图片路径已复制");
    await load();
  }, [load, request]);

  const activate = useCallback(async (item: ClipboardItem | null) => {
    if (!item) return;
    if (item.kind === "image") {
      await pasteImage(item);
      return;
    }
    await paste(item);
  }, [paste, pasteImage]);

  const batchPaste = useCallback(async (ids: string[]) => {
    if (!ids.length) return;
    const res = await request<{ ok?: boolean; error?: string }>("pasteMany", { ids });
    if (res && res.ok === false) await halo.toast("error", res.error || "粘贴失败");
    setMarked([]);
  }, [request]);

  const activateSelection = useCallback(async () => {
    if (marked.length > 1) {
      await batchPaste(marked.slice());
      return;
    }
    await activate(selectedItem);
  }, [activate, batchPaste, marked, selectedItem]);

  const togglePin = useCallback(async (item: ClipboardItem | null) => {
    if (!item) return;
    await request("togglePin", { id: item.id });
    await load();
  }, [load, request]);

  const removeItem = useCallback(async (item: ClipboardItem | null) => {
    if (!item) return;
    await request("delete", { id: item.id });
    await load();
  }, [load, request]);

  const batchDelete = useCallback(async (ids: string[]) => {
    if (!ids.length) return;
    setMarked([]);
    await request("delete", { ids });
    await load();
  }, [load, request]);

  const deleteSelection = useCallback(async () => {
    if (marked.length) {
      await batchDelete(marked.slice());
      return;
    }
    await removeItem(selectedItem);
  }, [batchDelete, marked, removeItem, selectedItem]);

  const assignBoard = useCallback(async (item: ClipboardItem, boardId: string, on: boolean) => {
    await request("boardAssign", { id: item.id, boardId, on });
    await load();
  }, [load, request]);

  const batchAssign = useCallback(async (ids: string[], boardId: string) => {
    if (!ids.length || !boardId) return;
    setMarked([]);
    await request("boardAssignMany", { ids, boardId, on: true });
    await load();
  }, [load, request]);

  const createBoard = useCallback(async (name: string, color: string | null, itemId?: string | null) => {
    const res = await request<{ error?: string; id?: string }>("boardAdd", { name, color: color || null, itemId: itemId || null });
    if (res && res.error) {
      await halo.toast("error", res.error);
      return;
    }
    if (res && res.id && !itemId) setBoardValue(res.id);
    await load();
  }, [load, request]);

  const batchCreateBoard = useCallback(async (name: string, color: string | null, ids: string[]) => {
    const res = await request<{ error?: string; id?: string }>("boardAdd", { name, color: color || null });
    if (res && res.error) {
      await halo.toast("error", res.error);
      return;
    }
    if (res && res.id) {
      await request("boardAssignMany", { ids, boardId: res.id, on: true });
    }
    setMarked([]);
    await load();
  }, [load, request]);

  const renameBoard = useCallback(async (id: string, name: string, color: string | null) => {
    await request("boardRename", { id, name, color: color || null });
    await load();
  }, [load, request]);

  const removeBoard = useCallback(async (id: string) => {
    await request("boardRemove", { id });
    if (board === id) setBoardValue("clipboard");
    await load();
  }, [board, load, request]);

  const updateItem = useCallback(async (item: ClipboardItem, text: string) => {
    const res = await request<{ ok?: boolean; error?: string }>("update", { id: item.id, text });
    if (res && res.ok === false) {
      await halo.toast("error", res.error || "保存失败");
      return false;
    }
    await halo.toast("success", "已保存");
    setPeek(false);
    await load();
    return true;
  }, [load, request]);

  const translateItem = useCallback(async (item: ClipboardItem | null) => {
    const fullItem = await hydrateItem(item);
    if (!fullItem) return;
    const text = String(fullItem.text || "").trim();
    if (!text) return;
    type TranslateResult = { error?: string; translations?: Array<{ text?: string; error?: string }> };
    const res: TranslateResult = await halo.plugins.call<TranslateResult>({
      plugin: "com.imhuso.halo.translate",
      type: "actions",
      name: "translate",
      params: { text },
    }).catch((error: unknown) => ({ error: String(error) }));
    if (res && res.error) {
      await halo.toast("error", `翻译失败：${res.error}`);
      return;
    }
    const translated = (res.translations || []).find((entry: { text?: string; error?: string }) => entry && entry.text && !entry.error)?.text?.trim();
    if (!translated) {
      await halo.toast("error", "翻译插件没有返回可用译文");
      return;
    }
    await halo.clipboard.write({ text: translated }).catch((error: unknown) => halo.toast("error", `写入译文失败：${error}`));
    await halo.toast("success", "译文已复制");
  }, [hydrateItem]);

  const setSuspended = useCallback((value: boolean) => {
    suspendedRef.current = value;
  }, []);

  const quickPaste = useCallback((position: number) => {
    const item = items[position - 1];
    if (item) activate(item);
  }, [activate, items]);

  const togglePeek = useCallback(async () => {
    if (peek) {
      setPeek(false);
      return;
    }
    if (selectedItem) await hydrateItem(selectedItem);
    setPeek(true);
  }, [hydrateItem, peek, selectedItem]);

  const openPeek = useCallback(async () => {
    if (selectedItem) await hydrateItem(selectedItem);
    setPeek(true);
  }, [hydrateItem, selectedItem]);

  const handlersRef = useRef({
    activateSelected: () => {},
    copySelected: () => {},
    deleteSelected: () => {},
    load: () => {},
    move: (_delta: number) => {},
    primeInstantSelectionScroll: () => {},
    quickPaste: (_position: number) => {},
    releaseSessionVisibility: () => {},
    resetSession: () => {},
    scheduleHiddenReset: () => {},
    setQuery: (_value: string) => {},
    togglePeek: () => {},
  });

  useEffect(() => {
    handlersRef.current = {
      activateSelected: () => { void activateSelection(); },
      copySelected: () => { void copy(selectedItem); },
      deleteSelected: () => { void deleteSelection(); },
      load: () => { void load(); },
      move,
      primeInstantSelectionScroll,
      quickPaste,
      releaseSessionVisibility,
      resetSession,
      scheduleHiddenReset,
      setQuery: (value: string) => {
        selectionScrollBehaviorRef.current = "auto";
        setQuery(value || "");
        setSelectedValue(0);
        setPeek(false);
        setMarked([]);
      },
      togglePeek: () => { void togglePeek(); },
    };
  });

  useEffect(() => {
    const offChange = halo.searchBar.onChange((value: string) => {
      if (suspendedRef.current) return;
      handlersRef.current.setQuery(value || "");
    });
    const offSubmit = halo.searchBar.onSubmit(() => {
      if (suspendedRef.current) return;
      handlersRef.current.activateSelected();
    });
    const offKeys = halo.on("key.down", (payload: { key?: string }) => {
      if (suspendedRef.current) return;
      const key = payload && payload.key;
      if (key === "down" || key === "right") handlersRef.current.move(1);
      else if (key === "up" || key === "left") handlersRef.current.move(-1);
      else if (key === "enter") handlersRef.current.activateSelected();
      else if (key === "copy") handlersRef.current.copySelected();
      else if (key === "delete") handlersRef.current.deleteSelected();
      else if (key === "preview") handlersRef.current.togglePeek();
      else if (typeof key === "string" && key.startsWith("quick:")) handlersRef.current.quickPaste(Number(key.slice(6)));
    });
    const offQuickSelect = halo.on("quickSelect.change", (payload: { active?: boolean }) => {
      setQuickSelectActive(Boolean(payload && payload.active));
    });
    const offContainer = halo.on("container.change", (payload: { container?: "panel" | "window" }) => {
      if (payload && payload.container) setContainer(payload.container);
      halo.resize(TRAY_HEIGHT).catch(() => {});
    });
    const offActivate = halo.on("activate", () => {
      handlersRef.current.primeInstantSelectionScroll();
      handlersRef.current.load();
      handlersRef.current.releaseSessionVisibility();
    });
    // 关闭/隐藏 UI：重置会话态——搜索框收回、清空 query/筛选/多选/预览，下次打开是干净起点。
    const offDeactivate = halo.on("deactivate", () => {
      handlersRef.current.scheduleHiddenReset();
      (document.activeElement as HTMLElement | null)?.blur();
    });
    const offSeed = halo.on("seed", () => {
      handlersRef.current.load();
    });
    const offTheme = halo.on("theme.change", () => {
      document.documentElement.classList.toggle(
        "scheme-light",
        getComputedStyle(document.documentElement).getPropertyValue("--halo-scheme").trim() === "light",
      );
    });
    const loadTimer = window.setTimeout(() => {
      handlersRef.current.load();
    }, 0);
    return () => {
      window.clearTimeout(loadTimer);
      offChange();
      offSubmit();
      offKeys();
      offQuickSelect();
      offContainer();
      offActivate();
      offDeactivate();
      offSeed();
      offTheme();
      if (hiddenResetTimerRef.current != null) window.clearTimeout(hiddenResetTimerRef.current);
    };
  }, []);

  return {
    all,
    items,
    boards,
    config,
    query,
    setQuery,
    board,
    setBoard,
    filters,
    setFilters,
    toggleFilter,
    addDateRange,
    selected,
    setSelected,
    selectCard,
    move,
    selectedItem,
    consumeSelectionScrollBehavior,
    marked,
    setMarked,
    quickSelectActive,
    peek,
    setPeek,
    togglePeek,
    openPeek,
    searchOpen,
    setSearchOpen,
    container,
    frontmost,
    load,
    activate,
    activateSelection,
    paste,
    pastePlain,
    copy,
    copyImage,
    pasteImage,
    pasteImageTerminal,
    pasteImagePath,
    copyImagePath,
    batchPaste,
    togglePin,
    removeItem,
    deleteSelection,
    batchDelete,
    assignBoard,
    batchAssign,
    createBoard,
    batchCreateBoard,
    renameBoard,
    removeBoard,
    updateItem,
    translateItem,
    quickPaste,
    setSuspended,
  };
}
