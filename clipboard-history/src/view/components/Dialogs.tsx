import { useEffect, useMemo, useRef, useState } from "react";
import { GROUP_COLORS } from "../../shared/constants";
import { Icon } from "../lib/icons";
import { Portal } from "./Portal";

interface GroupDialogState {
  title: string;
  value?: string;
  color?: string | null;
  onSubmit: (name: string, color: string) => void;
}

export function GroupDialog({ state, onClose }: { state: GroupDialogState; onClose: () => void }) {
  const [name, setName] = useState(state.value || "");
  const [picked, setPicked] = useState(state.color || GROUP_COLORS[0]);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const id = window.setTimeout(() => inputRef.current?.focus(), 30);
    return () => window.clearTimeout(id);
  }, []);

  const submit = () => {
    const value = name.trim();
    onClose();
    if (value) state.onSubmit(value, picked);
  };

  return (
    <Portal>
      <div className="dlg-mask" onClick={onClose}>
        <div className="dlg" onClick={(event) => event.stopPropagation()}>
          <div className="dlg-title">{state.title}</div>
          <input
            ref={inputRef}
            className="dlg-input"
            value={name}
            placeholder="分组名称"
            onChange={(event) => setName(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                submit();
              } else if (event.key === "Escape") {
                event.preventDefault();
                onClose();
              }
            }}
          />
          <div className="dlg-swatches">
            {GROUP_COLORS.map((color) => (
              <button
                key={color}
                className={`swatch ${color === picked ? "on" : ""}`}
                style={{ background: color }}
                title={color}
                onClick={(event) => {
                  event.preventDefault();
                  setPicked(color);
                }}
              />
            ))}
          </div>
          <div className="dlg-actions">
            <button className="dlg-btn" onClick={onClose}>取消</button>
            <button className="dlg-btn primary" onClick={submit}>确定</button>
          </div>
        </div>
      </div>
    </Portal>
  );
}

interface ConfirmDialogState {
  title: string;
  message: string;
  detail?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: "danger";
  onConfirm: () => void | Promise<void>;
}

export function ConfirmDialog({ state, onClose }: { state: ConfirmDialogState; onClose: () => void }) {
  const [submitting, setSubmitting] = useState(false);
  const cancelRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const id = window.setTimeout(() => cancelRef.current?.focus(), 30);
    return () => window.clearTimeout(id);
  }, []);

  const confirm = async () => {
    if (submitting) return;
    setSubmitting(true);
    try {
      await state.onConfirm();
      onClose();
    } catch (error) {
      await window.halo.toast("error", `操作失败：${error}`);
      setSubmitting(false);
    }
  };

  return (
    <Portal>
      <div className="dlg-mask" onClick={() => { if (!submitting) onClose(); }}>
        <div
          className="dlg confirm"
          role="dialog"
          aria-modal="true"
          onClick={(event) => event.stopPropagation()}
          onKeyDown={(event) => {
            event.stopPropagation();
            if (event.key === "Escape" && !submitting) {
              event.preventDefault();
              onClose();
            }
          }}
        >
          <div className="dlg-title">{state.title}</div>
          <div className="dlg-message">{state.message}</div>
          {state.detail ? <div className="dlg-detail">{state.detail}</div> : null}
          <div className="dlg-actions">
            <button ref={cancelRef} className="dlg-btn" disabled={submitting} onClick={onClose}>
              {state.cancelLabel || "取消"}
            </button>
            <button className={`dlg-btn ${state.tone || "primary"}`} disabled={submitting} onClick={confirm}>
              {state.confirmLabel || "确定"}
            </button>
          </div>
        </div>
      </div>
    </Portal>
  );
}

interface DateRangeDialogState {
  onSubmit: (from: string, to: string) => void;
}

export function DateRangeDialog({ state, onClose }: { state: DateRangeDialogState; onClose: () => void }) {
  const today = useMemo(() => new Date(), []);
  const [view, setView] = useState(() => new Date(today.getFullYear(), today.getMonth(), 1));
  const [from, setFrom] = useState<Date | null>(null);
  const [to, setTo] = useState<Date | null>(null);

  const days = useMemo(() => {
    const first = new Date(view.getFullYear(), view.getMonth(), 1);
    const lead = (first.getDay() + 6) % 7;
    const count = new Date(view.getFullYear(), view.getMonth() + 1, 0).getDate();
    return [
      ...Array.from({ length: lead }, () => null),
      ...Array.from({ length: count }, (_, index) => new Date(view.getFullYear(), view.getMonth(), index + 1)),
    ];
  }, [view]);

  const pick = (date: Date) => {
    if (!from || (from && to)) {
      setFrom(date);
      setTo(null);
    } else if (date < from) {
      setTo(from);
      setFrom(date);
    } else {
      setTo(date);
    }
  };

  const submit = () => {
    if (!from) return;
    onClose();
    state.onSubmit(formatDate(from), formatDate(to || from));
  };

  return (
    <Portal>
      <div className="dlg-mask" onClick={onClose}>
        <div className="dlg cal" onClick={(event) => event.stopPropagation()}>
          <div className="cal-head">
            <button className="cal-nav cal-prev" title="上个月" onClick={() => setView((value) => monthOffset(value, -1))}>
              <Icon name="chevron-right" size={16} />
            </button>
            <div className="cal-title">{view.getFullYear()} 年 {view.getMonth() + 1} 月</div>
            <button className="cal-nav" title="下个月" onClick={() => setView((value) => monthOffset(value, 1))}>
              <Icon name="chevron-right" size={16} />
            </button>
          </div>
          <div className="cal-grid">
            {["一", "二", "三", "四", "五", "六", "日"].map((day) => <div key={day} className="cal-wd">{day}</div>)}
            {days.map((date, index) => date ? (
              <button
                key={date.toISOString()}
                className={dayClass(date, today, from, to)}
                onClick={() => pick(date)}
              >
                {date.getDate()}
              </button>
            ) : <div key={`empty-${index}`} className="cal-day empty" />)}
          </div>
          <div className="cal-hint">
            {from ? (to ? `${formatDate(from)} ~ ${formatDate(to)}` : `${formatDate(from)} ~ 选择结束日`) : "点选起止日期"}
          </div>
          <div className="dlg-actions">
            <button className="dlg-btn" onClick={onClose}>取消</button>
            <button className="dlg-btn primary" onClick={submit}>确定</button>
          </div>
        </div>
      </div>
    </Portal>
  );
}

export type { ConfirmDialogState, DateRangeDialogState, GroupDialogState };

function formatDate(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function monthOffset(date: Date, delta: number): Date {
  return new Date(date.getFullYear(), date.getMonth() + delta, 1);
}

function sameDay(a: Date | null, b: Date | null): boolean {
  return Boolean(a && b && a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate());
}

function within(date: Date, from: Date | null, to: Date | null): boolean {
  return Boolean(from && to && date >= from && date <= to);
}

function dayClass(date: Date, today: Date, from: Date | null, to: Date | null): string {
  const classes = ["cal-day"];
  if (sameDay(date, today)) classes.push("today");
  if (sameDay(date, from) || sameDay(date, to)) classes.push("sel");
  else if (within(date, from, to)) classes.push("inrange");
  return classes.join(" ");
}
