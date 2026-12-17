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
import { FeedbackForm, QuickRating } from "./Feedback";
import { GuideTour, type GuideStep } from "./GuideTour";
import { ReviewOkIcon } from "./icons";
import { VOICES } from "@/lib/voices";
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
  // form phản hồi đang mở ở video nào (tên file): mở từ dòng "Bạn thấy video này bị lỗi?" hoặc từ bước cuối hướng dẫn
  const [reportOpen, setReportOpen] = useState<string | null>(null);
  // đã xem một video / bấm tải về: lúc đó mới hỏi chấm sao (chấm trước khi xem thì không có nghĩa)
  const [engaged, setEngaged] = useState(false);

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
  // Video không có file (missing) không có gì để tải: thumbnail / trình phát của nó không bao giờ báo xong, nên tự cho
  // chuỗi tải nhỏ giọt đi tiếp qua nó
  useEffect(() => {
    if (!data) return;
    const shown = data.videos[Math.min(current, Math.max(0, data.videos.length - 1))];
    if (thumbs === 0 && shown?.missing) allowThumbs(1);
    if (thumbs > 0 && data.videos[thumbs - 1]?.missing) allowThumbs(thumbs + 1);
  }, [data, current, thumbs]);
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
  const present = videos.filter((v) => !v.missing);
  const missingCount = videos.length - present.length;
  const limits = runLimits(run);
  const isOver = (v: FinalVideoDto) => videoOver(v, limits, !run);
  const overCount = present.filter(isOver).length;
  const keepDays = account && storagePackActive(account) ? KEEP_DAYS_PACK : KEEP_DAYS_FREE;
  const finishedAt = view.finishedAt ?? view.createdAt;
  const keptUntil = view.billing?.keptUntil ?? new Date(Date.parse(finishedAt) + keepDays * DAY).toISOString();
  const daysLeft = Math.max(0, Math.ceil((Date.parse(keptUntil) - Date.now()) / DAY));
  const billing = view.billing;
  const keys = billing?.keyMode ?? "own";
  const charged = (billing?.charged ?? 0) - (billing?.refunded ?? 0);
  const video = videos[Math.min(current, Math.max(0, videos.length - 1))];
  const overlaps = readOverlaps(video);
  const { sourceLimit, sharedLimit } = limits;
  // Mọi cảnh báo hiện bằng hình, không bằng chữ: vượt mức trùng = màu đỏ, thiếu file = dấu chấm hỏi
  const sourceOver = !!video && sourceIsOver(video, limits, !run);
  const othersOver = overlaps.others.filter((o) => overLimit(o.seconds, sharedLimit));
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
    // bước cuối của mọi hướng dẫn: chỉ tới chỗ gửi phản hồi (form đang mở thì không cần)
    if (pending.includes("overlap-feedback") && reportOpen !== video?.name) {
      guides.push({
        key: "overlap-feedback",
        anchor: "video-feedback",
        title: t.feedback.guide.overlapTitle,
        body: t.feedback.guide.overlapBody,
        action: { label: t.feedback.guide.send, laterLabel: t.feedback.guide.later, run: () => video && setReportOpen(video.name) },
      });
    }
    if (pending.includes("missing-file") && video) {
      guides.push({
        key: "missing-file",
        anchor: "missing-file",
        title: t.feedback.guide.missingTitle(video.index ?? current + 1),
        body: t.feedback.guide.missingBody,
      });
    }
    if (pending.includes("missing-file-feedback")) {
      guides.push({
        key: "missing-file-feedback",
        anchor: "video-feedback",
        title: t.feedback.guide.missingCtaTitle,
        body: t.feedback.guide.missingCtaBody,
        action: { label: t.feedback.guide.send, laterLabel: t.feedback.guide.later, run: focusFeedback },
      });
    }
  }

  const firstMissing = videos.findIndex((v) => v.missing);
  const showRating = tab === "videos" && view.status === "success" && present.length > 0 && overCount === 0 && missingCount === 0;

  const downloadAll = () => {
    setEngaged(true);
    // Chưa có endpoint zip: tải lần lượt từng file
    present.forEach((v, i) => {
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
            {present.length > 0 && (
              <button type="button" className="btn btn--primary" onClick={downloadAll} data-guide="download-all">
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
            <span className="stat__note">
              {t.results.readyCount(present.length - overCount)}
              {overCount > 0 && <span className="stat__over">{` · ${t.results.overCount(overCount)}`}</span>}
              {missingCount > 0 && ` · ${t.results.missingCount(missingCount)}`}
            </span>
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

        {tab === "videos" && missingCount > 0 && (
          <div className="banner banner--warning missing-banner">
            <MissingMark size="sm" />
            <div className="missing-banner__text">
              <span className="banner__title">{t.feedback.missingBannerTitle(missingCount, videos.length)}</span>
              <span>{t.feedback.missingBannerBody}</span>
            </div>
            <button
              type="button"
              className="btn btn--sm"
              onClick={() => {
                if (firstMissing >= 0) setCurrent(firstMissing);
                focusFeedback();
              }}
            >
              {t.feedback.missingBannerCta}
            </button>
          </div>
        )}
        {showRating && <QuickRating key={view.id} runId={view.id} engaged={engaged} />}

        {tab === "settings" ? (
          <section className="card">
            <div className="card__head">
              <h2 className="card__title">{t.results.settingsUsed}</h2>
            </div>
            <div className="settings-table">
              {!run && <span className="skel skel--text" style={{ width: 240, margin: "8px 0" }} />}
              {run && PARAMS.map((p) => {
                const v = run.params[p.key];
                if (v === undefined || (p.devOnly && account?.user?.role !== "dev")) return null;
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
                  <span className={`vthumb${v.missing ? " vthumb--missing" : ""}`}>
                    {!v.missing && isOver(v) && (
                      <span className="vthumb__over" role="img" aria-label={t.results.overMark(v.index ?? i + 1)} />
                    )}
                    {v.missing ? (
                      <MissingMark size="sm" label={t.feedback.missingThumb(v.index ?? i + 1)} />
                    ) : (
                      /* #t=0.5: trình duyệt hiện khung hình giây 0,5 làm ảnh thu nhỏ */
                      i < thumbs && (
                      <video
                        src={`${api.fileUrl(view.id, v.name)}#t=0.5`}
                        preload="metadata"
                        muted
                        playsInline
                        tabIndex={-1}
                        onLoadedData={() => allowThumbs(i + 2)}
                        onError={() => allowThumbs(i + 2)}
                      />
                      )
                    )}
                  </span>
                  <span className="vitem__text">
                    <span className="vitem__n">{t.results.videoN(v.index ?? i + 1)}</span>
                    <span className="vitem__title">{v.title ?? v.name}</span>
                    <span className="vitem__meta">
                      {shortDuration(v.durationText)}
                      {v.missing ? t.feedback.missingFile : fileSize(v.sizeBytes)}
                    </span>
                    {!v.missing && !isOver(v) && (
                      <Badge tone="success" small>
                        {t.results.noWarnings}
                      </Badge>
                    )}
                  </span>
                </button>
              ))}
            </div>

            <div className={`player${video.missing ? " player--missing" : ""}`}>
              {video.missing ? (
                <div className="player__missing" data-guide="missing-file">
                  <MissingMark size="lg" />
                  <b>{t.feedback.missingPlayer}</b>
                  <span>{t.feedback.missingPlayerBody}</span>
                </div>
              ) : (
                <video
                  key={video.name}
                  src={api.fileUrl(view.id, video.name)}
                  controls
                  playsInline
                  preload="metadata"
                  onLoadedMetadata={() => allowThumbs(1)}
                  onError={() => allowThumbs(1)}
                  onPlay={() => setEngaged(true)}
                />
              )}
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
                {video.missing ? (
                  <button type="button" className="btn" disabled>
                    {t.feedback.missingFile}
                  </button>
                ) : (
                  <a className="btn" href={api.fileUrl(view.id, video.name, true)} download={video.name} onClick={() => setEngaged(true)}>
                    {t.results.download(fileSize(video.sizeBytes))}
                  </a>
                )}
              </div>
              <div>
                <span className="vinfo__eyebrow">{t.results.suggested(video.index ?? current + 1)}</span>
                <div className="vinfo__title-row">
                  <h2 className="vinfo__title">{video.title ?? video.name}</h2>
                  {video.title && <CopyButton text={video.title} label={t.results.copyTitle} />}
                </div>
                <p className="vinfo__file">
                  {video.missing ? t.feedback.missingFile : video.name}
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
                  {video.voice && <VoiceChip voice={video.voice} />}
                  <p className="vo__text">{video.transcript}</p>
                  <span className="stat__note">{t.results.checkBefore}</span>
                </div>
              )}
              {data.report && !video.missing && !isOver(video) && (
                <div className="review review--ok">
                  <ReviewOkIcon />
                  <span>{t.results.reviewOk}</span>
                </div>
              )}
              {/* video thiếu file: form mở sẵn ngay dưới mô tả; video có file: gọn trong một dòng, bấm mới mở */}
              {video.missing ? (
                <FeedbackForm
                  key={`${view.id}-${video.name}`}
                  runId={view.id}
                  videoIndex={video.index ?? current + 1}
                  trigger="missing"
                  presetIssues={["missing_video"]}
                  guide="video-feedback"
                />
              ) : (
                <ReportProblem
                  key={`${view.id}-${video.name}`}
                  runId={view.id}
                  videoIndex={video.index ?? current + 1}
                  over={isOver(video)}
                  open={reportOpen === video.name}
                  setOpen={(open) => setReportOpen(open ? video.name : null)}
                />
              )}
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

/** Dấu chấm hỏi thay cho video không có file. */
function MissingMark({ size, label }: { size: "sm" | "lg"; label?: string }) {
  return (
    <span className={`missing-mark missing-mark--${size}`} role={label ? "img" : undefined} aria-label={label} aria-hidden={label ? undefined : true}>
      ?
    </span>
  );
}

/**
 * Video có file: một dòng "Bạn thấy video này bị lỗi?", bấm thì mở form phản hồi. Video vượt mức trùng: form hỏi về
 * cảnh báo (trigger overlap). `data-guide="video-feedback"`: bước cuối hướng dẫn chỉ vào đây.
 */
function ReportProblem({ runId, videoIndex, over, open, setOpen }: { runId: number; videoIndex: number; over: boolean; open: boolean; setOpen: (open: boolean) => void }) {
  const t = useT();
  if (open) {
    return (
      <FeedbackForm
        runId={runId}
        videoIndex={videoIndex}
        trigger={over ? "overlap" : "manual"}
        presetIssues={over ? ["overlap_disagree"] : []}
        onClose={() => setOpen(false)}
        guide="video-feedback"
      />
    );
  }
  return (
    <button type="button" className={`report-problem${over ? " report-problem--over" : ""}`} onClick={() => setOpen(true)} data-guide="video-feedback">
      <span className="report-problem__icon" aria-hidden>
        ?
      </span>
      <span>{t.feedback.title}</span>
      <span className="report-problem__go" aria-hidden>
        →
      </span>
    </button>
  );
}

/** Cảnh báo "Đoạn giống hệt video gốc dài X giây ở …, quá mức cho phép …" của final_report.py (luôn tiếng Việt). */
function isSourceWarning(w: string): boolean {
  return w.startsWith("Đoạn giống hệt video gốc");
}

/**
 * Đoạn trùng với video gốc vượt mức tối đa của run. Chưa có tham số của run (`summaryOnly`: mới có tóm tắt) thì dựa vào
 * cảnh báo trong báo cáo; cảnh báo đó không bao giờ hiện thành chữ.
 */
function sourceIsOver(v: FinalVideoDto, { sourceLimit }: Limits, summaryOnly: boolean): boolean {
  const { source } = readOverlaps(v);
  if (source === null) return false;
  return sourceLimit !== null ? overLimit(source, sourceLimit) : summaryOnly && v.warnings.some(isSourceWarning);
}

/** Video vượt mức trùng (với video gốc hoặc với một video khác): đánh dấu đỏ trong danh sách. */
function videoOver(v: FinalVideoDto, limits: Limits, summaryOnly: boolean): boolean {
  return sourceIsOver(v, limits, summaryOnly) || readOverlaps(v).others.some((o) => overLimit(o.seconds, limits.sharedLimit));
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

/**
 * Hướng dẫn video này cần hiện, theo thứ tự, mà tài khoản chưa xác nhận: vượt mức trùng (rồi bước chỉ tới chỗ gửi
 * phản hồi), hoặc thiếu file final (chỉ vào video, rồi tới form phản hồi).
 */
export function pendingGuides(video: FinalVideoDto, { sourceLimit, sharedLimit }: Limits, seen: readonly GuideKey[]): GuideKey[] {
  const keys: GuideKey[] = [];
  const want = (k: GuideKey) => !seen.includes(k) && keys.push(k);
  if (video.missing) {
    want("missing-file");
    want("missing-file-feedback");
    return keys;
  }
  const { source, others } = readOverlaps(video);
  const sourceOver = source !== null && overLimit(source, sourceLimit);
  const othersOver = others.some((o) => overLimit(o.seconds, sharedLimit));
  if (sourceOver) want("overlap-source");
  if (othersOver) want("overlap-videos");
  if (sourceOver || othersOver) want("overlap-feedback");
  return keys;
}

/** Cuộn tới form phản hồi của video đang xem và đặt focus vào sao đầu tiên. */
function focusFeedback() {
  requestAnimationFrame(() => {
    const form = document.querySelector<HTMLElement>('[data-guide="video-feedback"]');
    form?.scrollIntoView({ block: "center", behavior: "smooth" });
    form?.querySelector<HTMLElement>('[role="radio"], button')?.focus({ preventScroll: true });
  });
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

/** Giọng đọc lời thoại của video: tên giọng kèm mô tả ngắn (danh sách giọng ở Cài đặt xử lý). */
function VoiceChip({ voice }: { voice: string }) {
  const t = useT();
  const locale = useLocale();
  const known = VOICES.find((v) => v.name.toLowerCase() === voice.toLowerCase());
  return (
    <span className="vo__voice" data-voice={voice}>
      <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden>
        <rect x="5.5" y="1.5" width="5" height="8" rx="2.5" stroke="currentColor" strokeWidth="1.4" />
        <path d="M3 7.5a5 5 0 0 0 10 0M8 12.5v2" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
      </svg>
      {t.results.voice}: <b>{known?.name ?? voice}</b>
      {known && <span className="vo__voice-desc">· {known[locale]}</span>}
    </span>
  );
}
