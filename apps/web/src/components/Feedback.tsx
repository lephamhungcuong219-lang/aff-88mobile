"use client";

import { useEffect, useId, useState } from "react";
import {
  FEEDBACK_ISSUES,
  FEEDBACK_MESSAGE_MAX,
  FEEDBACK_RATINGS,
  type FeedbackDto,
  type FeedbackIssue,
  type FeedbackRatingKey,
  type FeedbackTrigger,
  type StepKey,
} from "@media/shared";
import { api, ApiError } from "@/client/api";
import { useLocale, useT } from "@/i18n/client";
import { relativeWhen } from "@/lib/format";

/** Vấn đề hiện theo nguồn mở form: chỉ những gì có nghĩa với trường hợp đó. */
const ISSUES_FOR: Record<FeedbackTrigger, readonly FeedbackIssue[]> = {
  manual: ["other_videos", "voiceover", "quality", "slow", "charge", "other"],
  success_prompt: ["voiceover", "quality", "slow", "charge", "other"],
  run_failed: ["should_have_worked", "slow", "charge", "other"],
  overlap: ["overlap_disagree", "other_videos", "voiceover", "quality", "other"],
  missing: ["missing_video", "other_videos", "charge", "other"],
};

/** Phản hồi đã gửi khớp với form này: cùng video, hoặc cùng nguồn với phản hồi cho cả lần chạy. */
function matches(f: FeedbackDto, videoIndex: number | null, trigger: FeedbackTrigger): boolean {
  return videoIndex === null ? f.videoIndex === null && f.trigger === trigger : f.videoIndex === videoIndex;
}

/**
 * Form phản hồi về một lần chạy hoặc một video của lần chạy: chấm sao, chọn vấn đề, lời nhắn, cho phép liên hệ lại.
 * `trigger` cho biết CTA nào mở form (gửi kèm để admin lọc; server tự điền bước lỗi, mã lỗi từ run). Đã gửi thì hiện
 * lời cảm ơn, trạng thái xử lý và lời nhắn của Acme (nếu có), kèm nút gửi thêm.
 */
