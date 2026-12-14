"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { PARAMS, type FinalVideoDto, type GuideKey, type RunDetailDto, type RunStorageDto } from "@media/shared";
import { api, ApiError } from "@/client/api";
import { useRunData } from "@/client/run-data";
import { useLocale, useT } from "@/i18n/client";
import { markGuideSeen, priceFor, storagePackActive, useAccount, useRequireSignIn } from "@/lib/account";
import { date, fileSize } from "@/lib/format";
import { KEEP_DAYS_FREE, KEEP_DAYS_PACK, money } from "@/lib/pricing";
import { GuideTour, type GuideStep } from "./GuideTour";
import { ReviewOkIcon, ReviewWarnIcon } from "./icons";
import { enumLabel, labelFor } from "./ProcessSettings";
import { RunTabs } from "./RunTabs";
import { RunHeading, RunSkeleton } from "./RunShell";
import { Badge, CopyButton, Dialog } from "./ui";

type Tab = "videos" | "settings";
const DAY = 86_400_000;

export function ResultsPage() {
  const t = useT();
  const locale = useLocale();
  const router = useRouter();
  const account = useAccount();
  useRequireSignIn();
  // dữ liệu dùng chung với tab Tiến độ (app/runs/[id]/layout.tsx): đổi tab không tải lại
  const { run, summary, error: runError, videos: data, videosError, reload } = useRunData();
  const error = runError ?? videosError;
  const [current, setCurrent] = useState(0);
  // Tải nhỏ giọt video: trình phát chính trước, rồi ảnh thu nhỏ của danh sách lần lượt từng cái (mỗi ảnh là một
  // thẻ <video>); mở cùng lúc cả chục video làm trang bị giật ngay sau khi mở
  const [thumbs, setThumbs] = useState(0);
  const allowThumbs = (n: number) => setThumbs((cur) => Math.max(cur, n));
  // "#settings" = tab "Cài đặt đã dùng" (mở từ tab Tiến độ); đọc ngay khi dựng để gạch chân trượt thẳng tới đó
  const [tab, setTab] = useState<Tab>(() => (typeof window !== "undefined" && window.location.hash === "#settings" ? "settings" : "videos"));
  const [cleaning, setCleaning] = useState(false);

  useEffect(() => {
    if (window.location.hash === "#settings") setTab("settings");
  }, []);

  // Mở trang mà còn hướng dẫn chưa xác nhận ở một video khác video đang chọn: chuyển sang video đó để hướng dẫn hiện
  // ngay (mặc định trang mở Video 1, vi phạm ở Video 3 thì người dùng có thể không bao giờ bấm tới). Chỉ một lần mỗi
  // lần mở trang, sau đó người dùng tự chọn video.
  const autoPicked = useRef(false);
  const guidesSeen = account?.user ? (account.user.guidesSeen ?? []) : undefined;
  useEffect(() => {
    if (autoPicked.current || !run || !data || !guidesSeen || data.videos.length === 0) return;
    autoPicked.current = true;
    const limits = runLimits(run);
    const pending = data.videos.map((v) => pendingGuides(v, limits, guidesSeen).length > 0);
    if (!pending[current] && pending.includes(true)) setCurrent(pending.indexOf(true));
  }, [run, data, guidesSeen, current]);
  // giữ URL khớp tab đang xem: tải lại trang / bấm Back từ tab Tiến độ thì về đúng tab
  const pickTab = (next: Tab) => {
    setTab(next);
    window.history.replaceState(window.history.state, "", next === "settings" ? "#settings" : window.location.pathname);
  };

  if (error) {
    return (
      <div className="main">
        <div className="content">
          <div className="banner banner--danger">
            <span>{error}</span>
          </div>
        </div>
      </div>
    );
  }
  // chưa đủ dữ liệu: khung xương; đầu trang + thanh tab thật nếu đã biết run (tóm tắt / chi tiết)
  // Tải nhỏ giọt: có danh sách video + tóm tắt run (từ trang Lịch sử / tải trước) là hiện luôn, không chờ chi tiết;
  // chỉ tab "Cài đặt đã dùng" và hộp thoại dọn dữ liệu cần chi tiết (params, context)
  const view = run ?? summary;
  if (!view || !data) return <RunSkeleton run={view} tab={tab} onPick={pickTab} />;

  const videos = data.videos;
  const total = videos.reduce((s, v) => s + v.sizeBytes, 0);
  const review = videos.filter((v) => v.warnings.length > 0).length;
  const keepDays = account && storagePackActive(account) ? KEEP_DAYS_PACK : KEEP_DAYS_FREE;
  const finishedAt = view.finishedAt ?? view.createdAt;
  const keptUntil = view.billing?.keptUntil ?? new Date(Date.parse(finishedAt) + keepDays * DAY).toISOString();
  const daysLeft = Math.max(0, Math.ceil((Date.parse(keptUntil) - Date.now()) / DAY));
  const billing = view.billing;
  const keys = billing?.keyMode ?? "own";
  const charged = (billing?.charged ?? 0) - (billing?.refunded ?? 0);
  const video = videos[Math.min(current, Math.max(0, videos.length - 1))];
  const overlaps = readOverlaps(video);
  const { sourceLimit, sharedLimit } = runLimits(run);
  // Đoạn trùng với video gốc quá mức: tô đỏ số giây thay cho dòng cảnh báo chữ. Chưa có tham số của run (mới có tóm
  // tắt) thì dựa vào cảnh báo trong báo cáo.
  const sourceOver =
    overlaps.source !== null &&
    (sourceLimit !== null ? overLimit(overlaps.source, sourceLimit) : !run && !!video?.warnings.some(isSourceWarning));
  const othersOver = overlaps.others.filter((o) => overLimit(o.seconds, sharedLimit));
  // cảnh báo đoạn trùng với video gốc đã hiện bằng số giây đỏ: không nhắc lại bằng chữ
  const textWarnings = (video?.warnings ?? []).filter((w) => overlaps.source === null || !isSourceWarning(w));
  // API cũ chưa có guidesSeen: coi như chưa xem hướng dẫn nào
  const pending = run && guidesSeen && video ? pendingGuides(video, { sourceLimit, sharedLimit }, guidesSeen) : [];
  const guides: GuideStep[] = [];
  if (tab === "videos") {
    const num = (s: number, digits = 2) => s.toLocaleString(locale, { minimumFractionDigits: digits, maximumFractionDigits: digits });
    if (pending.includes("overlap-source") && sourceLimit !== null) {
      guides.push({
        key: "overlap-source",
        anchor: "overlap-source",
        title: t.results.guideSourceTitle,
        body: t.results.guideSourceBody(num(overlaps.source ?? 0), sourceLimit.toLocaleString(locale)),
      });
    }
    if (pending.includes("overlap-videos") && sharedLimit !== null) {
      guides.push({
        key: "overlap-videos",
        anchor: "overlap-videos",
        title: t.results.guideVideosTitle,
        body: t.results.guideVideosBody(
          othersOver.map((o) => t.results.overlapVideo(o.index)).join(", "),
          sharedLimit.toLocaleString(locale),
        ),
      });
    }
  }

  const downloadAll = () => {
    // Chưa có endpoint zip: tải lần lượt từng file
    videos.forEach((v, i) => {
      setTimeout(() => {
        const a = document.createElement("a");
        a.href = api.fileUrl(view.id, v.name, true);
        a.download = v.name;
        document.body.appendChild(a);
        a.click();
        a.remove();
      }, i * 400);
    });
  };

  return (
    <div className="main">
      <div className="content">
        <div className="phead">
          <RunHeading run={view} />
          <div className="phead__actions">
            <button type="button" className="btn" disabled={!run} onClick={() => setCleaning(true)}>
              {t.results.cleanOrDelete}
            </button>
            {videos.length > 0 && (
              <button type="button" className="btn btn--primary" onClick={downloadAll}>
                {t.results.downloadAll(fileSize(total))}
              </button>
            )}
          </div>
        </div>

        <RunTabs runId={view.id} active={tab} onPick={pickTab} />

        <div className="card stats">
          <div className="stat">
            <span className="stat__label">{t.results.product}</span>
            <span className="stat__value stat__value--sm">{view.title ?? run?.context.title ?? "—"}</span>
          </div>
          <div className="stat">
            <span className="stat__label">{t.results.source}</span>
            <span className="stat__value">{run?.context.durationS ? `${Math.round(run.context.durationS)}s` : "—"}</span>
          </div>
          <div className="stat">
            <span className="stat__label">{t.results.count}</span>
            <span className="stat__value">{t.results.countValue(videos.length)}</span>
            <span className="stat__note">{t.results.readyReview(videos.length - review, review)}</span>
          </div>
          <div className="stat">
            <span className="stat__label">{t.results.charged}</span>
            <span className="stat__value">{money(charged)}</span>
            <span className="stat__note">{billing?.freeVideos && charged === 0 ? t.cost.acme : t.run.perVideo(videos.length, money(priceFor(keys)))}</span>
          </div>
          <div className="stat">
            <span className="stat__label">{t.results.keptUntil}</span>
            <span className="stat__value">{date(keptUntil, locale)}</span>
            <span className="stat__note">{t.results.daysLeft(daysLeft)}</span>
            {(run?.cleanedAt || billing?.partsKeptUntil) && (
              <span className="stat__note">
                {billing?.partsKeptUntil ? t.results.partsUntil(date(billing.partsKeptUntil, locale)) : t.results.partsCleaned}
              </span>
            )}
          </div>
        </div>

        {tab === "settings" ? (
          <section className="card">
            <div className="card__head">
              <h2 className="card__title">{t.results.settingsUsed}</h2>
            </div>
            <div className="settings-table">
              {!run && <span className="skel skel--text" style={{ width: 240, margin: "8px 0" }} />}
              {run && PARAMS.map((p) => {
                const v = run.params[p.key];
                if (v === undefined) return null;
                const shown = typeof v === "boolean" ? (v ? t.common.on : t.common.off) : p.kind === "enum" ? enumLabel(p.key, String(v), t) : String(v);
                return (
                  <div key={p.key}>
                    <span>{labelFor(p.key, t)}</span>
                    <b>{shown}</b>
                  </div>
                );
              })}
            </div>
          </section>
        ) : videos.length === 0 || !video ? (
          <section className="card">
            <p className="card__empty">{view.billing?.filesDeletedAt ? t.results.filesDeleted : t.results.noVideos}</p>
          </section>
        ) : (
          <section className="card preview">
            <div className="vlist">
              <span className="vlist__head">{t.results.listHead(videos.length, fileSize(total))}</span>
              {videos.map((v, i) => (
                <button key={v.name} type="button" className={`vitem${i === current ? " is-active" : ""}`} onClick={() => setCurrent(i)} aria-current={i === current}>
                  <span className="vthumb">
                    {/* #t=0.5: trình duyệt hiện khung hình giây 0,5 làm ảnh thu nhỏ */}
                    {i < thumbs && (
                      <video
                        src={`${api.fileUrl(view.id, v.name)}#t=0.5`}
                        preload="metadata"
                        muted
                        playsInline
                        tabIndex={-1}
                        onLoadedData={() => allowThumbs(i + 2)}
                        onError={() => allowThumbs(i + 2)}
                      />
                    )}
                  </span>
                  <span className="vitem__text">
                    <span className="vitem__n">{t.results.videoN(v.index ?? i + 1)}</span>
                    <span className="vitem__title">{v.title ?? v.name}</span>
                    <span className="vitem__meta">
                      {shortDuration(v.durationText)}
                      {fileSize(v.sizeBytes)}
                    </span>
                    {v.warnings.length > 0 ? (
                      <Badge tone="warning" small>
                        {t.results.needsReview(v.warnings.length)}
                      </Badge>
                    ) : (
                      <Badge tone="success" small>
                        {t.results.noWarnings}
                      </Badge>
                    )}
                  </span>
                </button>
              ))}
            </div>

            <div className="player">
              <video
                key={video.name}
                src={api.fileUrl(view.id, video.name)}
                controls
                playsInline
                preload="metadata"
                onLoadedMetadata={() => allowThumbs(1)}
                onError={() => allowThumbs(1)}
              />
            </div>

            <div className="vinfo">
              <div className="pager">
                <button type="button" className="btn" disabled={current === 0} onClick={() => setCurrent(current - 1)}>
                  {t.results.prev}
                </button>
                <span>
                  {current + 1} / {videos.length}
                </span>
                <button type="button" className="btn" disabled={current >= videos.length - 1} onClick={() => setCurrent(current + 1)}>
                  {t.results.next}
                </button>
                <span className="pager__gap" />
                <a className="btn" href={api.fileUrl(view.id, video.name, true)} download={video.name}>
                  {t.results.download(fileSize(video.sizeBytes))}
                </a>
              </div>
              <div>
                <span className="vinfo__eyebrow">{t.results.suggested(video.index ?? current + 1)}</span>
                <div className="vinfo__title-row">
                  <h2 className="vinfo__title">{video.title ?? video.name}</h2>
                  {video.title && <CopyButton text={video.title} label={t.results.copyTitle} />}
                </div>
                <p className="vinfo__file">
                  {video.name}
                  {video.durationText ? `  ·  ${video.durationText}` : ""}
                </p>
              </div>
              {video.angle && (
                <div>
                  <span className="vinfo__label">{t.results.angle}</span>
                  <p className="vinfo__angle">{video.angle}</p>
                </div>
              )}
              {(overlaps.source !== null || overlaps.others.length > 0) && (
                <Overlaps
                  source={overlaps.source}
                  sourceOver={sourceOver}
                  others={overlaps.others}
                  sourceLimit={sourceLimit}
                  sharedLimit={sharedLimit}
                  onPick={(index) => {
                    const at = videos.findIndex((v) => v.index === index);
                    if (at >= 0) setCurrent(at);
                  }}
                />
              )}
              {video.transcript && (
                <div className="vo">
                  <div className="vo__head">
                    {t.results.voiceover}
                    <CopyButton text={video.transcript} className="btn btn--sm" />
                  </div>
                  <p className="vo__text">{video.transcript}</p>
                  <span className="stat__note">{t.results.checkBefore}</span>
                </div>
              )}
              {textWarnings.length > 0 ? (
                <div className="review review--warn">
                  <ReviewWarnIcon />
                  <span>{t.results.reviewWarn(textWarnings.join(" · "))}</span>
                </div>
              ) : data.report && video.warnings.length === 0 ? (
                <div className="review review--ok">
                  <ReviewOkIcon />
                  <span>{t.results.reviewOk}</span>
                </div>
              ) : null}
            </div>
          </section>
        )}
      </div>

      {guides.length > 0 && <GuideTour steps={guides} onDone={(key) => void markGuideSeen(key).catch(() => undefined)} />}

      {cleaning && run && (
        <CleanDialog
          run={run}
          onClose={() => setCleaning(false)}
          onCleaned={() => {
            setCleaning(false);
            reload();
          }}
          onDeleted={() => router.push("/runs")}
        />
      )}
    </div>
  );
}

