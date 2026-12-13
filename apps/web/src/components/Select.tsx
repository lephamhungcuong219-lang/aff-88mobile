"use client";

import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { ChevronDownIcon } from "./icons";

export interface SelectOption<V extends string> {
  value: V;
  label: string;
}

/**
 * Ô chọn tự vẽ (listbox) thay cho <select>: danh sách xổ xuống theo kiểu menu của app, thay vì hộp chọn mặc định của
 * trình duyệt (không đổi kiểu được). Dùng được bằng bàn phím: ↑ ↓ Home End để đi, Enter / Space để chọn, Esc để đóng.
 */
export function Select<V extends string>({
  value,
  options,
  onChange,
  label,
  className,
}: {
  value: V;
  options: readonly SelectOption<V>[];
  onChange: (value: V) => void;
  /** Tên cho trình đọc màn hình. */
  label: string;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const [active, setActiveState] = useState(0);
  // bản sao của `active` cho Enter bấm ngay sau phím mũi tên (trước khi vẽ lại)
  const activeRef = useRef(0);
  const setActive = (next: number | ((i: number) => number)) =>
    setActiveState((cur) => {
      const n = typeof next === "function" ? next(cur) : next;
      activeRef.current = n;
      return n;
    });
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const listId = useId();
  const selected = Math.max(
    0,
    options.findIndex((o) => o.value === value),
  );

  // bấm ra ngoài thì đóng
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open]);

  const show = () => {
    setActive(selected);
    setOpen(true);
  };
  const pick = (i: number) => {
    const o = options[i];
    if (o) onChange(o.value);
    setOpen(false);
    button.current?.focus();
  };

  const onKey = (e: KeyboardEvent) => {
    if (!open) {
      if (["ArrowDown", "ArrowUp", "Enter", " "].includes(e.key)) {
        e.preventDefault();
        show();
      }
      return;
    }
    const last = options.length - 1;
    // tính từ giá trị mới nhất: bấm phím liên tiếp nhanh hơn một lần vẽ lại vẫn đi đủ bước
    const moves: Record<string, (i: number) => number> = {
      ArrowDown: (i) => Math.min(last, i + 1),
      ArrowUp: (i) => Math.max(0, i - 1),
      Home: () => 0,
      End: () => last,
    };
    const move = moves[e.key];
    if (move) {
      e.preventDefault();
      setActive(move);
    } else if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      pick(activeRef.current);
    } else if (e.key === "Escape" || e.key === "Tab") {
      setOpen(false);
    }
  };

  return (
    <div ref={root} className={`select${className ? ` ${className}` : ""}`}>
      <button
        ref={button}
        type="button"
        className={`input select__button${open ? " is-open" : ""}`}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-activedescendant={open ? `${listId}-${active}` : undefined}
        aria-label={label}
        onClick={() => (open ? setOpen(false) : show())}
        onKeyDown={onKey}
      >
        <span className="select__value">{options[selected]?.label}</span>
        <ChevronDownIcon className={`chev${open ? " is-open" : ""}`} />
      </button>
      {open && (
        <ul id={listId} className="menu select__list" role="listbox" aria-label={label}>
          {options.map((o, i) => (
            <li
              key={o.value}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={i === selected}
              className={`select__option${i === active ? " is-active" : ""}${i === selected ? " is-selected" : ""}`}
              onMouseEnter={() => setActive(i)}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => pick(i)}
            >
              <span>{o.label}</span>
              {i === selected && (
                <svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden>
                  <path d="M3 7.2L5.8 10L11 4.5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
