"use client";

import Link from "next/link";
import type { RunSummaryDto } from "@media/shared";
import { useLocale, useT } from "@/i18n/client";
import { relativeWhen } from "@/lib/format";
import { RunTabs, type RunTab } from "./RunTabs";
import { RunBadge } from "./ui";

/** Đầu trang chung của một run (breadcrumb, "Run #N", trạng thái, link nguồn): giống nhau ở mọi tab. */
export function RunHeading({ run }: { run: RunSummaryDto }) {
  const t = useT();
  const locale = useLocale();
  return (
    <div className="phead__title-wrap">
      <nav className="crumbs" aria-label="Breadcrumb">
        <Link href="/runs">{t.run.history}</Link>
        <span>/</span>
        <span className="crumbs__current">{t.run.runN(run.id)}</span>
      </nav>
      <div className="phead__heading">
        <h1 className="phead__title">{t.run.runN(run.id)}</h1>
        <RunBadge status={run.status} />
      </div>
      <p className="phead__meta">
        {run.sourceUrl}
        {"  ·  "}
        {t.run.started(relativeWhen(run.startedAt ?? run.createdAt, locale))}
      </p>
    </div>
  );
}

/**
 * Trang run trong lúc chờ dữ liệu: thay chữ "Loading…" bằng khung xương đúng bố cục thật.
 * Có tóm tắt (từ trang Lịch sử / bộ nhớ tạm) thì vẽ luôn đầu trang và thanh tab thật, chỉ phần nội dung là khung xương.
 */
export function RunSkeleton({ run, tab, onPick }: { run: RunSummaryDto | null; tab: RunTab; onPick?: (tab: "videos" | "settings") => void }) {
  const t = useT();
  return (
    <div className="main">
      <div className="content" aria-busy="true">
        <span className="sr-only">{t.common.loading}</span>
        <div className="phead">
          {run ? (
            <RunHeading run={run} />
          ) : (
            <div className="phead__title-wrap">
              <span className="skel skel--text" style={{ width: 120 }} />
              <span className="skel skel--title" style={{ width: 180 }} />
              <span className="skel skel--text" style={{ width: 320 }} />
            </div>
          )}
        </div>
        {run?.status === "success" && <RunTabs runId={run.id} active={tab} onPick={onPick} />}
        <div className="card stats">
          {[0, 1, 2, 3, 4].map((i) => (
            <div key={i} className="stat">
              <span className="skel skel--text" style={{ width: 64 }} />
              <span className="skel skel--value" style={{ width: 96 }} />
            </div>
          ))}
        </div>
        {tab === "progress" ? (
          <div className="card skel-card">
            <span className="skel skel--text" style={{ width: 90 }} />
            <div className="skel-row">
              {Array.from({ length: 11 }, (_, i) => (
                <span key={i} className="skel skel--node" />
              ))}
            </div>
          </div>
        ) : (
          <div className="card skel-card skel-card--videos">
            <div className="skel-col">
              {[0, 1, 2].map((i) => (
                <span key={i} className="skel skel--item" />
              ))}
            </div>
            <span className="skel skel--player" />
          </div>
        )}
      </div>
    </div>
  );
}