export function FeedbackForm({
  runId,
  videoIndex,
  trigger = "manual",
  stepKey = null,
  stepLabel,
  presetIssues = [],
  onClose,
  guide,
}: {
  runId: number;
  /** null: phản hồi cho cả lần chạy (run lỗi). */
  videoIndex: number | null;
  trigger?: FeedbackTrigger;
  stepKey?: StepKey | null;
  /** Tên bước lỗi để hiện trong lời mở đầu (run lỗi). */
  stepLabel?: string;
  presetIssues?: FeedbackIssue[];
  /** Có thì hiện nút Đóng. */
  onClose?: () => void;
  /** `data-guide` cho hướng dẫn chỉ vào form. */
  guide?: string;
}) {
  const t = useT();
  const locale = useLocale();
  const id = useId();
  const [ratings, setRatings] = useState<Partial<Record<FeedbackRatingKey, number>>>({});
  const [issues, setIssues] = useState<FeedbackIssue[]>(presetIssues);
  const [message, setMessage] = useState("");
  const [contactOk, setContactOk] = useState(false);
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** Phản hồi mới nhất đã gửi khớp với form này (null: chưa gửi / đang soạn thêm). */
  const [sent, setSent] = useState<FeedbackDto | null>(null);

  useEffect(() => {
    let live = true;
    api.feedback(runId).then(
      (list) => live && setSent(list.find((f) => matches(f, videoIndex, trigger)) ?? null),
      () => {},
    );
    return () => {
      live = false;
    };
  }, [runId, videoIndex, trigger]);

  const empty = !Object.keys(ratings).length && !issues.length && !message.trim();
  const tooLong = message.length > FEEDBACK_MESSAGE_MAX;
  // run lỗi không có "kết quả" để chấm
  const ratingKeys = trigger === "run_failed" ? FEEDBACK_RATINGS.filter((k) => k !== "result") : FEEDBACK_RATINGS;
  const shownIssues = [...new Set([...presetIssues, ...ISSUES_FOR[trigger]])];

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setTried(true);
    if (empty || tooLong || busy) return;
    setBusy(true);
    setError(null);
    try {
      setSent(await api.sendFeedback(runId, { videoIndex, ratings, issues, message: message.trim(), contactOk, trigger, stepKey }));
      setRatings({});
      setIssues(presetIssues);
      setMessage("");
      setContactOk(false);
      setTried(false);
    } catch (err) {
      setError(err instanceof ApiError && err.status === 0 ? t.common.serverDown : (err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  if (sent) {
    return (
      <div className="feedback feedback--sent" role="status" data-guide={guide}>
        <span className="feedback__check" aria-hidden>
          <svg width="16" height="16" viewBox="0 0 14 14" fill="none">
            <path d="M3 7.2L5.8 10L11 4.5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </span>
        <div className="feedback__sent-text">
          <b>{t.feedback.thanksTitle}</b>
          <span>{videoIndex === null ? t.feedback.thanksRun : t.feedback.thanksBody(videoIndex)}</span>
          <span className="feedback__muted">
            {t.feedback.sentAt(relativeWhen(sent.createdAt, locale))}
            {sent.status !== "new" && ` · ${t.feedback.statuses[sent.status]}`}
          </span>
          {sent.reply && (
            <span className="feedback__reply">
              <b>{t.feedback.replyFrom}</b> {sent.reply}
            </span>
          )}
        </div>
        <button type="button" className="btn btn--sm" onClick={() => setSent(null)}>
          {t.feedback.sendMore}
        </button>
      </div>
    );
  }

  const title = trigger === "run_failed" ? t.feedback.titleFailed : trigger === "overlap" ? t.feedback.titleOverlap : t.feedback.title;
  const intro =
    trigger === "run_failed"
      ? t.feedback.introFailed(stepLabel ?? "")
      : trigger === "missing" && videoIndex !== null
        ? t.feedback.intro(videoIndex)
        : trigger === "overlap"
          ? t.feedback.introOverlap
          : t.feedback.introPresent;

  return (
    <form className="feedback" onSubmit={submit} noValidate aria-labelledby={`${id}-title`} data-guide={guide} data-trigger={trigger}>
      <div className="feedback__head">
        <span className="feedback__badge" aria-hidden>
          ?
        </span>
        <div>
          <h3 className="feedback__title" id={`${id}-title`}>
            {title}
          </h3>
          <p className="feedback__intro">{intro}</p>
        </div>
      </div>

      <fieldset className="feedback__group">
        <legend className="feedback__label">{t.feedback.ratingsLabel}</legend>
        {ratingKeys.map((key) => (
          <Stars
            key={key}
            label={key === "result" ? t.feedback.ratings.result(runId) : t.feedback.ratings[key]}
            help={key === "process" ? t.feedback.processHelp : undefined}
            value={ratings[key] ?? 0}
            onChange={(v) => setRatings((r) => ({ ...r, [key]: v }))}
          />
        ))}
      </fieldset>

      <fieldset className="feedback__group">
        <legend className="feedback__label">{t.feedback.issuesLabel}</legend>
        <span className="feedback__muted">{t.feedback.issuesHelp}</span>
        <IssueChips all={shownIssues} value={issues} onChange={setIssues} />
      </fieldset>

      <div className="field">
        <label className="feedback__label" htmlFor={`${id}-msg`}>
          {t.feedback.messageLabel} <span className="feedback__muted">({t.feedback.optional})</span>
        </label>
        <textarea
          id={`${id}-msg`}
          className={`feedback__message${tooLong ? " is-invalid" : ""}`}
          rows={3}
          placeholder={trigger === "run_failed" ? t.feedback.messagePlaceholderFailed : t.feedback.messagePlaceholder}
          value={message}
          aria-invalid={tooLong}
          aria-describedby={`${id}-count`}
          onChange={(e) => setMessage(e.target.value)}
        />
        <span id={`${id}-count`} className={`feedback__count${tooLong ? " error-text" : ""}`}>
          {tooLong ? t.feedback.tooLong(FEEDBACK_MESSAGE_MAX) : t.feedback.count(message.length, FEEDBACK_MESSAGE_MAX)}
        </span>
      </div>

      <label className="feedback__contact">
        <input type="checkbox" checked={contactOk} onChange={(e) => setContactOk(e.target.checked)} />
        <span>
          {t.feedback.contact}
          <span className="feedback__muted">{t.feedback.contactHelp}</span>
        </span>
      </label>

      {tried && empty && (
        <p className="error-text" role="alert">
          {t.feedback.empty}
        </p>
      )}
      {error && (
        <p className="error-text" role="alert">
          {error}
        </p>
      )}
      <div className="feedback__foot">
        {onClose && (
          <button type="button" className="btn" onClick={onClose}>
            {t.feedback.close}
          </button>
        )}
        <button type="submit" className="btn btn--primary" disabled={busy}>
          {busy ? t.feedback.sending : t.feedback.send}
        </button>
      </div>
    </form>
  );
}

function IssueChips({ all, value, onChange }: { all: readonly FeedbackIssue[]; value: FeedbackIssue[]; onChange: (v: FeedbackIssue[]) => void }) {
  const t = useT();
  return (
    <div className="feedback__chips">
      {all.map((issue) => {
        const on = value.includes(issue);
        return (
          <button
            key={issue}
            type="button"
            role="checkbox"
            aria-checked={on}
            className={`feedback__chip${on ? " is-on" : ""}`}
            onClick={() => onChange(on ? value.filter((x) => x !== issue) : [...value, issue])}
          >
            {t.feedback.issues[issue]}
          </button>
        );
      })}
    </div>
  );
}

// ---------------------------------------------------------------- chấm sao nhanh sau run thành công

const PROMPT_KEY = "acme.ratePrompt";
/** Bỏ qua (Để sau) liên tiếp từng này lần thì nghỉ hỏi `REST_RUNS` lần chạy. */
const SKIPS_BEFORE_REST = 2;
const REST_RUNS = 3;

interface PromptMemory {
  /** run đã bấm "Để sau" */
  skipped: number[];
  /** số lần "Để sau" liên tiếp (gửi đánh giá thì về 0) */
  streak: number;
  /** còn nghỉ hỏi bao nhiêu run nữa */
  rest: number;
  /** run đã tính vào lượt nghỉ */
  counted: number[];
  /** run người dùng đã xem một video hoặc tải về (mở lại trang vẫn hỏi chấm sao, không bắt xem lại) */
  engaged: number[];
}

function readMemory(): PromptMemory {
  try {
    const raw = JSON.parse(localStorage.getItem(PROMPT_KEY) ?? "{}") as Partial<PromptMemory>;
    return { skipped: raw.skipped ?? [], streak: raw.streak ?? 0, rest: raw.rest ?? 0, counted: raw.counted ?? [], engaged: raw.engaged ?? [] };
  } catch {
    return { skipped: [], streak: 0, rest: 0, counted: [], engaged: [] };
  }
}

function writeMemory(m: PromptMemory) {
  try {
    localStorage.setItem(PROMPT_KEY, JSON.stringify({ ...m, skipped: m.skipped.slice(-50), counted: m.counted.slice(-50), engaged: m.engaged.slice(-50) }));
  } catch {
    // trình duyệt chặn localStorage: chỉ là hỏi lại lần sau
  }
}

/**
 * Có nên hỏi chấm sao cho run này: chưa bấm "Để sau" ở run này, và không trong lượt nghỉ (bỏ qua
 * SKIPS_BEFORE_REST lần liên tiếp thì nghỉ REST_RUNS run). Mỗi run chỉ tính vào lượt nghỉ một lần.
 */
function shouldPrompt(runId: number): boolean {
  const m = readMemory();
  if (m.skipped.includes(runId)) return false;
  if (m.rest > 0) {
    if (!m.counted.includes(runId)) writeMemory({ ...m, rest: m.rest - 1, counted: [...m.counted, runId] });
    return false;
  }
  return true;
}

function rememberSkip(runId: number) {
  const m = readMemory();
  const streak = m.streak + 1;
  writeMemory({ ...m, skipped: [...m.skipped, runId], streak: streak >= SKIPS_BEFORE_REST ? 0 : streak, rest: streak >= SKIPS_BEFORE_REST ? REST_RUNS : m.rest });
}

function rememberRated() {
  writeMemory({ ...readMemory(), streak: 0 });
}

/**
 * Thẻ chấm sao nhanh cho run thành công không cảnh báo: một chạm 4–5 sao là gửi luôn; 1–3 sao mở thêm "điều gì
 * chưa ổn" (chọn vấn đề, lời nhắn). Chỉ hiện khi `engaged` (đã xem một video hoặc tải về) và chưa từng chấm run này.
 */
export function QuickRating({ runId, engaged: engagedNow }: { runId: number; engaged: boolean }) {
  const t = useT();
  // đã xem / tải ở lần mở trang trước: vẫn hỏi, không bắt xem lại
  const [engagedBefore] = useState(() => readMemory().engaged.includes(runId));
  const engaged = engagedNow || engagedBefore;
  useEffect(() => {
    if (!engagedNow) return;
    const m = readMemory();
    if (!m.engaged.includes(runId)) writeMemory({ ...m, engaged: [...m.engaged, runId] });
  }, [engagedNow, runId]);
  const [state, setState] = useState<"loading" | "ask" | "low" | "done" | "hidden">("loading");
  const [stars, setStars] = useState(0);
  /** Người dùng tự bấm "Chấm điểm lần chạy này": hiện thẻ dù chưa xem video. */
  const [opened, setOpened] = useState(false);
  /** Lời nhắn Acme gửi lại cho lần chấm này (admin → Phản hồi), hiện dưới lời cảm ơn. */
  const [reply, setReply] = useState<string | null>(null);
  const [hover, setHover] = useState(0);
  const [issues, setIssues] = useState<FeedbackIssue[]>([]);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    api.feedback(runId).then(
      (list) => {
        if (!live) return;
        const rated = list.find((f) => f.trigger === "success_prompt");
        if (rated) {
          setStars(rated.ratings.result ?? 0);
          setReply(rated.reply);
          setState("done");
        } else setState(shouldPrompt(runId) ? "ask" : "hidden");
      },
      () => live && setState("hidden"),
    );
    return () => {
      live = false;
    };
  }, [runId]);

  const send = async (n: number, extra: { issues?: FeedbackIssue[]; message?: string } = {}) => {
    setBusy(true);
    setError(null);
    try {
      await api.sendFeedback(runId, {
        videoIndex: null,
        ratings: { result: n },
        issues: extra.issues ?? [],
        message: extra.message?.trim() ?? "",
        contactOk: false,
        trigger: "success_prompt",
      });
      rememberRated();
      setState("done");
    } catch (err) {
      setError(err instanceof ApiError && err.status === 0 ? t.common.serverDown : (err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  if (state === "loading") return null;
  // chưa tới lúc tự hỏi (chưa xem / tải, đã bấm "Để sau", đang nghỉ hỏi): vẫn để một nút nhỏ cho người muốn tự chấm
  if (state === "hidden" || (state === "ask" && !engaged && !opened)) {
    return (
      <button
        type="button"
        className="btn btn--sm rate__open"
        data-guide="rate"
        onClick={() => {
          setOpened(true);
          setState("ask");
        }}
      >
        <svg width="14" height="14" viewBox="0 0 20 20" aria-hidden>
          <path d="M10 1.8l2.5 5.2 5.7.8-4.1 4 1 5.7L10 14.8l-5.1 2.7 1-5.7-4.1-4 5.7-.8z" fill="currentColor" />
        </svg>
        {t.feedback.rate.open}
      </button>
    );
  }

  if (state === "done") {
    return (
      <section className="rate rate--done" role="status" data-guide="rate">
        <span className="feedback__check" aria-hidden>
          <svg width="16" height="16" viewBox="0 0 14 14" fill="none">
            <path d="M3 7.2L5.8 10L11 4.5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </span>
        <div className="rate__done-text">
          <span>{t.feedback.rate.thanks(stars)}</span>
          {reply && (
            <span className="feedback__reply">
              <b>{t.feedback.replyFrom}</b> {reply}
            </span>
          )}
        </div>
      </section>
    );
  }

  const pick = (n: number) => {
    setStars(n);
    if (n >= 4) void send(n);
    else setState("low");
  };

  return (
    <section className="rate" aria-labelledby="rate-title" data-guide="rate">
      <div className="rate__row">
        <div className="rate__text">
          <b id="rate-title">{t.feedback.rate.title}</b>
          <span className="feedback__muted">{t.feedback.rate.body}</span>
        </div>
        <div className="stars" role="radiogroup" aria-label={t.feedback.rate.title} onMouseLeave={() => setHover(0)}>
          {[1, 2, 3, 4, 5].map((n) => (
            <button
              key={n}
              type="button"
              role="radio"
              aria-checked={stars === n}
              aria-label={t.feedback.star(n)}
              disabled={busy}
              className={`star${n <= (hover || stars) ? " is-on" : ""}`}
              onMouseEnter={() => setHover(n)}
              onClick={() => pick(n)}
            >
              <svg width="22" height="22" viewBox="0 0 20 20" aria-hidden>
                <path d="M10 1.8l2.5 5.2 5.7.8-4.1 4 1 5.7L10 14.8l-5.1 2.7 1-5.7-4.1-4 5.7-.8z" />
              </svg>
            </button>
          ))}
          <span className="stars__word">{hover || stars ? t.feedback.ratingWords[(hover || stars) - 1] : ""}</span>
        </div>
        {state === "ask" && (
          <button
            type="button"
            className="btn btn--sm rate__later"
            onClick={() => {
              rememberSkip(runId);
              setState("hidden");
            }}
          >
            {t.feedback.rate.later}
          </button>
        )}
      </div>
      {state === "low" && (
        <form
          className="rate__more"
          onSubmit={(e) => {
            e.preventDefault();
            void send(stars, { issues, message });
          }}
        >
          <span className="feedback__label">{t.feedback.rate.lowTitle}</span>
          <IssueChips all={ISSUES_FOR.success_prompt} value={issues} onChange={setIssues} />
          <textarea
            className="feedback__message"
            rows={2}
            aria-label={t.feedback.messageLabel}
            placeholder={t.feedback.rate.lowPlaceholder}
            value={message}
            maxLength={FEEDBACK_MESSAGE_MAX}
            onChange={(e) => setMessage(e.target.value)}
          />
          <div className="feedback__foot">
            <button type="submit" className="btn btn--primary btn--sm" disabled={busy}>
              {busy ? t.feedback.sending : t.feedback.send}
            </button>
          </div>
        </form>
      )}
      {error && (
        <p className="error-text" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}

/** Chấm 1–5 sao: một nhóm radio, mũi tên trái / phải đổi mức. */
function Stars({ label, help, value, onChange }: { label: string; help?: string; value: number; onChange: (v: number) => void }) {
  const t = useT();
  const [hover, setHover] = useState(0);
  const shown = hover || value;
  return (
    <div className="stars-row">
      <span className="stars-row__label">
        {label}
        {help && <span className="feedback__muted">{help}</span>}
      </span>
      <div className="stars" role="radiogroup" aria-label={label} onMouseLeave={() => setHover(0)}>
        {[1, 2, 3, 4, 5].map((n) => (
          <button
            key={n}
            type="button"
            role="radio"
            aria-checked={value === n}
            aria-label={t.feedback.star(n)}
            tabIndex={value ? (value === n ? 0 : -1) : n === 1 ? 0 : -1}
            className={`star${n <= shown ? " is-on" : ""}`}
            onMouseEnter={() => setHover(n)}
            onClick={() => onChange(n)}
            onKeyDown={(e) => {
              const up = e.key === "ArrowRight" || e.key === "ArrowUp";
              const down = e.key === "ArrowLeft" || e.key === "ArrowDown";
              if (!up && !down) return;
              e.preventDefault();
              setHover(0); // đang rê chuột trên một sao: bàn phím thắng, hiện đúng mức vừa chọn
              const next = up ? Math.min(5, (value || 0) + 1) : Math.max(1, (value || 2) - 1);
              onChange(next);
              (e.currentTarget.parentElement?.children[next - 1] as HTMLElement | undefined)?.focus();
            }}
          >
            <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden>
              <path d="M10 1.8l2.5 5.2 5.7.8-4.1 4 1 5.7L10 14.8l-5.1 2.7 1-5.7-4.1-4 5.7-.8z" />
            </svg>
          </button>
        ))}
        <span className="stars__word">{shown ? t.feedback.ratingWords[shown - 1] : t.feedback.notRated}</span>
      </div>
    </div>
  );
}
