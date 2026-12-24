import { useEffect, useRef } from "react";
import type { Card } from "../shared/types";
import { distanceOutside, nextIntent, shouldUnpinOnRelease, type DragIntent } from "../shared/dragIntent";
import { parseWindowDragTypes, windowDragType } from "../shared/windowDrag";
import { halo, run } from "./host";
import "./windowDrag.css";

let localWindowDrag = false;

export interface DragOutOptions {
  /** Messaging/protected apps can never be unpinned. */
  isProtected: (card: Card) => boolean;
  onUnpin: (card: Card) => void;
  /** Visual feedback: true while releasing would unpin. */
  onIntent: (unpin: boolean) => void;
}

/**
 * Each bar owns a WKWebView. Identity for cross-display moves is carried in a private MIME *type name*
 * (never text/plain), so dropping on another app delivers no text. Drag-out unpin is driven by the
 * pointer distance from the bar (see shared/dragIntent).
 */
export function useWindowDrag(cards: Card[], displayId: number | null, out: DragOutOptions): void {
  const latest = useRef(out);
  useEffect(() => { latest.current = out; });
  useEffect(() => {
    const strip = document.querySelector<HTMLElement>(".strip");
    if (!strip || displayId === null) return;
    let dragged: Card | null = null;
    let intent: DragIntent = "stay";
    const clear = () => strip.classList.remove("window-drop-target");
    const setIntent = (next: DragIntent) => {
      if (next === intent) return;
      intent = next;
      latest.current.onIntent(next === "unpin");
    };
    const end = () => {
      const card = dragged;
      const unpin = !!card && shouldUnpinOnRelease(intent, card.pinned, latest.current.isProtected(card));
      dragged = null;
      localWindowDrag = false;
      setIntent("stay");
      clear();
      if (card && unpin) latest.current.onUnpin(card);
    };
    const start = (event: DragEvent) => {
      const node = (event.target as Element).closest<HTMLElement>("[data-card]");
      const card = cards.find(item => item.key === node?.dataset.card);
      dragged = card ?? null;
      intent = "stay";
      if (!card?.window || !event.dataTransfer) return;
      event.dataTransfer.setData(windowDragType({ id: card.window.id, sourceDisplayId: displayId }), "1");
      localWindowDrag = true;
    };
    const track = (event: DragEvent) => {
      if (!dragged || (event.clientX === 0 && event.clientY === 0 && event.screenX === 0 && event.screenY === 0)) return; // WebKit's final bogus event
      const r = strip.getBoundingClientRect();
      setIntent(nextIntent(intent, distanceOutside(r, event.clientX, event.clientY)));
    };
    const over = (event: DragEvent) => {
      if (localWindowDrag || !parseWindowDragTypes(event.dataTransfer?.types ?? [])) return;
      event.preventDefault();
      event.stopPropagation();
      event.dataTransfer!.dropEffect = "move";
      strip.classList.add("window-drop-target");
    };
    const leave = (event: DragEvent) => {
      if (!(event.relatedTarget instanceof Node) || !strip.contains(event.relatedTarget)) clear();
    };
    const drop = (event: DragEvent) => {
      clear();
      const payload = parseWindowDragTypes(event.dataTransfer?.types ?? []);
      if (!payload || payload.sourceDisplayId === displayId) return;
      event.preventDefault();
      event.stopPropagation();
      // Never optimistically remove/reorder a card: failure leaves the source in place.
      void run(halo().windows.moveToDisplay({ id: payload.id, displayId }));
    };
    strip.addEventListener("dragstart", start, true);
    strip.addEventListener("dragover", over, true);
    strip.addEventListener("dragenter", over, true);
    strip.addEventListener("dragleave", leave);
    strip.addEventListener("drop", drop, true);
    document.addEventListener("drag", track);
    document.addEventListener("dragend", end);
    return () => {
      clear();
      strip.removeEventListener("dragstart", start, true);
      strip.removeEventListener("dragover", over, true);
      strip.removeEventListener("dragenter", over, true);
      strip.removeEventListener("dragleave", leave);
      strip.removeEventListener("drop", drop, true);
      document.removeEventListener("drag", track);
      document.removeEventListener("dragend", end);
    };
  }, [cards, displayId]);
}
