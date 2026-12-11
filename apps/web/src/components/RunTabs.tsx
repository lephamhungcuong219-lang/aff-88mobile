"use client";

import Link from "next/link";
import { useLayoutEffect, useRef } from "react";
import { useT } from "@/i18n/client";

export type RunTab = "videos" | "progress" | "settings";

const ORDER: RunTab[] = ["videos", "progress", "settings"];

// Tab vừa hiện (của run nào): tab Tiến độ và tab Video là hai trang, thanh tab được dựng lại khi đổi trang;
// nhớ vị trí cũ để gạch chân trượt từ tab cũ sang tab mới thay vì nhảy.
let last: { runId: number; tab: RunTab } | null = null;

/**
 * Thanh tab chung của một run thành công: "Video" và "Cài đặt đã dùng" nằm ở /runs/<id>/videos,
 * "Tiến độ" là /runs/<id>. Dữ liệu run dùng chung qua app/runs/[id]/layout.tsx nên đổi tab không tải lại.
 * `onPick` (trang kết quả) đổi tab ngay trên trang thay vì điều hướng.
 */
export function RunTabs({ runId, active, onPick }: { runId: number; active: RunTab; onPick?: (tab: "videos" | "settings") => void }) {
  const t = useT();
  const bar = useRef<HTMLDivElement>(null);
  const line = useRef<HTMLSpanElement>(null);

  useLayoutEffect(() => {
    const el = line.current;
    const tabs = bar.current?.querySelectorAll<HTMLElement>("[role=tab]");
    if (!el || !tabs) return;
    const place = (tab: RunTab) => {
      const target = tabs[ORDER.indexOf(tab)];
      if (!target) return;
      el.style.width = `${target.offsetWidth}px`;
      el.style.transform = `translateX(${target.offsetLeft}px)`;
    };
    if (!el.dataset.placed) {
      // vừa dựng: đặt ngay (không hiệu ứng) ở tab cũ nếu vừa đổi trang từ tab khác của run này, rồi trượt sang tab mới;
      // mở trang lần đầu thì đứng yên ở tab đang chọn
      const from = last && last.runId === runId && last.tab !== active ? last.tab : active;
      el.style.transition = "none";
      place(from);
      void el.offsetWidth;
      el.style.transition = "";
    }
    place(active);
    el.dataset.placed = "1";
    last = { runId, tab: active };
  }, [runId, active]);

  const tab = (key: RunTab, label: string, href: string) => {
    const className = `tab${active === key ? " is-active" : ""}`;
    if (onPick && key !== "progress") {
      return (
        <button key={key} type="button" role="tab" aria-selected={active === key} className={className} onClick={() => onPick(key)}>
          {label}
        </button>
      );
    }
    return (
      <Link key={key} href={href} role="tab" aria-selected={active === key} className={className} scroll={false} prefetch>
        {label}
      </Link>
    );
  };
  return (
    <div ref={bar} className="tabs tabs--slide" role="tablist">
      {tab("videos", t.results.tabVideos, `/runs/${runId}/videos`)}
      {tab("progress", t.results.tabProgress, `/runs/${runId}`)}
      {tab("settings", t.results.tabSettings, `/runs/${runId}/videos#settings`)}
      <span ref={line} className="tabs__line" aria-hidden="true" />
    </div>
  );
}
