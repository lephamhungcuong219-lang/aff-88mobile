"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { GuideKey } from "@media/shared";
import { useT } from "@/i18n/client";

export interface GuideStep {
  key: GuideKey;
  /** Phần tử được chỉ vào: `[data-guide="<anchor>"]`. */
  anchor: string;
  title: string;
  body: string;
  /**
   * Nút hành động của bước (ví dụ "Gửi phản hồi"): bấm là xác nhận bước rồi chạy `run`. Khi có, nút xác nhận thường
   * đổi thành nút phụ `laterLabel` ("Để sau"): hướng dẫn bắt xem hết, nhưng không ép người dùng gửi phản hồi.
   */
  action?: { label: string; laterLabel: string; run: () => void };
  /** Chạy trước khi bước hiện (ví dụ mở panel cài đặt để phần tử được chỉ vào có mặt). */
  prepare?: () => void;
}

/** Chờ phần tử được chỉ vào xuất hiện tối đa ~3 giây (bước có `prepare` mở panel, panel render ở lần sau). */
const WAIT_MS = 3000;

const GAP = 10;
const PAD = 6;

/**
 * Hướng dẫn bắt buộc (guided popover), lần lượt từng bước: làm tối cả trang trừ phần tử được chỉ vào, chặn mọi
 * thao tác khác (không đóng bằng Esc hay bấm ra ngoài) cho tới khi người dùng bấm nút của bước đó.
 * `onDone(key)` được gọi khi người dùng xác nhận một bước; bước tiếp theo hiện ngay sau.
 */
