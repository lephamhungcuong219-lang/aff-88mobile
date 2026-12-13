"use client";

import { useEffect, useRef, useState } from "react";
import type { RunStatus, StepStatus } from "@media/shared";
import { useT } from "@/i18n/client";
import { CheckSmallIcon } from "./icons";

type Tone = "info" | "danger" | "success" | "warning" | "neutral";

const RUN_TONE: Record<RunStatus, Tone> = {
  queued: "neutral",
  running: "info",
  success: "success",
  failed: "danger",
  cancelled: "neutral",
  interrupted: "warning",
};

const STEP_TONE: Record<StepStatus, Tone> = {
  pending: "neutral",
  running: "info",
  success: "success",
  failed: "danger",
  cancelled: "neutral",
  reused: "success",
  skipped: "neutral",
};

export function Badge({ tone, children, small }: { tone: Tone; children: React.ReactNode; small?: boolean }) {
  return (
    <span className={`badge${tone === "neutral" ? "" : ` badge--${tone}`}${small ? " badge--sm" : ""}`}>
      <span className="badge__dot" />
      {children}
    </span>
  );
}

export function RunBadge({ status }: { status: RunStatus }) {
  const t = useT();
  return <Badge tone={RUN_TONE[status]}>{t.status.run[status]}</Badge>;
}

export function StepBadge({ status }: { status: StepStatus }) {
  const t = useT();
  return <Badge tone={STEP_TONE[status]}>{t.status.step[status]}</Badge>;
}

/** Hộp thoại có nền mờ: Esc / bấm ra ngoài để đóng, focus vào phần tử đầu tiên. */
export function Dialog({
  onClose,
  size,
  labelledBy,
  children,
}: {
  onClose: () => void;
  size?: "sm" | "lg" | "xl";
  labelledBy?: string;
  children: React.ReactNode;
}) {
  const box = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close.current();
    document.addEventListener("keydown", onKey);
    const prev = document.activeElement as HTMLElement | null;
    box.current?.querySelector<HTMLElement>("button, input, a[href]")?.focus();
    return () => {
      document.removeEventListener("keydown", onKey);
      prev?.focus?.();
    };
  }, []);
  return (
    <div className="scrim" onMouseDown={(e) => e.target === e.currentTarget && close.current()}>
      <div ref={box} className={`dialog${size ? ` dialog--${size}` : ""}`} role="dialog" aria-modal="true" aria-labelledby={labelledBy}>
        {children}
      </div>
    </div>
  );
}

export function Checkbox({
  checked,
  onChange,
  children,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  children: React.ReactNode;
}) {
  return (
    <label className="checkrow">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span className="checkbox checkbox--16">{checked && <CheckSmallIcon />}</span>
      <span>{children}</span>
    </label>
  );
}

/** Nút chép vào clipboard, đổi chữ thành "Copied" một lúc. */
export function CopyButton({ text, label, className = "btn" }: { text: string; label?: string; className?: string }) {
  const t = useT();
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      className={className}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setDone(true);
          setTimeout(() => setDone(false), 1500);
        } catch {
          /* trình duyệt chặn clipboard */
        }
      }}
    >
      {done ? t.common.copied : (label ?? t.common.copy)}
    </button>
  );
}

/** Đếm ngược tới `until` (mm:ss), gọi `onEnd` một lần khi hết giờ. */
export function useCountdown(until: string | null, onEnd?: () => void): string {
  const [now, setNow] = useState(() => Date.now());
  const ended = useRef(false);
  useEffect(() => {
    if (!until) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [until]);
  const left = until ? Math.max(0, Math.floor((new Date(until).getTime() - now) / 1000)) : 0;
  useEffect(() => {
    if (until && left === 0 && !ended.current) {
      ended.current = true;
      onEnd?.();
    }
  }, [left, until, onEnd]);
  return `${String(Math.floor(left / 60)).padStart(2, "0")}:${String(left % 60).padStart(2, "0")}`;
}
