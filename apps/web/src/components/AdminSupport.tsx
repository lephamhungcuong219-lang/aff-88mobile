"use client";

/**
 * Trang admin, tab "Tin nhắn": hộp thư hỗ trợ. Bên trái các chủ đề (người dùng tự nhắn qua nút chuông, hoặc admin trả
 * lời một phản hồi), bên phải cuộc trò chuyện: trả lời ngay trong chủ đề đó, đóng / mở lại chủ đề.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { SUPPORT_MESSAGE_MAX, type SupportStatus, type SupportThreadDetailDto, type SupportThreadDto } from "@media/shared";
import { request } from "@/client/api";
import { TRIGGER_LABEL } from "./AdminFeedback";

type Runner = <T>(fn: () => Promise<T>, ok?: string) => Promise<T | undefined>;

const adm = <T,>(path: string, init?: RequestInit) => request<T>(`/api/acmeemca/kratos${path}`, init);
const json = (method: string, body?: unknown): RequestInit => ({ method, body: body === undefined ? undefined : JSON.stringify(body) });
const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString("vi-VN", { hour12: false }) : "—");

type User = { id: number; name: string; phone: string | null; email: string | null };
type AdminThread = SupportThreadDto & { user: User };
type AdminThreadDetail = SupportThreadDetailDto & { user: User };

/** Kiểm tra tin mới của chủ đề đang mở và danh sách. */
const POLL_MS = 15_000;

