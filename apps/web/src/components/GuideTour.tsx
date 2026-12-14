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
}

const GAP = 10;
const PAD = 6;

/**
 * Hướng dẫn bắt buộc (guided popover), lần lượt từng bước: làm tối cả trang trừ phần tử được chỉ vào, chặn mọi
 * thao tác khác (không đóng bằng Esc hay bấm ra ngoài) cho tới khi người dùng bấm nút của bước đó.
 * `onDone(key)` được gọi khi người dùng xác nhận một bước; bước tiếp theo hiện ngay sau.
 */
export function GuideTour({ steps: given, onDone }: { steps: GuideStep[]; onDone: (key: GuideKey) => void }) {
  const t = useT();
  // giữ nguyên danh sách bước từ lúc mở: xác nhận một bước làm danh sách của trang ngắn lại, đếm "1/2" vẫn phải đúng
  const [steps] = useState(given);
  const [at, setAt] = useState(0);
  const [rect, setRect] = useState<DOMRect | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const [boxH, setBoxH] = useState(0);
  const step = steps[at];

  // đo lại vị trí phần tử khi cuộn / đổi cỡ cửa sổ / bố cục thay đổi
  useLayoutEffect(() => {
    if (!step) return;
    const target = document.querySelector<HTMLElement>(`[data-guide="${step.anchor}"]`);
    if (!target) return;
    target.scrollIntoView({ block: "center", behavior: "instant" as ScrollBehavior });
    const measure = () => setRect(target.getBoundingClientRect());
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(target);
    window.addEventListener("resize", measure);
    window.addEventListener("scroll", measure, true);
    return () => {
      ro.disconnect();
      window.removeEventListener("resize", measure);
      window.removeEventListener("scroll", measure, true);
    };
  }, [step]);

  useLayoutEffect(() => {
    if (box.current) setBoxH(box.current.offsetHeight);
  }, [rect, step]);

  useEffect(() => {
    box.current?.querySelector<HTMLElement>("button")?.focus();
    // giữ focus trong popover: Tab chỉ đi tới nút xác nhận
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Tab" || e.key === "Escape") {
        e.preventDefault();
        box.current?.querySelector<HTMLElement>("button")?.focus();
      }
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
  const top = above ? rect.top - PAD - GAP - boxH : rect.bottom + PAD + GAP;
  const arrowLeft = Math.max(16, Math.min(rect.left + rect.width / 2 - left, width - 16));

  const confirm = () => {
    onDone(step.key);
    setRect(null);
    setAt((i) => i + 1);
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
        className={`guide__pop${above ? " is-above" : " is-below"}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby="guide-title"
        aria-describedby="guide-body"
        style={{ top, left, width, visibility: boxH ? "visible" : "hidden" }}
      >
        <span className="guide__arrow" style={{ left: arrowLeft }} />
        <h3 className="guide__title" id="guide-title">
          {step.title}
        </h3>
        <p className="guide__body" id="guide-body">
          {step.body}
        </p>
        <div className="guide__foot">
          {steps.length > 1 && <span className="guide__count">{t.results.guideStep(at + 1, steps.length)}</span>}
          <button type="button" className="btn btn--primary btn--sm" onClick={confirm}>
            {last ? t.results.guideDone : t.results.guideNext}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