/** "12,3 giây, 14 cảnh" → "12,3 giây · " ; null → "" */
function shortDuration(text: string | null): string {
  if (!text) return "";
  const first = text.split(",").length > 2 ? text.split(",").slice(0, 2).join(",") : text.split(",")[0];
  return `${first?.trim()}  ·  `;
}

/** Cảnh báo "Đoạn giống hệt video gốc dài X giây ở …, quá mức cho phép …" của final_report.py (luôn tiếng Việt). */
function isSourceWarning(w: string): boolean {
  return w.startsWith("Đoạn giống hệt video gốc");
}

function overLimit(s: number, limit: number | null): boolean {
  return limit !== null && s > limit + 1e-6;
}

type Limits = { sourceLimit: number | null; sharedLimit: number | null };

function runLimits(run: RunDetailDto | null | undefined): Limits {
  return {
    sourceLimit: limitParam(run?.params.REORDER_SOURCE_RUN_MAX_S),
    sharedLimit: limitParam(run?.params.REORDER_MAX_SHARED_RUN_S),
  };
}

/** Hướng dẫn video này cần hiện: vượt mức tối đa của run mà tài khoản chưa xác nhận hướng dẫn đó. */
export function pendingGuides(video: FinalVideoDto, { sourceLimit, sharedLimit }: Limits, seen: readonly GuideKey[]): GuideKey[] {
  const { source, others } = readOverlaps(video);
  const keys: GuideKey[] = [];
  if (source !== null && overLimit(source, sourceLimit) && !seen.includes("overlap-source")) keys.push("overlap-source");
  if (others.some((o) => overLimit(o.seconds, sharedLimit)) && !seen.includes("overlap-videos")) keys.push("overlap-videos");
  return keys;
}

