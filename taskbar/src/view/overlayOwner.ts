import { useCallback, useSyncExternalStore } from "react";

interface OverlaySelection { id: string; value: unknown; tip: boolean }
let selection: OverlaySelection | null = null;
const listeners = new Set<() => void>();
export const overlayOwner = {
  get: () => selection,
  subscribe(fn: () => void): () => void { listeners.add(fn); return () => listeners.delete(fn); },
  set(id: string, value: unknown, tip = false): void {
    if (value === null || value === false) { if (selection?.id !== id) return; selection = null; }
    else {
      if (tip && selection && !selection.tip) return;
      if (selection?.id === id && selection.value === value) return;
      selection = { id, value, tip };
    }
    listeners.forEach(fn => fn());
  },
  close(): void { if (!selection) return; selection = null; listeners.forEach(fn => fn()); },
};

export function useOverlayState<T>(id: string, empty: T, tip = false): [T, (value: T) => void] {
  const snapshot = useCallback(() => overlayOwner.get()?.id === id ? overlayOwner.get()!.value as T : empty, [id, empty]);
  const value = useSyncExternalStore(overlayOwner.subscribe, snapshot);
  const set = useCallback((next: T) => overlayOwner.set(id, next, tip), [id, tip]);
  return [value, set];
}
