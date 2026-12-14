"use client";

import { useEffect, useId, useState } from "react";
import {
  FEEDBACK_ISSUES,
  FEEDBACK_MESSAGE_MAX,
  FEEDBACK_RATINGS,
  type FeedbackDto,
  type FeedbackIssue,
  type FeedbackRatingKey,
} from "@media/shared";
import { api, ApiError } from "@/client/api";
import { useLocale, useT } from "@/i18n/client";
import { relativeWhen } from "@/lib/format";

/**
 * Form phản hồi về một video của lần chạy: chấm sao (trải nghiệm, quy trình, kết quả lần chạy), chọn vấn đề gặp phải,
 * lời nhắn, cho phép liên hệ lại. Đã gửi cho video này thì hiện lời cảm ơn, kèm nút gửi thêm.
 */
export function FeedbackForm({
  runId,
  videoIndex,
  missing = false,
  presetIssues = [],
  onClose,
}: {
  runId: number;
  videoIndex: number;
  /** Video không có file: lời mở đầu nói rõ điều đó. */
  missing?: boolean;
  presetIssues?: FeedbackIssue[];
  /** Có thì hiện nút Đóng (form mở từ dòng "Bạn thấy video này bị lỗi?"). */
  onClose?: () => void;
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
  /** Phản hồi mới nhất đã gửi cho video này (null: chưa gửi / đang soạn thêm). */
  const [sent, setSent] = useState<FeedbackDto | null>(null);

  useEffect(() => {
    let live = true;
    api.feedback(runId).then(
      (list) => live && setSent(list.find((f) => f.videoIndex === videoIndex) ?? null),
      () => {},
    );
    return () => {
      live = false;
    };
  }, [runId, videoIndex]);

  const empty = !Object.keys(ratings).length && !issues.length && !message.trim();
  const tooLong = message.length > FEEDBACK_MESSAGE_MAX;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setTried(true);
    if (empty || tooLong || busy) return;
    setBusy(true);
    setError(null);
    try {
      setSent(await api.sendFeedback(runId, { videoIndex, ratings, issues, message: message.trim(), contactOk }));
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
      <div className="feedback feedback--sent" role="status">
        <span className="feedback__check" aria-hidden>
          <svg width="16" height="16" viewBox="0 0 14 14" fill="none">
            <path d="M3 7.2L5.8 10L11 4.5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </span>
        <div className="feedback__sent-text">
          <b>{t.feedback.thanksTitle}</b>
          <span>{t.feedback.thanksBody(videoIndex)}</span>
          <span className="feedback__muted">{t.feedback.sentAt(relativeWhen(sent.createdAt, locale))}</span>
        </div>
        <button type="button" className="btn btn--sm" onClick={() => setSent(null)}>
          {t.feedback.sendMore}
        </button>
      </div>
    );
  }

  return (
    <form className="feedback" onSubmit={submit} noValidate aria-labelledby={`${id}-title`}>
      <div className="feedback__head">
        <span className="feedback__badge" aria-hidden>
          ?
        </span>
        <div>
          <h3 className="feedback__title" id={`${id}-title`}>
            {t.feedback.title}
          </h3>
          <p className="feedback__intro">{missing ? t.feedback.intro(videoIndex) : t.feedback.introPresent}</p>
        </div>
      </div>

      <fieldset className="feedback__group">
        <legend className="feedback__label">{t.feedback.ratingsLabel}</legend>
        {FEEDBACK_RATINGS.map((key) => (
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
        <div className="feedback__chips">
          {FEEDBACK_ISSUES.map((issue) => {
            const on = issues.includes(issue);
            return (
              <button
                key={issue}
                type="button"
                role="checkbox"
                aria-checked={on}
                className={`feedback__chip${on ? " is-on" : ""}`}
                onClick={() => setIssues((all) => (on ? all.filter((x) => x !== issue) : [...all, issue]))}
              >
                {t.feedback.issues[issue]}
              </button>
            );
          })}
        </div>
      </fieldset>

      <div className="field">
        <label className="feedback__label" htmlFor={`${id}-msg`}>
          {t.feedback.messageLabel} <span className="feedback__muted">({t.feedback.optional})</span>
        </label>
        <textarea
          id={`${id}-msg`}
          className={`feedback__message${tooLong ? " is-invalid" : ""}`}
          rows={3}
          placeholder={t.feedback.messagePlaceholder}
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
