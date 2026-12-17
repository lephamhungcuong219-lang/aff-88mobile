"use client";

/**
 * Nút chuông nổi ở góc phải dưới, có trên mọi trang (trừ trang admin, đã có tab Tin nhắn): hộp thư hỗ trợ của người
 * dùng. Danh sách chủ đề, chủ đề nào là Acme trả lời phản hồi nào (trích lại phản hồi), nhắn tiếp trong chủ đề, hoặc mở
 * chủ đề mới để liên hệ gấp. Tin mới của Acme: số đỏ trên nút, kiểm tra lại định kỳ (không cần giữ kết nối).
 */
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { SUPPORT_MESSAGE_MAX, type SupportThreadDetailDto, type SupportThreadDto } from "@media/shared";
import { api, ApiError } from "@/client/api";
import { useLocale, useT } from "@/i18n/client";
import { useAccount } from "@/lib/account";
import { relativeWhen } from "@/lib/format";

/** Kiểm tra tin mới: danh sách khi đóng hộp, chủ đề đang mở thì nhanh hơn. */
const LIST_POLL_MS = 30_000;
const THREAD_POLL_MS = 10_000;

type View = { kind: "list" } | { kind: "new" } | { kind: "thread"; id: number };

export function SupportWidget() {
  const t = useT();
  const account = useAccount();
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [view, setView] = useState<View>({ kind: "list" });
  const [threads, setThreads] = useState<SupportThreadDto[] | null>(null);
  const [unread, setUnread] = useState(0);
  const [thread, setThread] = useState<SupportThreadDetailDto | null>(null);
  const signedIn = Boolean(account?.user);
  const hidden = !account || pathname.startsWith("/acmeemca");

  const loadList = useCallback(async () => {
    try {
      const list = await api.supportThreads();
      setThreads(list.threads);
      setUnread(list.unread);
    } catch {
      /* mất mạng / phiên hết hạn: thử lại ở lần sau */
    }
  }, []);

  // danh sách + số chưa đọc: khi đăng nhập, định kỳ, và khi quay lại tab
  useEffect(() => {
    if (hidden || !signedIn) return;
    void loadList();
    const timer = setInterval(() => void loadList(), LIST_POLL_MS);
    const onFocus = () => void loadList();
    window.addEventListener("focus", onFocus);
    return () => {
      clearInterval(timer);
      window.removeEventListener("focus", onFocus);
    };
  }, [hidden, signedIn, loadList]);

  const threadId = open && view.kind === "thread" ? view.id : null;
  const loadThread = useCallback(
    async (id: number) => {
      try {
        const detail = await api.supportThread(id);
        setThread(detail);
        // mở chủ đề = đã đọc: cập nhật số trên nút ngay, không chờ lần kiểm tra sau
        setThreads((list) => list?.map((x) => (x.id === id ? { ...x, unread: 0 } : x)) ?? list);
        void loadList();
      } catch {
        /* giữ nội dung đang hiện */
      }
    },
    [loadList],
  );
  useEffect(() => {
    if (threadId === null) return;
    setThread((cur) => (cur?.id === threadId ? cur : null));
    void loadThread(threadId);
    const timer = setInterval(() => void loadThread(threadId), THREAD_POLL_MS);
    return () => clearInterval(timer);
  }, [threadId, loadThread]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  if (hidden) return null;

  return (
    <div className="support">
      {open && (
        <section className="support__panel" role="dialog" aria-label={t.support.title}>
          {!signedIn ? (
            <SignInPrompt />
          ) : view.kind === "thread" ? (
            <ThreadView
              thread={thread}
              onBack={() => {
                setView({ kind: "list" });
                setThread(null);
              }}
              onSent={(d) => {
                setThread(d);
                void loadList();
              }}
            />
          ) : view.kind === "new" ? (
            <NewThread
              onBack={() => setView({ kind: "list" })}
              onCreated={(d) => {
                setThread(d);
                setView({ kind: "thread", id: d.id });
                void loadList();
              }}
            />
          ) : (
            <ThreadList threads={threads} onOpen={(id) => setView({ kind: "thread", id })} onNew={() => setView({ kind: "new" })} />
          )}
        </section>
      )}
      <button
        type="button"
        className={`support__fab${open ? " is-open" : ""}`}
        aria-expanded={open}
        aria-label={open ? t.support.close : unread ? `${t.support.open} · ${t.support.unread(unread)}` : t.support.open}
        onClick={() => setOpen((o) => !o)}
      >
        {open ? <CloseIcon /> : <BellIcon />}
        {!open && unread > 0 && <span className="support__badge">{unread > 99 ? "99+" : unread}</span>}
      </button>
    </div>
  );
}

function PanelHead({ title, sub, onBack }: { title: string; sub?: string; onBack?: () => void }) {
  const t = useT();
  return (
    <header className="support__head">
      {onBack && (
        <button type="button" className="support__back" onClick={onBack} aria-label={t.support.back}>
          ←
        </button>
      )}
      <div className="support__head-text">
        <b>{title}</b>
        {sub && <span>{sub}</span>}
      </div>
    </header>
  );
}

function SignInPrompt() {
  const t = useT();
  return (
    <>
      <PanelHead title={t.support.title} sub={t.support.subtitle} />
      <div className="support__empty">
        <b>{t.support.signInTitle}</b>
        <p>{t.support.signInBody}</p>
        <Link href="/signin" className="btn btn--primary btn--sm">
          {t.support.signIn}
        </Link>
      </div>
    </>
  );
}

function ThreadList({ threads, onOpen, onNew }: { threads: SupportThreadDto[] | null; onOpen: (id: number) => void; onNew: () => void }) {
  const t = useT();
  const locale = useLocale();
  return (
    <>
      <PanelHead title={t.support.title} sub={t.support.subtitle} />
      <div className="support__body">
        {threads && !threads.length && <p className="support__hint">{t.support.empty}</p>}
        <ul className="support__threads">
          {threads?.map((th) => (
            <li key={th.id}>
              <button type="button" className={`support__thread${th.unread ? " is-unread" : ""}`} onClick={() => onOpen(th.id)}>
                <span className="support__thread-top">
                  <b>{th.subject}</b>
                  <time>{relativeWhen(th.lastMessageAt, locale)}</time>
                </span>
                {th.feedback && <span className="support__tag">{t.support.replyTo}</span>}
                {th.lastMessage && (
                  <span className="support__snippet">
                    {th.lastMessage.author === "admin" ? `${t.support.acme}: ` : `${t.support.you}: `}
                    {th.lastMessage.body}
                  </span>
                )}
                {th.unread > 0 && <span className="support__dot">{t.support.unread(th.unread)}</span>}
              </button>
            </li>
          ))}
        </ul>
      </div>
      <footer className="support__foot">
        <button type="button" className="btn btn--primary support__new" onClick={onNew}>
          {t.support.newThread}
        </button>
      </footer>
    </>
  );
}

function FeedbackQuote({ feedback }: { feedback: NonNullable<SupportThreadDto["feedback"]> }) {
  const t = useT();
  const locale = useLocale();
  const stars = feedback.ratings.result ?? feedback.ratings.experience;
  return (
    <div className="support__quote">
      <span className="support__tag">{t.support.replyTo}</span>
      <span className="support__quote-meta">
        {t.support.feedbackOn(feedback.runId, feedback.videoIndex)}
        {stars ? ` · ${t.support.stars(stars)}` : ""} · {relativeWhen(feedback.createdAt, locale)}
      </span>
      {feedback.message && <q>{feedback.message}</q>}
      {feedback.runId !== null && (
        <Link href={`/runs/${feedback.runId}/videos`} className="support__quote-link">
          {t.support.openRun} →
        </Link>
      )}
    </div>
  );
}

function ThreadView({ thread, onBack, onSent }: { thread: SupportThreadDetailDto | null; onBack: () => void; onSent: (d: SupportThreadDetailDto) => void }) {
  const t = useT();
  const locale = useLocale();
  const end = useRef<HTMLDivElement>(null);
  const count = thread?.messages.length ?? 0;
  // không trả về kết quả của scrollIntoView: Chrome mới trả Promise, React sẽ coi là hàm dọn dẹp
  useEffect(() => {
    end.current?.scrollIntoView({ block: "end" });
  }, [count, thread?.id]);
  return (
    <>
      <PanelHead title={thread?.subject ?? "…"} sub={thread?.status === "closed" ? t.support.closed : undefined} onBack={onBack} />
      <div className="support__body support__body--chat">
        {thread?.feedback && <FeedbackQuote feedback={thread.feedback} />}
        {thread?.messages.map((m) => (
          <div key={m.id} className={`support__msg support__msg--${m.author}`}>
            <span className="support__who">
              {m.author === "admin" ? t.support.acme : t.support.you} · {relativeWhen(m.createdAt, locale)}
            </span>
            <p>{m.body}</p>
          </div>
        ))}
        <div ref={end} />
      </div>
      {thread && <Composer placeholder={t.support.placeholder} send={(body) => api.supportSend(thread.id, body)} onDone={onSent} />}
    </>
  );
}

function NewThread({ onBack, onCreated }: { onBack: () => void; onCreated: (d: SupportThreadDetailDto) => void }) {
  const t = useT();
  return (
    <>
      <PanelHead title={t.support.newThread} sub={t.support.subtitle} onBack={onBack} />
      <div className="support__body" />
      <Composer placeholder={t.support.newPlaceholder} rows={5} autoFocus send={(body) => api.supportCreate(body)} onDone={onCreated} />
    </>
  );
}

function Composer({
  placeholder,
  rows = 2,
  autoFocus,
  send,
  onDone,
}: {
  placeholder: string;
  rows?: number;
  autoFocus?: boolean;
  send: (body: string) => Promise<SupportThreadDetailDto>;
  onDone: (d: SupportThreadDetailDto) => void;
}) {
  const t = useT();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const tooLong = text.length > SUPPORT_MESSAGE_MAX;

  const submit = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!text.trim() || tooLong || busy) return;
    setBusy(true);
    setError(null);
    try {
      onDone(await send(text.trim()));
      setText("");
    } catch (err) {
      setError(err instanceof ApiError && err.status === 0 ? t.common.serverDown : (err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className="support__compose" onSubmit={submit}>
      <textarea
        value={text}
        rows={rows}
        placeholder={placeholder}
        aria-label={placeholder}
        autoFocus={autoFocus}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          // Enter gửi, Shift+Enter xuống dòng
          if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault();
            void submit();
          }
        }}
      />
      {(error || tooLong) && <span className="support__error">{tooLong ? t.support.tooLong(SUPPORT_MESSAGE_MAX) : error}</span>}
      <button type="submit" className="btn btn--primary btn--sm" disabled={busy || !text.trim() || tooLong}>
        {busy ? t.support.sending : t.support.send}
      </button>
    </form>
  );
}

function BellIcon() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" aria-hidden>
      <path
        d="M6 9.5a6 6 0 1 1 12 0c0 3.2.8 5.2 1.6 6.4.4.6 0 1.4-.7 1.4H5.1c-.7 0-1.1-.8-.7-1.4C5.2 14.7 6 12.7 6 9.5Z"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinejoin="round"
      />
      <path d="M9.8 20a2.4 2.4 0 0 0 4.4 0" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  );
}

function CloseIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 18 18" fill="none" aria-hidden>
      <path d="M4.5 4.5l9 9M13.5 4.5l-9 9" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  );
}
