"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { cancelFee, errorKind, FREE_CANCELS_PER_WEEK, isAiOutputError, isGeminiStep, lighterParams, PARAMS, runsLeft, STEPS, type GuideKey, type ParamValues, type RunDetailDto, type RunQueueDto, type RunStepDto, type StepKey } from "@media/shared";
import { api, ApiError } from "@/client/api";
import { useNow, type LogLine } from "@/client/hooks";
import { rememberRun } from "@/client/run-cache";
import { useRunData } from "@/client/run-data";
import { useLocale, useT } from "@/i18n/client";
import { markGuideSeen, priceFor, refreshAccount, storagePackActive, useAccount, useRequireSignIn, type AccountState } from "@/lib/account";
import { apiErrorText, describeError } from "@/lib/errors";
import { duration, time } from "@/lib/format";
import { money } from "@/lib/pricing";
import { FeedbackForm } from "./Feedback";
import { GuideTour, type GuideStep } from "./GuideTour";
import { ConnectorIcon, StatusDone, StatusFailed, StatusRunning, StepIcon, StopIcon } from "./icons";
import { RunTabs } from "./RunTabs";
import { RunHeading, RunSkeleton } from "./RunShell";
import { formFromValues, labelFor, ProcessSettingsPanel, showValue, type Form } from "./ProcessSettings";
import { Dialog, StepBadge } from "./ui";

const FINISHED = ["success", "failed", "cancelled", "interrupted"];
/** Ghi chú tiến độ từ script là mã + tham số ("split.cut 3 12"): dịch theo ngôn ngữ đang dùng. Mã lạ: hiện nguyên văn. */
function progressNote(t: ReturnType<typeof useT>, raw: string): string {
  const [key = "", ...args] = raw.split(" ");
  const fmt = t.progress[key];
  return fmt ? fmt(...args) : raw;
}

const isDone = (s: RunStepDto) => s.status === "success" || s.status === "reused";
/** Lần chạy thứ mấy của bước trong chuỗi chạy tiếp: các run trước + số lần trong run này. */
const attemptNo = (run: RunDetailDto, s: RunStepDto) => (run.retry?.prior?.[s.key] ?? 0) + (s.attempts ?? 1);

