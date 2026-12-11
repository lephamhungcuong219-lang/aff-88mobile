"use client";

import Link from "next/link";
import { Fragment, useCallback, useEffect, useState } from "react";
import { STEPS, type RunEvent, type RunStatus, type RunSummaryDto } from "@media/shared";
import { api } from "@/client/api";
import { useNow } from "@/client/hooks";
import { prefetchOnIntent, rememberRuns } from "@/client/run-cache";
import { useLocale, useT } from "@/i18n/client";
import { priceFor, useAccount, useRequireSignIn, type AccountState } from "@/lib/account";
import { duration, shortWhen } from "@/lib/format";
import { money } from "@/lib/pricing";
import { RunBadge } from "./ui";
import { describeError } from "@/lib/errors";

const PAGE = 8;
const FILTERS: (RunStatus | "")[] = ["", "running", "queued", "success", "failed", "cancelled", "interrupted"];

export function HistoryPage() {
  const t = useT();
  const locale = useLocale();
  const account = useAccount();
  useRequireSignIn();
  const [status, setStatus] = useState<RunStatus | "">("");
  const [offset, setOffset] = useState(0);
  const [items, setItems] = useState<RunSummaryDto[] | null>(null);
  const [total, setTotal] = useState(0);
  const [counts, setCounts] = useState<Partial<Record<RunStatus | "", number>>>({});
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const list = await api.runs({ status, limit: PAGE, offset });
      setItems(list.items);
      setTotal(list.total);
      rememberRuns(list.items);
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    }
  }, [status, offset]);

  const loadCounts = useCallback(() => {
    Promise.all(FILTERS.map((s) => api.runs({ status: s, limit: 1 }).then((l) => [s, l.total] as const)))
      .then((pairs) => setCounts(Object.fromEntries(pairs)))
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);
  useEffect(loadCounts, [loadCounts]);

  // Realtime: run có trong trang thì thay tại chỗ, run mới thì tải lại
  useEffect(() => {
    const source = new EventSource("/api/events");
    source.onmessage = (message) => {
      if (!message.data) return;
      const event = JSON.parse(message.data) as RunEvent;
      if (event.type !== "run") return;
      setItems((list) => {
        if (list?.some((r) => r.id === event.run.id)) {
          const prev = list.find((r) => r.id === event.run.id);
          if (prev?.status !== event.run.status) loadCounts();
          return list.map((r) => (r.id === event.run.id ? event.run : r));
        }
        void load();
        loadCounts();
        return list;
      });
    };
    return () => source.close();
  }, [load, loadCounts]);

  const anyRunning = !!items?.some((r) => r.status === "running");
  const now = useNow(anyRunning);

  return (
    <div className="main">
      <div className="content">
        <div className="phead">
          <div className="phead__title-wrap">
            <h1 className="phead__title">{t.history.title}</h1>
            <p className="phead__meta">{t.history.subtitle}</p>
          </div>
          <div className="phead__actions">
            <Link href="/" className="btn btn--primary">
              {t.history.newRun}
            </Link>
          </div>
        </div>

        <div className="filters" role="tablist">
          {FILTERS.map((f) => (
            <button
              key={f || "all"}
              type="button"
              role="tab"
              aria-selected={status === f}
              className={`pill${status === f ? " is-active" : ""}`}
              onClick={() => {
                setStatus(f);
                setOffset(0);
              }}
            >
              {f ? t.status.run[f] : t.history.all}
              {counts[f] !== undefined && <small>{counts[f]}</small>}
            </button>
          ))}
        </div>

        {error && (
          <div className="banner banner--danger" role="alert">
            <span>{error}</span>
          </div>
        )}

        <section className="card">
          <div className="table">
            <div className="table__row table__row--head" role="row">
              <span>{t.history.cols.run}</span>
              <span>{t.history.cols.status}</span>
              <span>{t.history.cols.video}</span>
              <span>{t.history.cols.step}</span>
              <span>{t.history.cols.videos}</span>
              <span>{t.history.cols.charge}</span>
              <span>{t.history.cols.duration}</span>
              <span>{t.history.cols.started}</span>
            </div>
            {!items ? (
              <p className="card__empty">{t.common.loading}</p>
            ) : items.length === 0 ? (
              <p className="card__empty">{status ? t.history.emptyFilter : t.history.empty}</p>
            ) : (
              items.map((run) => <Fragment key={run.id}>{Row({ run, now, account })}</Fragment>)
            )}
          </div>
          {items && total > 0 && (
            <div className="pagination">
              <span>{t.history.showing(offset + 1, Math.min(offset + PAGE, total), total)}</span>
              <button type="button" className="btn" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - PAGE))}>
                {t.common.previous}
              </button>
              <button type="button" className="btn" disabled={offset + PAGE >= total} onClick={() => setOffset(offset + PAGE)}>
                {t.common.next}
              </button>
            </div>
          )}
        </section>
      </div>
    </div>
  );

  function Row({ run, now, account }: { run: RunSummaryDto; now: number; account: AccountState | null }) {
    const elapsed = run.status === "running" && run.startedAt ? now - Date.parse(run.startedAt) : run.durationMs;
    const billing = run.billing;
    const price = priceFor(billing?.keyMode ?? "own");

    let step: React.ReactNode = <small>—</small>;
    if (run.status === "queued") step = <small>{t.history.waitingSlot}</small>;
    else if (run.status === "success") step = <b>{t.history.done}</b>;
    else if (run.status === "cancelled") step = <small>{t.history.cancelledByYou}</small>;
    else if (run.status === "interrupted") step = <small>{t.history.serverRestarted}</small>;
    else if (run.failedStep) {
      const i = STEPS.findIndex((s) => s.key === run.failedStep);
      step = (
        <>
          <b>
            {i + 1}. {t.steps[run.failedStep].label}
          </b>
          {run.errorCode && (
            <small className="err" title={describeError(t, run.errorCode, run.errorParams)?.title}>
              {run.errorCode}
            </small>
          )}
        </>
      );
    } else if (run.currentStep) {
      const i = STEPS.findIndex((s) => s.key === run.currentStep);
      step = <b>{t.history.stepOf(i + 1, STEPS.length, t.steps[run.currentStep].label)}</b>;
    }

    let charge: string;
    if (billing?.charged != null) charge = money(billing.charged - billing.refunded);
    else if (run.status === "running" || run.status === "queued") charge = billing?.freeVideosHeld && !billing.held ? t.common.free : `${money(price)} / video`;
    else charge = money(0);

    return (
      <Link
        href={run.status === "success" ? `/runs/${run.id}/videos` : `/runs/${run.id}`}
        className="table__row"
        // Next tải trước trang (không gọi API) cho các dòng đang thấy: bấm là chuyển ngay, trang chỉ dựng một lần
        prefetch
        // tải trước dữ liệu run khi người dùng có ý định mở (dừng chuột trên dòng, chạm, focus), không phải mỗi lần lướt qua
        {...prefetchOnIntent(run.id)}
      >
        <span className="cell">
          <b>#{run.id}</b>
        </span>
        <span className="cell">
          <RunBadge status={run.status} />
        </span>
        <span className="cell">
          <b>{run.title ?? run.sourceUrl}</b>
          <small>{run.resumedFrom ? t.history.resumedFrom(run.resumedFrom) : run.title ? run.sourceUrl : ""}</small>
        </span>
        <span className="cell">{step}</span>
        {run.billing?.filesDeletedAt ? (
          <span className="cell cell--muted">{t.history.filesDeleted}</span>
        ) : (
          <span className={`cell${run.videoCount ? "" : " cell--muted"}`}>{run.videoCount ?? "—"}</span>
        )}
        <span className="cell">{charge}</span>
        <span className="cell">{run.status === "queued" ? "—" : duration(elapsed)}</span>
        <span className="cell cell--muted">{shortWhen(run.startedAt ?? run.createdAt, locale, t.history.yesterday)}</span>
      </Link>
    );
  }
}