export function SupportTab({ run, openUser, initialThread }: { run: Runner; openUser: (id: number) => void; initialThread?: number | null }) {
  const [status, setStatus] = useState<SupportStatus | "">("open");
  const [threads, setThreads] = useState<AdminThread[] | null>(null);
  const [selected, setSelected] = useState<number | null>(initialThread ?? null);
  const [detail, setDetail] = useState<AdminThreadDetail | null>(null);
  const [reply, setReply] = useState("");
  const end = useRef<HTMLDivElement>(null);

  const loadList = useCallback(
    () => adm<{ threads: AdminThread[]; unread: number }>(`/support/threads?status=${status}`).then((d) => setThreads(d.threads), () => undefined),
    [status],
  );
  const loadThread = useCallback(
    (id: number) =>
      adm<AdminThreadDetail>(`/support/threads/${id}`).then(
        (d) => {
          setDetail(d);
          setThreads((list) => list?.map((x) => (x.id === id ? { ...x, unread: 0 } : x)) ?? list);
        },
        () => undefined,
      ),
    [],
  );

  useEffect(() => {
    void loadList();
    const timer = setInterval(() => void loadList(), POLL_MS);
    return () => clearInterval(timer);
  }, [loadList]);
  useEffect(() => {
    if (selected === null) return setDetail(null);
    void loadThread(selected);
    const timer = setInterval(() => void loadThread(selected), POLL_MS);
    return () => clearInterval(timer);
  }, [selected, loadThread]);
  const count = detail?.messages.length ?? 0;
  // không trả về kết quả của scrollIntoView: Chrome mới trả Promise, React sẽ coi là hàm dọn dẹp
  useEffect(() => {
    end.current?.scrollIntoView({ block: "end" });
  }, [count, detail?.id]);

  const send = async () => {
    if (!detail || !reply.trim()) return;
    const out = await run(() => adm<AdminThreadDetail>(`/support/threads/${detail.id}/messages`, json("POST", { body: reply.trim() })), "Đã gửi");
    if (out) {
      setDetail(out);
      setReply("");
      void loadList();
    }
  };
  const setThreadStatus = async (next: SupportStatus) => {
    if (!detail) return;
    const out = await run(() => adm<AdminThreadDetail>(`/support/threads/${detail.id}`, json("PATCH", { status: next })), next === "closed" ? "Đã đóng chủ đề" : "Đã mở lại");
    if (out) {
      setDetail(out);
      void loadList();
    }
  };

  return (
    <div className="spx">
      <aside className="spx__list adm__card">
        <div className="spx__filter">
          <h3>Tin nhắn</h3>
          <select value={status} onChange={(e) => setStatus(e.target.value as SupportStatus | "")} aria-label="Lọc chủ đề">
            <option value="open">Đang mở</option>
            <option value="closed">Đã đóng</option>
            <option value="">Tất cả</option>
          </select>
        </div>
        {threads && !threads.length && <p className="adm__muted">Không có chủ đề nào.</p>}
        <ul>
          {threads?.map((th) => (
            <li key={th.id}>
              <button
                type="button"
                className={`spx__item${th.id === selected ? " is-on" : ""}${th.unread ? " is-unread" : ""}`}
                onClick={() => setSelected(th.id)}
                data-thread={th.id}
              >
                <span className="spx__item-top">
                  <b>
                    #{th.user.id} {th.user.name}
                  </b>
                  {th.unread > 0 && <span className="adm__pill adm__pill--bad">{th.unread} mới</span>}
                </span>
                <span className="spx__subject">{th.subject}</span>
                {th.lastMessage && (
                  <span className="adm__muted spx__snippet">
                    {th.lastMessage.author === "admin" ? "Acme: " : ""}
                    {th.lastMessage.body}
                  </span>
                )}
                <span className="adm__muted">{when(th.lastMessageAt)}</span>
              </button>
            </li>
          ))}
        </ul>
      </aside>
      <section className="spx__chat adm__card">
        {!detail ? (
          <p className="adm__muted">Chọn một chủ đề bên trái.</p>
        ) : (
          <>
            <header className="spx__head">
              <div>
                <b>{detail.subject}</b>
                <span className="adm__muted">
                  {" "}
                  ·{" "}
                  <button type="button" className="link" onClick={() => openUser(detail.user.id)}>
                    #{detail.user.id} {detail.user.name}
                  </button>{" "}
                  · {detail.user.phone ?? detail.user.email ?? "—"}
                </span>
              </div>
              <span className={`adm__pill ${detail.status === "open" ? "adm__pill--ok" : ""}`}>{detail.status === "open" ? "Đang mở" : "Đã đóng"}</span>
              <button type="button" className="btn btn--sm" onClick={() => void setThreadStatus(detail.status === "open" ? "closed" : "open")}>
                {detail.status === "open" ? "Đóng chủ đề" : "Mở lại"}
              </button>
            </header>
            <div className="spx__messages">
              {detail.feedback && (
                <div className="support__quote">
                  <span className="support__tag">Trả lời phản hồi #{detail.feedback.id}</span>
                  <span className="support__quote-meta">
                    {TRIGGER_LABEL[detail.feedback.trigger]} · Run #{detail.feedback.runId ?? "đã xoá"}
                    {detail.feedback.videoIndex !== null ? ` · video ${detail.feedback.videoIndex}` : ""}
                    {detail.feedback.ratings.result ? ` · ${detail.feedback.ratings.result} sao` : ""} · {when(detail.feedback.createdAt)}
                  </span>
                  {detail.feedback.message && <q>{detail.feedback.message}</q>}
                </div>
              )}
              {detail.messages.map((m) => (
                <div key={m.id} className={`support__msg support__msg--${m.author === "admin" ? "user" : "admin"}`}>
                  <span className="support__who">
                    {m.author === "admin" ? "Acme" : detail.user.name} · {when(m.createdAt)}
                  </span>
                  <p>{m.body}</p>
                </div>
              ))}
              <div ref={end} />
            </div>
            <form
              className="spx__compose"
              onSubmit={(e) => {
                e.preventDefault();
                void send();
              }}
            >
              <textarea
                rows={3}
                value={reply}
                maxLength={SUPPORT_MESSAGE_MAX}
                placeholder="Trả lời trong chủ đề này (người dùng thấy ở nút chuông). Enter để gửi, Shift+Enter xuống dòng."
                aria-label="Trả lời chủ đề"
                onChange={(e) => setReply(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                    e.preventDefault();
                    void send();
                  }
                }}
              />
              <button type="submit" className="btn btn--sm btn--primary" disabled={!reply.trim()}>
                Gửi
              </button>
            </form>
          </>
        )}
      </section>
    </div>
  );
}