/** Mức tối đa (giây) từ tham số của run; 0 / thiếu = không giới hạn. */
function limitParam(v: unknown): number | null {
  return typeof v === "number" && v > 0 ? v : null;
}

/** Đoạn trùng của video; API cũ (chưa có hai trường này) hoặc báo cáo thiếu dòng → không có gì để hiện. */
function readOverlaps(video: FinalVideoDto | undefined): { source: number | null; others: FinalVideoDto["videoOverlaps"] } {
  const source = typeof video?.sourceOverlapS === "number" ? video.sourceOverlapS : null;
  const others = Array.isArray(video?.videoOverlaps) ? video.videoOverlaps : [];
  return { source, others };
}

/**
 * Đoạn trùng dài nhất của video (đọc từ stats.txt): với video gốc và với từng video khác của run.
 * Vượt mức tối đa của run thì tô đỏ (số giây với video gốc, nút của video khác); bấm một video khác để chuyển sang
 * xem video đó. `data-guide` đánh dấu chỗ hướng dẫn (GuideTour) chỉ vào.
 */
function Overlaps({ source, sourceOver, others, sourceLimit, sharedLimit, onPick }: {
  source: number | null;
  sourceOver: boolean;
  others: FinalVideoDto["videoOverlaps"];
  sourceLimit: number | null;
  sharedLimit: number | null;
  onPick: (index: number) => void;
}) {
  const t = useT();
  const locale = useLocale();
  const fmt = (s: number, digits = 2) =>
    t.results.overlapSeconds(s.toLocaleString(locale, { minimumFractionDigits: digits, maximumFractionDigits: digits }));
  const firstOver = others.find((o) => overLimit(o.seconds, sharedLimit))?.index;
  return (
    <div className="overlap">
      <span className="vinfo__label">{t.results.overlap}</span>
      {source !== null && (
        <div className="overlap__row">
          <span className="overlap__name">{t.results.overlapSource}</span>
          <span className={`overlap__value${sourceOver ? " is-over" : ""}`}>
            <span className="overlap__seconds" data-guide={sourceOver ? "overlap-source" : undefined}>
              {fmt(source)}
            </span>
            {sourceLimit !== null && <span className="overlap__limit"> · {t.results.overlapLimit(sourceLimit.toLocaleString(locale))}</span>}
          </span>
        </div>
      )}
      {others.length > 0 && (
        <div className="overlap__row overlap__row--top">
          <span className="overlap__name">
            {t.results.overlapOthers}
            {sharedLimit !== null && <span className="overlap__limit"> · {t.results.overlapLimit(sharedLimit.toLocaleString(locale))}</span>}
          </span>
          <div className="overlap__chips">
            {others.map((o) => (
              <button
                key={o.index}
                type="button"
                className={`overlap__chip${overLimit(o.seconds, sharedLimit) ? " is-over" : ""}`}
                data-guide={o.index === firstOver ? "overlap-videos" : undefined}
                onClick={() => onPick(o.index)}
              >
                {t.results.overlapVideo(o.index)} <b>{fmt(o.seconds)}</b>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

type Mode = "clean" | "delete";

export function CleanDialog({ run, onClose, onCleaned, onDeleted }: { run: RunDetailDto; onClose: () => void; onCleaned: () => void; onDeleted: () => void }) {
  const t = useT();
  const [storage, setStorage] = useState<RunStorageDto | null>(null);
  const [mode, setMode] = useState<Mode>(run.cleanedAt ? "delete" : "clean");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api.storage(run.id).then(
      (s) => {
        setStorage(s);
        if (s.cleanableBytes === 0) setMode("delete");
      },
      (e: Error) => setError(e.message),
    );
  }, [run.id]);

  const shared = storage?.sharedWith ?? [];
  const canClean = !!storage && !storage.busy && storage.cleanableBytes > 0;

  const confirm = async () => {
    setBusy(true);
    setError(null);
    try {
      if (mode === "clean") {
        await api.clean(run.id);
        onCleaned();
      } else {
        await api.remove(run.id);
        onDeleted();
      }
    } catch (e) {
      setError(e instanceof ApiError && e.status === 0 ? t.common.serverDown : (e as Error).message);
      setBusy(false);
    }
  };

  return (
    <Dialog onClose={() => !busy && onClose()} size="lg" labelledBy="clean-title">
      <h2 className="dialog__title" id="clean-title">
        {t.results.cleanTitle(run.id)}
      </h2>
      {!storage && !error && <p className="dialog__body">{t.common.loading}</p>}
      {storage && (
        <>
          <p className="dialog__body">{t.results.cleanIntro(storage.jobId, fileSize(storage.totalBytes), fileSize(storage.finalBytes))}</p>
          {storage.busy && (
            <div className="callout callout--warning">
              <span>{t.results.busy}</span>
            </div>
          )}
          <div role="radiogroup" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            <label className={`choice${mode === "clean" ? " is-selected" : ""}${canClean ? "" : " is-disabled"}`}>
              <input type="radio" name="clean-mode" checked={mode === "clean"} disabled={!canClean} onChange={() => setMode("clean")} />
              <span className="radio" />
              <span>
                <span className="choice__title">{t.results.cleanOption}</span>
                <p className="choice__body">{storage.cleanableBytes === 0 ? t.results.cleanedAlready : t.results.cleanOptionBody(fileSize(storage.cleanableBytes))}</p>
              </span>
            </label>
            <label className={`choice${mode === "delete" ? " is-selected" : ""}${storage.busy ? " is-disabled" : ""}`}>
              <input type="radio" name="clean-mode" checked={mode === "delete"} disabled={storage.busy} onChange={() => setMode("delete")} />
              <span className="radio" />
              <span>
                <span className="choice__title">{t.results.deleteOption}</span>
                <p className="choice__body">
                  {shared.length ? t.results.sharedNote(shared.map((x) => `#${x}`).join(", ")) : t.results.deleteOptionBody}
                </p>
              </span>
            </label>
          </div>
        </>
      )}
      {error && <p className="error-text">{error}</p>}
      <div className="dialog__actions">
        <button type="button" className="btn" disabled={busy} onClick={onClose}>
          {t.common.cancel}
        </button>
        <button
          type="button"
          className={`btn ${mode === "delete" ? "btn--danger" : "btn--primary"}`}
          disabled={busy || !storage || storage.busy || (mode === "clean" && !canClean)}
          onClick={confirm}
        >
          {busy ? t.results.working : mode === "clean" ? t.results.cleanUp : t.results.delete}
        </button>
      </div>
    </Dialog>
  );
}