export function GuideTour({
  steps: given,
  onDone,
  onSkip,
  onFinish,
}: {
  steps: GuideStep[];
  onDone: (key: GuideKey) => void;
  /**
   * Có thì hiện nút "Bỏ qua hướng dẫn": dành cho hướng dẫn làm quen (không phải cảnh báo). Nhận các bước còn lại
   * (kể cả bước đang hiện) để đánh dấu đã xem.
   */
  onSkip?: (rest: GuideKey[]) => void;
  /** Gọi một lần khi hết bước (xác nhận bước cuối hoặc bỏ qua). */
  onFinish?: () => void;
}) {
  const t = useT();
  // giữ nguyên danh sách bước từ lúc mở: xác nhận một bước làm danh sách của trang ngắn lại, đếm "1/2" vẫn phải đúng
  const [steps] = useState(given);
  const [at, setAt] = useState(0);
  const [rect, setRect] = useState<DOMRect | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const [boxH, setBoxH] = useState(0);
  const step = steps[at];

  // vị trí phần tử được đo lại mỗi khung hình (xem attach bên dưới)
  const [ended, setEnded] = useState(false);
  useEffect(() => {
    if (!step && !ended && steps.length) {
      setEnded(true);
      onFinish?.();
    }
  }, [step, ended, steps.length, onFinish]);

  useLayoutEffect(() => {
    if (!step) return;
    step.prepare?.();
    let cleanup = () => {};
    let frame = 0;
    const started = performance.now();
    const attach = () => {
      const target = document.querySelector<HTMLElement>(`[data-guide="${step.anchor}"]`);
      if (!target) {
        // phần tử chưa render (panel vừa mở): thử lại ở khung hình sau; quá lâu thì bỏ qua bước này để không kẹt
        if (performance.now() - started < WAIT_MS) frame = requestAnimationFrame(attach);
        else setAt((i) => i + 1);
        return;
      }
      target.scrollIntoView({ block: "center", behavior: "instant" as ScrollBehavior });
      // Đo lại mỗi khung hình, không chỉ khi cuộn / đổi cỡ: phần tử có thể đang di chuyển mà không có sự kiện nào
      // (panel Cài đặt trượt vào bằng transform lúc bước mở nó; đo một lần giữa hiệu ứng thì khung bị lệch mãi).
      // Chỉ đổi state khi vị trí thật sự đổi, nên không render lại khi đứng yên.
      let last = "";
      const measure = () => {
        const r = target.getBoundingClientRect();
        const key = `${r.left},${r.top},${r.width},${r.height}`;
        if (key !== last) {
          last = key;
          setRect(r);
        }
        frame = requestAnimationFrame(measure);
      };
      measure();
      cleanup = () => cancelAnimationFrame(frame);
    };
    attach();
    return () => {
      cancelAnimationFrame(frame);
      cleanup();
    };
  }, [step]);

  useLayoutEffect(() => {
    if (box.current) setBoxH(box.current.offsetHeight);
  }, [rect, step]);

  useEffect(() => {
    // nút chính (nút cuối) được focus trước
    const buttons = () => [...(box.current?.querySelectorAll<HTMLElement>("button") ?? [])];
    buttons().at(-1)?.focus();
    // giữ focus trong popover: Tab chỉ đi vòng giữa các nút của bước, Esc không đóng
    const onKey = (e: KeyboardEvent) => {
      // Esc không đóng hướng dẫn, cũng không tới được panel / hộp thoại bên dưới; Ctrl/⌘+Enter không chạy lần chạy
      if (e.key === "Escape" || (e.key === "Enter" && (e.metaKey || e.ctrlKey))) {
        e.preventDefault();
        e.stopPropagation();
        return;
      }
      if (e.key !== "Tab") return;
      e.preventDefault();
      const all = buttons();
      if (!all.length) return;
      const at = all.indexOf(document.activeElement as HTMLElement);
      all[(at + (e.shiftKey ? -1 : 1) + all.length) % all.length]!.focus();
    };
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  }, [step]);

  if (!step || !rect || typeof document === "undefined") return null;

  const last = at >= steps.length - 1;
  const width = Math.min(340, window.innerWidth - 24);
  const left = Math.max(12, Math.min(rect.left + rect.width / 2 - width / 2, window.innerWidth - width - 12));
  // ưu tiên đặt phía trên phần tử; không đủ chỗ thì đặt phía dưới
  const above = rect.top - PAD - GAP - boxH >= 12;
  const below = rect.bottom + PAD + GAP + boxH <= window.innerHeight - 12;
  // phần tử cao gần bằng màn hình (ví dụ trình phát video): không đủ chỗ cả trên lẫn dưới thì đặt popover đè lên
  // mép trên của phần tử, luôn nằm trong màn hình
  const inside = !above && !below;
  const top = above
    ? rect.top - PAD - GAP - boxH
    : below
      ? rect.bottom + PAD + GAP
      : Math.min(Math.max(12, rect.top + 16), window.innerHeight - boxH - 12);
  const arrowLeft = Math.max(16, Math.min(rect.left + rect.width / 2 - left, width - 16));

  const confirm = () => {
    onDone(step.key);
    setRect(null);
    setAt((i) => i + 1);
  };
  const skip = () => {
    onSkip?.(steps.slice(at).map((s) => s.key));
    setRect(null);
    setAt(steps.length);
  };
  const act = () => {
    confirm();
    step.action?.run();
  };

  return createPortal(
    <div className="guide" role="presentation">
      <div className="guide__block" />
      <div
        className="guide__spot"
        style={{ top: rect.top - PAD, left: rect.left - PAD, width: rect.width + PAD * 2, height: rect.height + PAD * 2 }}
      />
      <div
        ref={box}
        className={`guide__pop${above ? " is-above" : inside ? " is-inside" : " is-below"}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby="guide-title"
        aria-describedby="guide-body"
        style={{ top, left, width, visibility: boxH ? "visible" : "hidden" }}
      >
        {!inside && <span className="guide__arrow" style={{ left: arrowLeft }} />}
        <h3 className="guide__title" id="guide-title">
          {step.title}
        </h3>
        <p className="guide__body" id="guide-body">
          {step.body}
        </p>
        <div className="guide__foot">
          {steps.length > 1 && <span className="guide__count">{t.results.guideStep(at + 1, steps.length)}</span>}
          {onSkip && !last && (
            <button type="button" className="guide__skip" onClick={skip}>
              {t.welcome.skip}
            </button>
          )}
          {step.action ? (
            <>
              <button type="button" className="btn btn--sm" onClick={confirm}>
                {step.action.laterLabel}
              </button>
              <button type="button" className="btn btn--primary btn--sm" onClick={act}>
                {step.action.label}
              </button>
            </>
          ) : (
            <button type="button" className="btn btn--primary btn--sm" onClick={confirm}>
              {last ? t.results.guideDone : t.results.guideNext}
            </button>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}