export function RunPage({ id }: { id: number }) {
  const t = useT();
  const locale = useLocale();
  const router = useRouter();
  const account = useAccount();
  useRequireSignIn();
  const { run, summary, error, logs, replace } = useRunData();
  const [picked, setPicked] = useState<StepKey | null>(null);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  // hộp thoại "đã hết lượt chạy lại": tự mở khi run bị khoá, đóng được (vẫn còn nút trên trang)
  const [showBlocked, setShowBlocked] = useState(true);
  // form báo lỗi của run lỗi (mở từ banner, ô lỗi của bước, hoặc bước cuối hướng dẫn)
  const [reporting, setReporting] = useState(false);
  const reportRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (reporting) reportRef.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [reporting]);

  const active = run?.status === "running" || run?.status === "queued";
  const now = useNow(!!active);

  // Phí nếu bấm huỷ lúc này (server tính lại lúc bấm, BillingService.settleCancel): mỗi bước Gemini của chính run đã
  // xong mất một khoản, trừ khi còn lượt huỷ miễn phí của tuần. Chỉ run dùng key của Acme. null: huỷ không mất gì.
  const geminiDone = run ? run.steps.filter((s) => s.status === "success" && isGeminiStep(s.key)).length : 0;
  const freeCancelsLeft = account?.wallet?.freeCancelsLeft ?? 0;
  const cancelQuote =
    active && geminiDone > 0 && run?.billing?.keyMode === "acme"
      ? { fee: freeCancelsLeft > 0 ? 0 : cancelFee(geminiDone), freeLeft: freeCancelsLeft, steps: geminiDone }
      : null;
  // huỷ tốn một lượt miễn phí hoặc tiền: hỏi lại trước, nói rõ mất gì và còn bao nhiêu lượt
  const [confirmCancel, setConfirmCancel] = useState(false);

  // Run kết thúc: server đã tính phí / nhả credit giữ chỗ, tải lại số dư trên header
  const ended = !!run && !active;
  useEffect(() => {
    if (ended) void refreshAccount();
  }, [ended]);


  // Run chạy xong ngay trước mắt người dùng (trang đã thấy nó đang chạy): mở luôn tab Video.
  // Mở lại một run đã xong thì ở lại trang tiến độ, xem video qua nút "Xem n video" / tab Video.
  const sawActive = useRef(false);
  const status = run?.status;
  useEffect(() => {
    if (status === "running" || status === "queued") sawActive.current = true;
    else if (status === "success" && sawActive.current) {
      sawActive.current = false;
      router.push(`/runs/${id}/videos`);
    }
  }, [status, id, router]);

  const selected: StepKey | null = useMemo(() => {
    if (!run) return null;
    if (picked) return picked;
    const running = run.steps.find((s) => s.status === "running");
    const waiting = run.steps.find((s) => s.waitingFor);
    const failed = run.steps.find((s) => s.status === "failed" || s.status === "cancelled");
    const last = [...run.steps].reverse().find(isDone);
    return (running ?? waiting ?? failed ?? last ?? run.steps[0])?.key ?? null;
  }, [run, picked]);
  // khoá hỏi lại: run đang chờ trong hàng đợi run, hoặc bước nào đang chờ suất gì (đổi bước thì hỏi lại ngay)
  const waitingStep = run?.steps.find((s) => s.waitingFor);
  const queue = useRunQueue(id, run?.status === "queued" ? "run" : waitingStep ? `${waitingStep.key}:${waitingStep.waitingFor}` : null);

  if (error) {
    return (
      <div className="main">
        <div className="content">
          <div className="banner banner--danger">
            <span className="banner__title">{t.run.notFound}</span>
            <span>{error}</span>
          </div>
          <div>
            <Link href="/runs" className="btn">
              ← {t.run.history}
            </Link>
          </div>
        </div>
      </div>
    );
  }
  // chưa có chi tiết: khung xương, đầu trang vẽ luôn từ tóm tắt nếu có (client/run-cache.ts)
  if (!run) return <RunSkeleton run={summary} tab="progress" />;

  const finished = FINISHED.includes(run.status);
  const filesGone = !!run.billing?.filesDeletedAt;
  // đã dọn (chỉ còn final) hoặc mất hết file: không chạy tiếp từ giữa được nữa
  const cleaned = !!run.cleanedAt || filesGone;
  const doneCount = run.steps.filter(isDone).length;
  const resumeIndex = STEPS.findIndex((s) => !run.steps.find((x) => x.key === s.key && isDone(x)));
  // Giới hạn chạy lại bước Gemini (retry.ts): chỉ áp dụng khi run chưa thành công; run thành công thì chạy lại = chuỗi mới
  const limited = run.status !== "success";
  const blockedStep = limited ? run.retry.blockedStep : null;
  const overLimitFrom = (i: number) => limited && STEPS.slice(i).some((s) => runsLeft(run.retry, s.key) <= 0);
  const canStartAt = (key: StepKey) => {
    const i = STEPS.findIndex((s) => s.key === key);
    return finished && !cleaned && i > 0 && run.steps.slice(0, i).every(isDone) && !overLimitFrom(i);
  };
  const resumeKey = resumeIndex >= 0 ? STEPS[resumeIndex]!.key : null;
  const canResume = finished && run.status !== "success" && !cleaned && resumeIndex > 0 && !overLimitFrom(resumeIndex);
  const resumeLeft = resumeKey && limited ? runsLeft(run.retry, resumeKey) : Infinity;
  const homeAgain = `/?url=${encodeURIComponent(run.sourceUrl)}&from=${run.id}&settings=1`;
  // Hết lượt nhưng lần lỗi cuối còn video đạt: cho "tiếp tục với các video đạt" (không gọi Gemini, retry.ts)
  const blockedParams = blockedStep ? run.steps.find((s) => s.key === blockedStep)?.errorParams : null;
  const salvage =
    blockedParams && typeof blockedParams.good === "number" && blockedParams.good > 0 && !cleaned
      ? { good: blockedParams.good, total: Number(blockedParams.total) || blockedParams.good }
      : null;
  const salvageRun = () => act(() => api.resume(run.id, { salvage: true }));
  const step = run.steps.find((s) => s.key === selected) ?? run.steps[0]!;
  const elapsed = run.status === "running" && run.startedAt ? now - Date.parse(run.startedAt) : run.durationMs;
  const videos = run.videoCount ?? run.result?.videos.length ?? 0;
  const failedStep = run.steps.find((s) => s.status === "failed");
  const failedError = failedStep ? describeError(t, failedStep.errorCode ?? run.errorCode, failedStep.errorCode ? failedStep.errorParams : run.errorParams) : null;
  // Lỗi hệ thống (không phải key / link / cấu hình của người dùng): mời báo lỗi rõ hơn, kèm hướng dẫn lần đầu
  const failedKind = failedStep ? errorKind(failedStep.errorCode ?? run.errorCode, run.billing?.keyMode) : null;
  const report = () => {
    setPicked(failedStep?.key ?? null);
    setReporting(true);
  };
  // Hướng dẫn lần đầu gặp run lỗi do hệ thống: chỉ vào bước lỗi, rồi tới nút báo lỗi. Không chồng lên hộp thoại khác.
  const guidesSeen = account?.user ? (account.user.guidesSeen ?? []) : undefined;
  const guides: GuideStep[] = [];
  if (run.status === "failed" && failedStep && failedKind === "system" && guidesSeen && !reporting && !editing && !(blockedStep && showBlocked)) {
    const want = (k: GuideKey) => !guidesSeen.includes(k);
    if (want("run-failed")) guides.push({ key: "run-failed", anchor: "run-failed", title: t.feedback.guide.failedTitle, body: t.feedback.guide.failedBody });
    if (want("run-failed-feedback")) {
      guides.push({
        key: "run-failed-feedback",
        anchor: "run-failed-feedback",
        title: t.feedback.guide.failedCtaTitle,
        body: t.feedback.guide.failedCtaBody,
        action: { label: t.feedback.guide.send, laterLabel: t.feedback.guide.later, run: report },
      });
    }
  }

  const act = async (fn: () => Promise<RunDetailDto | void>) => {
    setBusy(true);
    setActionError(null);
    try {
      const next = await fn();
      void refreshAccount();
      if (next && next.id !== run.id) {
        rememberRun(next);
        router.push(`/runs/${next.id}`);
      }
      else if (next) replace(next);
    } catch (e) {
      setActionError(apiErrorText(t, e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="main">
      <div className="content">
        <div className="phead">
          <RunHeading run={run} />
          <div className="phead__actions">
            {active && (
              <button
                type="button"
                className="btn btn--danger"
                disabled={busy}
                title={run.billing?.keyMode === "acme" ? t.run.cancelPolicy(money(cancelFee(1)), FREE_CANCELS_PER_WEEK) : undefined}
                onClick={() => (cancelQuote ? setConfirmCancel(true) : act(() => api.cancel(run.id)))}
              >
                {busy ? t.run.cancelling : t.run.cancel}
                {!busy && run.billing?.keyMode === "acme" && (
                  // key của Acme: luôn cho thấy còn mấy lượt huỷ miễn phí, kể cả khi huỷ lúc này chưa mất gì
                  <span className="btn__note" data-testid="cancel-fee">
                    {!cancelQuote
                      ? t.run.cancelNoCost(freeCancelsLeft, FREE_CANCELS_PER_WEEK)
                      : cancelQuote.fee > 0
                        ? t.run.cancelLose(money(cancelQuote.fee))
                        : t.run.cancelFree(cancelQuote.freeLeft, FREE_CANCELS_PER_WEEK)}
                  </span>
                )}
                <StopIcon />
              </button>
            )}
            {canResume && (
              <>
                <button type="button" className="btn btn--primary" disabled={busy} onClick={() => act(() => api.resume(run.id))}>
                  {t.run.resumeFrom(resumeIndex + 1)}
                  {Number.isFinite(resumeLeft) ? t.run.triesLeft(resumeLeft) : ""}
                </button>
                <button type="button" className="btn" disabled={busy} onClick={() => setEditing(true)}>
                  {t.run.editResume}
                </button>
              </>
            )}
            {run.status === "success" && (
              <Link href={`/runs/${run.id}/videos`} className="btn btn--primary" prefetch>
                {t.run.viewVideos(videos)}
              </Link>
            )}
            {blockedStep ? (
              <>
                <Link href={homeAgain} className={`btn${salvage ? "" : " btn--primary"}`}>
                  {t.run.blockedBanner}
                </Link>
                {salvage && (
                  <button type="button" className="btn btn--primary" disabled={busy} onClick={salvageRun}>
                    {t.run.salvageCta(salvage.good, salvage.total)}
                  </button>
                )}
              </>
            ) : (
              finished && (
                <button type="button" className="btn" disabled={busy} onClick={() => act(() => api.rerun(run.id))}>
                  {run.status === "success" ? t.run.rerun : t.run.rerunStart}
                </button>
              )
            )}
          </div>
        </div>

        {run.status === "success" && <RunTabs runId={run.id} active="progress" />}

        {actionError && (
          <div className="banner banner--danger" role="alert">
            <span>{actionError}</span>
          </div>
        )}

        {filesGone ? (
          <div className="banner banner--warning">
            <span className="banner__title">{t.run.filesDeletedTitle}</span>
            <span>{t.run.filesDeletedBody}</span>
          </div>
        ) : (
          finished &&
          run.status !== "success" &&
          run.cleanedAt && (
            <div className="banner">
              <span className="banner__title">{t.run.cleanedTitle}</span>
              <span>{t.run.cleanedBody}</span>
            </div>
          )
        )}

        <Summary run={run} account={account} elapsed={elapsed} doneCount={doneCount} queue={queue} />

        {active && (
          <div className="banner">
            <span className="banner__title">{t.run.leaveTitle}</span>
            <span>{t.run.leaveBody}</span>
          </div>
        )}
        {run.status === "failed" && failedStep && (
          <div className="banner banner--danger">
            <span className="banner__title">{t.run.stoppedAt(failedStep.order + 1, t.steps[failedStep.key].label)}</span>
            {failedError ? (
              <span>
                <code className="err-code">{failedError.code}</code> {failedError.title}
              </span>
            ) : (
              run.errorMessage && <span>{run.errorMessage}</span>
            )}
            {!blockedStep && (failedError?.help || failedStep.order > 0) && (
              <span>
                {failedError?.help ? `${failedError.help} ` : ""}
                {failedStep.order > 0 ? t.run.keptSteps(failedStep.order) : ""}
              </span>
            )}
            {!blockedStep && isGeminiStep(failedStep.key) && (
              <span>{t.run.retryHint(t.steps[failedStep.key].label, runsLeft(run.retry, failedStep.key), run.retry.limit)}</span>
            )}
            {blockedStep && (
              <span>
                <b>{t.run.blockedTitle(t.steps[blockedStep].label, run.retry.limit)}.</b> {t.run.blockedBody(run.retry.limit)}
              </span>
            )}
            {!reporting && (
              <span className={`banner__report${failedKind === "system" ? " is-system" : ""}`}>
                <button type="button" className={`btn btn--sm${failedKind === "system" ? " btn--primary" : ""}`} data-guide="run-failed-feedback" onClick={report}>
                  {t.feedback.reportFailed}
                </button>
                {failedKind === "system" && <span>{t.feedback.reportFailedHint}</span>}
              </span>
            )}
          </div>
        )}
        {run.status === "failed" && failedStep && reporting && (
          <div ref={reportRef}>
            <FeedbackForm
              runId={run.id}
              videoIndex={null}
              trigger="run_failed"
              stepKey={failedStep.key}
              stepLabel={t.steps[failedStep.key].label}
              presetIssues={failedKind === "system" ? ["should_have_worked"] : []}
              onClose={() => setReporting(false)}
            />
          </div>
        )}
        {confirmCancel && cancelQuote && active && (
          <Dialog onClose={() => setConfirmCancel(false)} size="sm" labelledBy="cancel-title">
            <h2 className="dialog__title" id="cancel-title">
              {t.run.cancelConfirmTitle}
            </h2>
            <p className="dialog__body" data-testid="cancel-confirm">
              {cancelQuote.fee > 0
                ? t.run.cancelConfirmFee(cancelQuote.steps, money(cancelQuote.fee), FREE_CANCELS_PER_WEEK)
                : t.run.cancelConfirmFree(cancelQuote.steps, cancelQuote.freeLeft, FREE_CANCELS_PER_WEEK, money(cancelFee(1)))}
            </p>
            <div className="dialog__actions">
              <button type="button" className="btn" onClick={() => setConfirmCancel(false)}>
                {t.run.keepRunning}
              </button>
              <button
                type="button"
                className="btn btn--danger"
                disabled={busy}
                onClick={() => {
                  setConfirmCancel(false);
                  void act(() => api.cancel(run.id));
                }}
              >
                {cancelQuote.fee > 0 ? t.run.cancelPay(money(cancelQuote.fee)) : t.run.cancelUseFree}
              </button>
            </div>
          </Dialog>
        )}
        {(run.status === "cancelled" || run.status === "interrupted") && (
          <div className={`banner${run.status === "interrupted" ? " banner--warning" : ""}`}>
            <span className="banner__title">{run.status === "interrupted" ? t.status.run.interrupted : t.run.cancelledTitle}</span>
            <span>
              {run.status === "interrupted"
                ? describeError(t, "E_INTERRUPTED")!.title
                : run.billing?.charged
                  ? t.run.cancelledCharged(money(run.billing.charged - run.billing.refunded), run.billing.cancelGeminiSteps ?? 0)
                  : run.billing?.cancelFree
                    ? t.run.cancelledFreeUsed(account?.wallet?.freeCancelsLeft ?? 0)
                    : t.run.cancelledBody}
            </span>
          </div>
        )}
        {run.status === "success" && (
          <div className="banner banner--success">
            <span className="banner__title">{t.run.readyTitle(videos)}</span>
            <span>{t.run.readyBody(account && storagePackActive(account) ? 30 : 7)}</span>
          </div>
        )}

        <Workflow run={run} selected={step.key} onSelect={setPicked} now={now} queue={queue} />

        <StepDetail
          run={run}
          step={step}
          queue={queue}
          live={logs[step.key] ?? []}
          now={now}
          busy={busy}
          canStart={canStartAt(step.key)}
          left={limited && isGeminiStep(step.key) ? runsLeft(run.retry, step.key) : null}
          onStart={() => act(() => api.resume(run.id, { fromStep: step.key }))}
          onReport={run.status === "failed" && !reporting ? report : undefined}
        />
      </div>

      {blockedStep && showBlocked && (
        <BlockedDialog
          run={run}
          step={blockedStep}
          href={homeAgain}
          salvage={salvage}
          busy={busy}
          onSalvage={salvageRun}
          onClose={() => setShowBlocked(false)}
        />
      )}
      {guides.length > 0 && <GuideTour steps={guides} onDone={(key) => void markGuideSeen(key).catch(() => undefined)} />}
      {editing && <EditResume run={run} account={account} onClose={() => setEditing(false)} onDone={(next) => router.push(`/runs/${next.id}`)} />}
    </div>
  );
}

/** Run đang chờ: hỏi vị trí trong hàng đợi mỗi 10 giây (vị trí đổi khi run khác chạy xong, không có sự kiện SSE). */
/**
 * Run đang chờ ở đâu: trong hàng đợi run, hoặc bước hiện tại đang chờ suất CPU / Gemini… Chỉ hỏi server khi run
 * đang chờ (run "queued" hoặc có bước `waitingFor`), 10 giây một lần.
 */
function useRunQueue(id: number, waiting: string | null): RunQueueDto | null {
  const [queue, setQueue] = useState<RunQueueDto | null>(null);
  useEffect(() => {
    if (!waiting) {
      setQueue(null);
      return;
    }
    let alive = true;
    const load = () =>
      api.queue(id).then(
        (r) => alive && setQueue(r.queue),
        () => undefined,
      );
    void load();
    const timer = setInterval(load, 10_000);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [id, waiting]);
  return queue;
}

function Summary({ run, account, elapsed, doneCount, queue }: { run: RunDetailDto; account: AccountState | null; elapsed: number | null; doneCount: number; queue: RunQueueDto | null }) {
  const t = useT();
  const position = queue?.kind === "run" ? queue.position : null;
  const billing = run.billing;
  const keys = billing?.keyMode ?? "own";
  const price = priceFor(keys);
  const videos = run.videoCount ?? run.result?.videos.length ?? 0;
  const maxVideos = typeof run.params.REORDER_TARGET_VIDEOS === "number" ? run.params.REORDER_TARGET_VIDEOS : 0;
  const ctx = run.context;

  let charge: { label: string; value: string; note: string };
  if (run.status === "success") {
    const amount = (billing?.charged ?? 0) - (billing?.refunded ?? 0);
    charge = { label: t.run.charged, value: money(amount), note: billing?.freeVideos && amount === 0 ? t.cost.acme : t.run.perVideo(videos, money(price)) };
  } else if ((run.status === "running" || run.status === "queued") && billing && billing.plannedVideos !== null) {
    // Gemini đã chốt số video: khoản giữ chỗ đã hạ theo kế hoạch (BillingService.applyPlan)
    charge = {
      label: t.run.estCharge,
      value: billing.held === 0 && billing.freeVideosHeld > 0 ? t.common.free : money(billing.held),
      note: t.run.planned(billing.plannedVideos, billing.freeVideosHeld, money(price)),
    };
  } else if (run.status === "running" || run.status === "queued") {
    charge = {
      label: t.run.estCharge,
      value: billing && billing.held === 0 && billing.freeVideosHeld > 0 ? t.common.free : billing?.held ? t.run.upTo(money(billing.held)) : maxVideos > 0 ? t.run.upTo(money(maxVideos * price)) : `${money(price)} / video`,
      note: t.run.chargedAtEnd,
    };
  } else if (run.status === "cancelled" && billing?.cancelGeminiSteps) {
    const amount = (billing.charged ?? 0) - billing.refunded;
    charge = { label: t.run.charged, value: money(amount), note: billing.cancelFree ? t.run.cancelFreeNote : t.run.cancelFeeNote(billing.cancelGeminiSteps) };
  } else {
    charge = { label: t.run.charge, value: money(0), note: t.run.failedFree };
  }

  return (
    <div className="card stats">
      <div className="stat">
        <span className="stat__label">{run.status === "success" ? t.run.totalTime : t.run.elapsed}</span>
        <span className="stat__value">{run.status === "queued" ? t.history.waitingSlot : duration(elapsed)}</span>
        {run.status === "queued" && position !== null && <span className="stat__note" data-testid="queue-position">{t.run.queuePosition(position)}</span>}
      </div>
      <div className="stat">
        <span className="stat__label">{t.run.progress}</span>
        <span className="stat__value">{t.run.stepsOf(doneCount, run.steps.length)}</span>
      </div>
      <div className="stat">
        <span className="stat__label">{t.run.source}</span>
        <span className="stat__value">{ctx.durationS ? `${Math.round(ctx.durationS)}s` : "—"}</span>
        {(run.title ?? ctx.title) && <span className="stat__note">{run.title ?? ctx.title}</span>}
      </div>
      <div className="stat">
        <span className="stat__label">{t.run.keys}</span>
        <span className="stat__value">{keys === "acme" ? t.run.acmeKeys : t.run.yourKeys}</span>
        <span className="stat__note">{run.probe ? t.run.probeNote : t.run.keysNote}</span>
      </div>
      <div className="stat">
        <span className="stat__label">{charge.label}</span>
        <span className="stat__value">{run.probe ? money(0) : charge.value}</span>
        <span className="stat__note">{run.probe ? t.run.probeNote : charge.note}</span>
      </div>
      {run.aiCost && (
        // chỉ API trả trường này cho tài khoản Dev và admin: người dùng thường chỉ thấy số tiền bị trừ
        <div className="stat stat--wide" data-testid="ai-cost">
          <span className="stat__label">{t.run.aiCost}</span>
          <span className="stat__value">{money(run.aiCost.vnd)}</span>
          <span className="stat__note">
            {t.run.aiCostCalls(run.aiCost.calls)}
            {run.aiCost.steps.map((s) => ` · ${t.steps[s.step].label} ${t.run.aiCostAttempt(s.attempt)}: ${money(s.vnd)}`).join("")}
            {run.aiCost.unpriced.length > 0 && ` · ${t.run.aiCostUnpriced(run.aiCost.unpriced.join(", "))}`}
          </span>
        </div>
      )}
    </div>
  );
}

function nodeState(s: RunStepDto): string {
  if (isDone(s)) return "is-done";
  if (s.status === "running") return "is-running";
  if (s.status === "failed") return "is-failed";
  if (s.status === "skipped" || s.status === "cancelled") return "is-skipped";
  return "is-waiting";
}

function Workflow({ run, selected, onSelect, now, queue }: { run: RunDetailDto; selected: StepKey; onSelect: (k: StepKey) => void; now: number; queue: RunQueueDto | null }) {
  const t = useT();
  const doneCount = run.steps.filter(isDone).length;
  const limited = run.status !== "success";
  return (
    <section className="card wf">
      <div className="wf__head">
        <h2 className="wf__title">{t.run.workflow}</h2>
        <div className="wf__legend" aria-hidden>
          <span>
            <i style={{ borderColor: "var(--success)" }} />
            {t.run.legend.done}
          </span>
          <span>
            <i style={{ borderColor: "var(--info-text)" }} />
            {t.run.legend.running}
          </span>
          <span>
            <i style={{ borderColor: "var(--border-input)" }} />
            {t.run.legend.waiting}
          </span>
          <span>
            <i style={{ borderColor: "var(--danger)" }} />
            {t.run.legend.failed}
          </span>
        </div>
        <span className="wf__count">{t.run.doneOf(doneCount, run.steps.length)}</span>
      </div>
      <div className="wf__canvas">
        <div className="wf__flow">
          {run.steps.map((s, i) => {
            const state = nodeState(s);
            const ms = s.status === "running" && s.startedAt ? now - Date.parse(s.startedAt) : s.durationMs;
            const pct = s.progress && s.progress.total > 0 ? Math.min(100, (s.progress.current / s.progress.total) * 100) : null;
            // Bước Gemini của run chưa thành công: chấm tròn hiện số lần còn được chạy (màu vẫn theo kết quả).
            // Run thành công thì giữ dấu tick: chạy lại sau khi thành công là chuỗi mới, đủ lượt (retry.ts).
            const left = limited && isGeminiStep(s.key) ? runsLeft(run.retry, s.key) : null;
            const count = (ok: boolean) => (
              <span className={`node__status node__count ${ok ? "is-ok" : "is-bad"}`} title={t.run.runsLeftBadge(left!)}>
                {left}
              </span>
            );
            return (
              <div key={s.key} style={{ display: "flex" }}>
                {i > 0 && (
                  <span className={`conn${isDone(run.steps[i - 1]!) ? " is-done" : ""}`} aria-hidden>
                    <ConnectorIcon />
                  </span>
                )}
                <button
                  type="button"
                  className={`node ${state}${s.key === selected ? " is-selected" : ""}`}
                  data-guide={state === "is-failed" ? "run-failed" : undefined}
                  onClick={() => onSelect(s.key)}
                  aria-pressed={s.key === selected}
                  aria-label={`${s.order + 1}. ${t.steps[s.key].label} — ${t.status.step[s.status]}${left !== null ? ` · ${t.run.runsLeftBadge(left)}` : ""}`}
                >
                  <span className="node__box">
                    <StepIcon step={s.key} />
                    {state === "is-done" &&
                      (left !== null ? (
                        count(true)
                      ) : (
                        <span className="node__status">
                          <StatusDone />
                        </span>
                      ))}
                    {state === "is-failed" &&
                      (left !== null ? (
                        count(false)
                      ) : (
                        <span className="node__status">
                          <StatusFailed />
                        </span>
                      ))}
                    {state === "is-running" &&
                      (isGeminiStep(s.key) ? (
                        // bước AI: giữa vòng xoay là số thứ tự lần chạy hiện tại trong chuỗi (gồm cả lần app tự chạy lại)
                        <span className="node__status node__attempt" title={t.run.attemptBadge(attemptNo(run, s))} data-testid={`attempt-${s.key}`}>
                          <span className="node__status--spin">
                            <StatusRunning />
                          </span>
                          <b>{attemptNo(run, s)}</b>
                        </span>
                      ) : (
                        <span className="node__status node__status--spin">
                          <StatusRunning />
                        </span>
                      ))}
                    {state === "is-running" && (
                      <span className="node__progress">
                        <i style={{ width: `${pct ?? 60}%` }} />
                      </span>
                    )}
                  </span>
                  <span className="node__label">{t.steps[s.key].label}</span>
                  <span className="node__time">
                    {state === "is-failed"
                      ? (s.errorCode ?? t.status.step.failed)
                      : state === "is-done" || state === "is-running"
                        ? s.status === "reused"
                          ? t.status.step.reused
                          : s.fromCache && s.status === "success"
                            ? t.run.fromCacheShort
                            : duration(ms)
                        : s.waitingFor
                          ? t.run.waitingSlot(s.waitingFor, queue?.kind === "step" && queue.step === s.key ? queue.position : null)
                          : t.status.step[s.status]}
                  </span>
                  {state === "is-running" && s.progress?.text && <span className="node__time">{progressNote(t, s.progress.text)}</span>}
                </button>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}

function StepDetail(props: {
  run: RunDetailDto;
  step: RunStepDto;
  queue: RunQueueDto | null;
  live: LogLine[];
  now: number;
  busy: boolean;
  canStart: boolean;
  /** Bước Gemini: còn mấy lần chạy lại trong chuỗi (null = không giới hạn). */
  left: number | null;
  onStart: () => void;
  /** Run lỗi: mở form báo lỗi. */
  onReport?: () => void;
}) {
  const { run, step, live, now } = props;
  const t = useT();
  const stepError = describeError(t, props.step.errorCode, props.step.errorParams);
  const locale = useLocale();
  const [log, setLog] = useState<{ text: string; offset: number } | null>(null);
  const liveRef = useRef(live);
  liveRef.current = live;
  const box = useRef<HTMLDivElement>(null);
  const hasLog = step.status !== "pending" && step.status !== "skipped" && step.status !== "reused";

  useEffect(() => {
    setLog(null);
    if (!hasLog) return;
    let alive = true;
    api
      .stepLog(run.id, step.key)
      .then((text) => alive && setLog({ text, offset: liveRef.current.length }))
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [run.id, step.key, step.status, hasLog]);

  const extra = log ? live.slice(log.offset) : live;
  const lines = [
    ...(log ? log.text.split("\n").filter((l) => l && !l.startsWith("progress:") && !l.startsWith("error:")) : []),
    ...extra.map((l) => (l.stream === "stdout" ? `[out] ${l.line}` : l.line)),
  ];

  useEffect(() => {
    const el = box.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [lines.length]);

  const running = step.status === "running";
  const ms = running && step.startedAt ? now - Date.parse(step.startedAt) : step.durationMs;
  const videos = run.videoCount ?? run.result?.videos.length;

  return (
    <section className="card detail">
      <div className="detail__info">
        <div className="detail__head">
          <h2 className="detail__title">
            {step.order + 1}. {t.steps[step.key].label}
          </h2>
          <StepBadge status={step.status} />
        </div>
        <p className="detail__desc">{t.steps[step.key].description}</p>
        {step.status === "failed" && stepError && (
          <div className="error-box">
            <p className="error-box__title">
              <code className="err-code">{stepError.code}</code> {stepError.title}
            </p>
            {/* hết lượt chạy lại: gợi ý "chạy tiếp" không còn đúng (banner khoá đã chỉ cách khác) */}
            {stepError.help && props.left !== 0 && <p className="error-box__help">{stepError.help}</p>}
            {props.onReport && (
              <button type="button" className="error-box__report" onClick={props.onReport}>
                {t.feedback.reportFailed} →
              </button>
            )}
          </div>
        )}
        {step.waitingFor && (
          <p className="detail__note" data-testid="step-waiting">
            {t.run.waitingSlot(step.waitingFor, props.queue?.kind === "step" && props.queue.step === step.key ? props.queue.position : null)}.{" "}
            {step.waitingFor === "cpu" ? t.run.waitingSlotNote : t.run.waitingServiceNote}
          </p>
        )}
        {(step.attempts ?? 1) > 1 && <p className="detail__note">{t.run.autoRetried((step.attempts ?? 1) - 1)}</p>}
        {step.fromCache && step.status === "success" && (
          <p className="detail__note" data-testid="step-from-cache">
            {t.run.fromCacheNote}
          </p>
        )}
        {run.salvageStep === step.key && step.status !== "pending" && <p className="detail__note">{t.run.salvagedNote}</p>}
        <div className="facts">
          <div className="fact">
            {running ? t.run.elapsed : t.run.ranFor}
            <b>{duration(ms)}</b>
          </div>
          <div className="fact">
            {t.run.startedAt}
            <b>{time(step.startedAt, locale)}</b>
          </div>
          {running && step.progress?.total ? (
            <div className="fact">
              {t.run.attempt}
              <b>
                {step.progress.current} / {step.progress.total}
              </b>
            </div>
          ) : step.status === "failed" ? (
            <div className="fact">
              {t.run.exitCode}
              <b>{step.exitCode ?? "—"}</b>
            </div>
          ) : step.key === "compose_videos" && videos ? (
            <div className="fact">
              {t.run.videos}
              <b>{videos}</b>
            </div>
          ) : null}
        </div>
        {props.canStart && (
          <button type="button" className="btn" disabled={props.busy} onClick={props.onStart}>
            {step.status === "failed" || step.status === "cancelled" || step.status === "skipped" ? t.run.resumeThis : t.run.rerunThis}
            {props.left !== null ? t.run.triesLeft(props.left) : ""}
          </button>
        )}
      </div>
      <div className="log-col">
        <div className="log-head">
          {t.run.log}
          <span className={`live${running ? " is-live" : ""}`}>
            <i />
            {running ? t.run.live : t.run.finished}
          </span>
        </div>
        <div className="log" ref={box} role="log" aria-live={running ? "polite" : "off"}>
          {lines.length === 0 && <span>{t.run.noLog}</span>}
          {lines.map((l, i) => (
            <span key={i} className={/\bE_[A-Z_]+\b|Traceback|Error/.test(l) ? "log__err" : l.startsWith("[out]") ? "log__ok" : undefined}>
              {l}
            </span>
          ))}
        </div>
      </div>
    </section>
  );
}

/** "Edit settings & resume": mở panel cài đặt với tham số của run, chạy tiếp từ bước lỗi. */
function EditResume({ run, account, onClose, onDone }: { run: RunDetailDto; account: AccountState | null; onClose: () => void; onDone: (r: RunDetailDto) => void }) {
  const t = useT();
  const initial = useMemo(() => formFromValues({ ...Object.fromEntries(PARAMS.map((p) => [p.key, p.fallback])), ...run.params } as ParamValues), [run.params]);
  const [form, setForm] = useState<Form>(initial);
  const [original, setOriginal] = useState(String(Math.round(run.context.durationS ?? 40)));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [keys, setKeys] = useState(run.billing?.keyMode ?? account?.preferredKeys ?? "own");
  return (
    <ProcessSettingsPanel
      form={form}
      setForm={setForm}
      defaults={initial}
      url={run.sourceUrl}
      account={account}
      keys={keys}
      setKeys={setKeys}
      ownKeysReady={null}
      submitting={busy}
      submitError={error}
      original={original}
      setOriginal={setOriginal}
      onClose={onClose}
      onExecute={async () => {
        setBusy(true);
        setError(null);
        try {
          const { valuesFromForm } = await import("./ProcessSettings");
          onDone(await api.resume(run.id, { params: valuesFromForm(form), keyMode: keys }));
          void refreshAccount();
        } catch (e) {
          setError(apiErrorText(t, e));
          setBusy(false);
        }
      }}
    />
  );
}

/** Bước Gemini hết lượt chạy lại: buộc về trang chủ chạy lại link với cấu hình nhẹ hơn (điền sẵn). */
function BlockedDialog(props: {
  run: RunDetailDto;
  step: StepKey;
  href: string;
  salvage: { good: number; total: number } | null;
  busy: boolean;
  onSalvage: () => void;
  onClose: () => void;
}) {
  const { run, step, href, salvage, onClose } = props;
  const t = useT();
  // tham số khác có tỉ lệ thành công cao hơn ở đúng bước đã lỗi (packages/shared retry.ts)
  const { params, changed } = lighterParams(run.params, step);
  return (
    <Dialog onClose={onClose} labelledBy="blocked-title">
      <h2 className="dialog__title" id="blocked-title">
        {t.run.blockedTitle(t.steps[step].label, run.retry.limit)}
      </h2>
      <p className="dialog__body">{t.run.blockedBody(run.retry.limit)}</p>
      {salvage && <p className="dialog__body">{t.run.salvageBody(t.steps[step].label, salvage.good, salvage.total)}</p>}
      {changed.length > 0 && (
        <div className="callout">
          <span className="callout__title">{t.run.blockedChanges}</span>
          <ul className="changes">
            {changed.map((key) => (
              <li key={key}>
                {labelFor(key, t)}: <s>{showValue(run.params[key], t)}</s> → <b>{showValue(params[key], t)}</b>
              </li>
            ))}
          </ul>
        </div>
      )}
      <div className="dialog__actions">
        <button type="button" className="btn" onClick={onClose}>
          {t.run.blockedLater}
        </button>
        <Link href={href} className={`btn${salvage ? "" : " btn--primary"}`}>
          {t.run.blockedCta}
        </Link>
        {salvage && (
          <button type="button" className="btn btn--primary" disabled={props.busy} onClick={props.onSalvage}>
            {t.run.salvageCta(salvage.good, salvage.total)}
          </button>
        )}
      </div>
    </Dialog>
  );
}
