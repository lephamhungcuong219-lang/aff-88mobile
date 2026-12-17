"use client";

/**
 * Trang admin: hộp thư phản hồi của người dùng (tab "Phản hồi") và trang "Trải nghiệm người dùng" (playbook):
 * app đang làm gì trong từng kịch bản run, người dùng thấy gì, dữ liệu nào về tới đây, và nhân viên cần làm gì tiếp.
 * Nội dung hướng dẫn / CTA lấy thẳng từ từ điển tiếng Việt và hằng số dùng chung, nên luôn khớp với app thật.
 */
import { useCallback, useEffect, useState } from "react";
import {
  FEEDBACK_STATUSES,
  FEEDBACK_TRIGGERS,
  KEY_ERRORS,
  USER_FIXABLE_ERRORS,
  type FeedbackContext,
  type FeedbackDto,
  type FeedbackStatus,
  type FeedbackTrigger,
} from "@media/shared";
import { request } from "@/client/api";
import vi from "@/i18n/vi";

type Runner = <T>(fn: () => Promise<T>, ok?: string) => Promise<T | undefined>;

const adm = <T,>(path: string, init?: RequestInit) => request<T>(`/api/acmeemca/kratos${path}`, init);
const json = (method: string, body?: unknown): RequestInit => ({ method, body: body === undefined ? undefined : JSON.stringify(body) });
const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString("vi-VN", { hour12: false }) : "—");

interface AdminFeedback extends FeedbackDto {
  context: FeedbackContext;
  user: { id: number; name: string; phone: string | null; email: string | null };
  run: { title: string | null; status: string } | null;
  /** Chủ đề chat của phản hồi (có khi đã trả lời), mở ở tab Tin nhắn. */
  threadId: number | null;
}

interface Incident {
  id: number;
  runId: number;
  kind: string;
  detail: Record<string, unknown>;
  createdAt: string;
  resolvedAt: string | null;
  userId: number | null;
  feedbackCount: number;
}

export interface FeedbackStats {
  new: number;
  last30: number;
  avgResult: number | null;
  contactOpen: number;
  openIncidents: number;
  failed7d: number;
  byTrigger: Partial<Record<FeedbackTrigger, number>>;
}

export const TRIGGER_LABEL: Record<FeedbackTrigger, string> = {
  run_failed: "Run lỗi",
  missing: "Thiếu file final",
  overlap: "Vượt ngưỡng trùng",
  success_prompt: "Chấm sao (thành công)",
  manual: "Tự mở form",
};

const STATUS_LABEL: Record<FeedbackStatus, string> = { new: "Mới", seen: "Đã xem", resolved: "Đã xử lý" };
const STATUS_PILL: Record<FeedbackStatus, string> = { new: "adm__pill--bad", seen: "adm__pill--warn", resolved: "adm__pill--ok" };

// ---------------------------------------------------------------- Hộp thư phản hồi

export function FeedbackTab({
  run,
  openUser,
  openPlaybook,
  openThread,
  initialTrigger,
}: {
  run: Runner;
  openUser: (id: number) => void;
  openPlaybook: () => void;
  openThread: (id: number) => void;
  initialTrigger?: FeedbackTrigger | "";
}) {
  const [status, setStatus] = useState<FeedbackStatus | "">("new");
  const [trigger, setTrigger] = useState<FeedbackTrigger | "">(initialTrigger ?? "");
  const [data, setData] = useState<{ items: AdminFeedback[]; total: number } | null>(null);
  const [stats, setStats] = useState<FeedbackStats | null>(null);
  const [incidents, setIncidents] = useState<Incident[] | null>(null);

  const load = useCallback(() => {
    void run(() => adm<{ items: AdminFeedback[]; total: number }>(`/feedback?limit=100&status=${status}&trigger=${trigger}`)).then((d) => d && setData(d));
    void run(() => adm<FeedbackStats>("/feedback/stats")).then((d) => d && setStats(d));
    void run(() => adm<Incident[]>("/incidents?open=1&limit=50")).then((d) => d && setIncidents(d));
  }, [run, status, trigger]);
  useEffect(load, [load]);

  return (
    <div className="adm__stack">
      <div className="adm__callout">
        <span>
          Mỗi phản hồi ghi rõ <b>CTA nào</b> người dùng đã bấm, kèm bước lỗi và mã lỗi lấy từ run. Xem từng kịch bản và việc cần làm ở trang <b>Trải nghiệm người dùng</b>.
        </span>
        <button type="button" className="btn btn--sm" onClick={openPlaybook}>
          Mở trang Trải nghiệm người dùng →
        </button>
      </div>

      {stats && <StatsStrip stats={stats} />}

      {incidents && incidents.length > 0 && (
        <section className="adm__card" data-adm="incidents">
          <h3>Sự cố tự phát hiện, chưa xử lý ({incidents.length})</h3>
          <p className="adm__muted">Video có trong kế hoạch nhưng không có file final: app tự ghi nhận khi người dùng mở trang Video, kể cả khi họ chưa báo.</p>
          <table className="adm__table">
            <thead>
              <tr>
                <th>Run</th>
                <th>Loại</th>
                <th>Chi tiết</th>
                <th>Chủ</th>
                <th>Phản hồi</th>
                <th>Phát hiện</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {incidents.map((i) => (
                <tr key={i.id}>
                  <td>#{i.runId}</td>
                  <td>{i.kind === "missing_file" ? "Thiếu file final" : i.kind}</td>
                  <td>{Array.isArray(i.detail.videos) ? `Video ${(i.detail.videos as number[]).join(", ")} / ${String(i.detail.total ?? "?")}` : JSON.stringify(i.detail)}</td>
                  <td>
                    {i.userId ? (
                      <button type="button" className="link" onClick={() => openUser(i.userId!)}>
                        #{i.userId}
                      </button>
                    ) : (
                      "—"
                    )}
                  </td>
                  <td>{i.feedbackCount > 0 ? <span className="adm__pill adm__pill--warn">{i.feedbackCount} phản hồi</span> : <span className="adm__muted">chưa báo</span>}</td>
                  <td>{when(i.createdAt)}</td>
                  <td>
                    <button type="button" className="btn btn--sm" onClick={() => void run(() => adm(`/incidents/${i.id}/resolve`, json("POST", { resolved: true })), "Đã đánh dấu xử lý").then(load)}>
                      Đã xử lý
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      <section className="adm__card">
        <div className="adm__row">
          <h3 style={{ margin: 0, marginRight: "auto" }}>Phản hồi {data ? `(${data.total})` : ""}</h3>
          <label>
            Trạng thái{" "}
            <select value={status} onChange={(e) => setStatus(e.target.value as FeedbackStatus | "")} aria-label="Lọc trạng thái">
              <option value="">Tất cả</option>
              {FEEDBACK_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {STATUS_LABEL[s]}
                </option>
              ))}
            </select>
          </label>
          <label>
            Kịch bản{" "}
            <select value={trigger} onChange={(e) => setTrigger(e.target.value as FeedbackTrigger | "")} aria-label="Lọc kịch bản">
              <option value="">Tất cả</option>
              {FEEDBACK_TRIGGERS.map((s) => (
                <option key={s} value={s}>
                  {TRIGGER_LABEL[s]}
                </option>
              ))}
            </select>
          </label>
          <button type="button" className="btn btn--sm" onClick={load}>
            Tải lại
          </button>
        </div>
        {!data ? (
          <p className="adm__muted">Đang tải…</p>
        ) : data.items.length === 0 ? (
          <p className="adm__muted">Không có phản hồi nào khớp bộ lọc.</p>
        ) : (
          <div className="fbx">
            {data.items.map((f) => (
              <FeedbackItem key={f.id} f={f} run={run} openUser={openUser} openThread={openThread} onSaved={load} />
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

export function StatsStrip({ stats }: { stats: FeedbackStats }) {
  const cells: [string, string, string?][] = [
    ["Chưa xem", String(stats.new), stats.new > 0 ? "is-bad" : undefined],
    ["Chờ liên hệ lại", String(stats.contactOpen), stats.contactOpen > 0 ? "is-warn" : undefined],
    ["Sự cố chưa xử lý", String(stats.openIncidents), stats.openIncidents > 0 ? "is-warn" : undefined],
    ["Run lỗi 7 ngày", String(stats.failed7d)],
    ["Phản hồi 30 ngày", String(stats.last30)],
    ["Điểm kết quả TB 30 ngày", stats.avgResult === null ? "—" : `${stats.avgResult.toLocaleString("vi-VN")} ★`],
  ];
  return (
    <div className="adm__stats">
      {cells.map(([label, value, cls]) => (
        <div key={label} className={`adm__stat ${cls ?? ""}`}>
          <span>{label}</span>
          <b>{value}</b>
        </div>
      ))}
    </div>
  );
}

function FeedbackItem({ f, run, openUser, openThread, onSaved }: { f: AdminFeedback; run: Runner; openUser: (id: number) => void; openThread: (id: number) => void; onSaved: () => void }) {
  const [status, setStatus] = useState<FeedbackStatus>(f.status);
  const [reply, setReply] = useState(f.reply ?? "");
  const dirty = status !== f.status || reply.trim() !== (f.reply ?? "");
  const ctx = f.context ?? {};
  const ratings = Object.entries(f.ratings) as [keyof typeof vi.feedback.ratings, number][];
  return (
    <article className={`fbx__item is-${f.status}`} data-feedback={f.id}>
      <header className="fbx__head">
        <span className={`adm__pill ${STATUS_PILL[f.status]}`}>{STATUS_LABEL[f.status]}</span>
        <span className="adm__pill">{TRIGGER_LABEL[f.trigger]}</span>
        <b>
          Run #{f.runId ?? "đã xoá"}
          {f.videoIndex !== null ? ` · Video ${f.videoIndex}` : " · cả lần chạy"}
        </b>
        <span className="adm__muted">{when(f.createdAt)}</span>
      </header>
      <div className="fbx__body">
        <div className="fbx__col">
          <span className="adm__muted">Người gửi</span>
          <button type="button" className="link" onClick={() => openUser(f.user.id)}>
            #{f.user.id} {f.user.name}
          </button>
          {f.contactOk ? (
            <span className="adm__pill adm__pill--warn">Cho phép liên hệ: {f.user.phone ?? f.user.email ?? "—"}</span>
          ) : (
            <span className="adm__muted">Không muốn được liên hệ</span>
          )}
        </div>
        <div className="fbx__col">
          <span className="adm__muted">Ngữ cảnh (tự điền)</span>
          <span>
            {f.run?.title ?? "—"} · {ctx.runStatus ?? f.run?.status ?? "?"}
            {ctx.keyMode ? ` · key ${ctx.keyMode}` : ""}
          </span>
          {(ctx.errorCode || ctx.failedStep || f.stepKey) && (
            <span>
              <code className="adm__mono">{ctx.errorCode ?? "—"}</code> ở bước {f.stepKey ?? ctx.failedStep ?? "?"}
              {ctx.errorKind && <span className={`adm__pill ${ctx.errorKind === "system" ? "adm__pill--bad" : ""}`}>{ctx.errorKind === "system" ? "lỗi hệ thống" : "lỗi người dùng tự sửa được"}</span>}
            </span>
          )}
        </div>
        <div className="fbx__col fbx__col--wide">
          {ratings.length > 0 && (
            <span>
              {ratings.map(([k, v]) => (
                <span key={k} className="fbx__rating">
                  {k === "result" ? "Kết quả" : vi.feedback.ratings[k as "experience" | "process"]}: <b aria-label={`${v}/5`}>{"★".repeat(v)}<span className="fbx__off">{"★".repeat(5 - v)}</span></b>
                </span>
              ))}
            </span>
          )}
          {f.issues.length > 0 && (
            <span className="fbx__chips">
              {f.issues.map((i) => (
                <span key={i} className="chip">
                  {vi.feedback.issues[i]}
                </span>
              ))}
            </span>
          )}
          {f.message ? <blockquote className="fbx__msg">{f.message}</blockquote> : <span className="adm__muted">Không có lời nhắn.</span>}
        </div>
      </div>
      <footer className="fbx__foot">
        <label>
          Trạng thái{" "}
          <select value={status} onChange={(e) => setStatus(e.target.value as FeedbackStatus)}>
            {FEEDBACK_STATUSES.map((s) => (
              <option key={s} value={s}>
                {STATUS_LABEL[s]}
              </option>
            ))}
          </select>
        </label>
        <textarea
          rows={2}
          value={reply}
          placeholder="Lời nhắn gửi người dùng: thành tin nhắn trong hộp chat (nút chuông) của họ, gắn với phản hồi này, và hiện dưới phản hồi (ví dụ: đã hoàn tiền video 2, đã sửa lỗi…)"
          aria-label={`Trả lời phản hồi ${f.id}`}
          onChange={(e) => setReply(e.target.value)}
        />
        <button
          type="button"
          className="btn btn--sm btn--primary"
          disabled={!dirty}
          onClick={() => void run(() => adm(`/feedback/${f.id}`, json("PATCH", { status, reply: reply.trim() || null })), "Đã lưu phản hồi").then(onSaved)}
        >
          Lưu
        </button>
        {f.threadId !== null && (
          <button type="button" className="btn btn--sm" onClick={() => openThread(f.threadId!)}>
            Mở cuộc trò chuyện
          </button>
        )}
      </footer>
    </article>
  );
}

// ---------------------------------------------------------------- Trải nghiệm người dùng (playbook)

const g = vi.feedback.guide;
const r = vi.results;

interface Scenario {
  id: string;
  title: string;
  trigger: FeedbackTrigger;
  when: string;
  sees: string[];
  tour: { key: string; anchor: string; title: string; body: string; buttons: string }[];
  data: string;
  todo: string[];
  sla: string;
}

const SCENARIOS: Scenario[] = [
  {
    id: "run-failed",
    title: "1. Run lỗi do hệ thống",
    trigger: "run_failed",
    when: "Run dừng với mã lỗi phía Acme: lỗi xử lý video, Gemini trả sai, lỗi máy chủ, key của Acme hỏng, mã lạ…",
    sees: [
      "Banner đỏ “Dừng ở bước N” kèm mã lỗi và cách xử lý.",
      `Nút chính trong banner: “${vi.feedback.reportFailed}”, kèm dòng “${vi.feedback.reportFailedHint}”.`,
      `Link “${vi.feedback.reportFailed} →” trong ô lỗi của bước bị lỗi.`,
      "Form báo lỗi: tự chọn sẵn “Bước này lẽ ra phải chạy được”, nhắc run lỗi không tính phí, không hỏi điểm “kết quả”.",
    ],
    tour: [
      { key: "run-failed", anchor: "Node bước bị lỗi (sơ đồ quy trình)", title: g.failedTitle, body: g.failedBody, buttons: "Tiếp" },
      { key: "run-failed-feedback", anchor: "Nút báo lỗi trong banner", title: g.failedCtaTitle, body: g.failedCtaBody, buttons: `${g.later} / ${g.send} (mở form)` },
    ],
    data: "trigger = run_failed, videoIndex = null, stepKey = bước lỗi; context: runStatus, failedStep, errorCode, errorKind = system, keyMode.",
    todo: [
      "Mở log của bước lỗi (tab Run / video → run), đối chiếu mã lỗi trong ngữ cảnh.",
      "Lỗi lặp lại ở nhiều run cùng mã: báo dev, ghi số run vào ticket.",
      "Run lỗi đã không tính phí: nếu người dùng báo “Phí chưa hợp lý”, kiểm tra sổ cái của user.",
      "Người dùng cho phép liên hệ: gọi / nhắn trong giờ làm việc, rồi ghi lời nhắn và đổi trạng thái “Đã xử lý”.",
    ],
    sla: "Trả lời trong 24 giờ làm việc",
  },
  {
    id: "run-failed-user",
    title: "2. Run lỗi người dùng tự sửa được",
    trigger: "run_failed",
    when: `Mã lỗi luôn do người dùng (${USER_FIXABLE_ERRORS.join(", ")}) hoặc lỗi key / hạn mức (${KEY_ERRORS.join(", ")}) khi chạy bằng key của họ.`,
    sees: [
      "Banner đỏ với cách tự xử lý (kiểm tra key, đổi link, đổi cấu hình…).",
      `Nút phụ “${vi.feedback.reportFailed}” (không nổi bật, không có dòng mời).`,
      "Không có hướng dẫn: mời báo lỗi ở đây chỉ làm nhiễu và khiến người dùng tưởng lỗi do Acme.",
    ],
    tour: [],
    data: "trigger = run_failed; context.errorKind = user.",
    todo: [
      "Trả lời bằng cách tự xử lý cụ thể (link tài liệu Docs), không cần sửa code.",
      "Nhiều phản hồi “lẽ ra phải chạy được” cho cùng một mã lỗi người dùng: có thể phân loại sai → báo dev xem lại USER_FIXABLE_ERRORS / KEY_ERRORS.",
    ],
    sla: "Trả lời trong 2 ngày làm việc",
  },
  {
    id: "success",
    title: "3. Run thành công, không cảnh báo",
    trigger: "success_prompt",
    when: "Mọi video có file và không vượt mức trùng.",
    sees: [
      `Thẻ “${vi.feedback.rate.title}” với 5 sao, chỉ hiện sau khi người dùng đã xem một video hoặc bấm tải về.`,
      "4–5 sao: gửi ngay bằng một chạm, hiện lời cảm ơn.",
      `1–3 sao: mở thêm “${vi.feedback.rate.lowTitle}” (chọn vấn đề, lời nhắn) rồi mới gửi.`,
      `“${vi.feedback.rate.later}”: ẩn cho run này. Bấm “Để sau” 2 lần liên tiếp thì 3 run tiếp theo không hỏi.`,
      "Dòng “Bạn thấy video này bị lỗi?” dưới mỗi video vẫn còn (trigger manual).",
    ],
    tour: [],
    data: "trigger = success_prompt, videoIndex = null, ratings.result = 1–5.",
    todo: [
      "1–3 sao: đọc lý do, xem video của run, trả lời trong 3 ngày.",
      "Theo dõi điểm kết quả trung bình 30 ngày (đầu tab Phản hồi); giảm hơn 0,3 so với tháng trước: báo nhóm sản phẩm.",
      "5 sao kèm lời nhắn tốt: có thể xin phép dùng làm đánh giá (chỉ khi cho phép liên hệ).",
    ],
    sla: "1–3 sao: 3 ngày làm việc; 4–5 sao: không cần trả lời",
  },
  {
    id: "overlap",
    title: "4. Run thành công, có video vượt ngưỡng trùng",
    trigger: "overlap",
    when: "Đoạn giống video gốc hoặc đoạn trùng với video khác dài hơn mức tối đa của run (màu đỏ).",
    sees: [
      "Số giây / nút video tô đỏ; không có thẻ chấm sao (tránh chồng CTA).",
      "Dòng “Bạn thấy video này bị lỗi?” viền đỏ; form hỏi về cảnh báo, chọn sẵn “Mức trùng chưa hợp lý”.",
    ],
    tour: [
      { key: "overlap-source", anchor: "Số giây đỏ ở dòng “Với video gốc”", title: r.guideSourceTitle, body: "Video vi phạm mức nào, vượt bao nhiêu giây (điền số thật).", buttons: "Tiếp" },
      { key: "overlap-videos", anchor: "Nút video bị trùng (đỏ)", title: r.guideVideosTitle, body: "Video nào trùng, mức tối đa bao nhiêu (điền số thật).", buttons: "Tiếp" },
      { key: "overlap-feedback", anchor: "Dòng “Bạn thấy video này bị lỗi?”", title: g.overlapTitle, body: g.overlapBody, buttons: `${g.later} / ${g.send} (mở form)` },
    ],
    data: "trigger = overlap, videoIndex = video vi phạm; issues thường có overlap_disagree.",
    todo: [
      "Gom phản hồi “Mức trùng chưa hợp lý” mỗi tuần: nhiều người cùng thấy mức mặc định quá chặt → đề xuất chỉnh REORDER_SOURCE_RUN_MAX_S / REORDER_MAX_SHARED_RUN_S.",
      "Không hứa video “an toàn” với nền tảng: trả lời theo trang Miễn trừ trách nhiệm.",
    ],
    sla: "Trả lời trong 3 ngày làm việc",
  },
  {
    id: "missing",
    title: "5. Run xong nhưng thiếu file final",
    trigger: "missing",
    when: "Video có trong báo cáo (kế hoạch) nhưng không có file trong output/final.",
    sees: [
      `Banner vàng ở đầu trang: “${vi.feedback.missingBannerTitle(1, 3)}” + “${vi.feedback.missingBannerBody}” + nút “${vi.feedback.missingBannerCta}”.`,
      "Video thiếu có dấu “?” trong danh sách và trình phát; không tải được.",
      "Mở trang là tự chuyển tới video thiếu; form phản hồi mở sẵn dưới video, chọn sẵn “Thiếu video này”.",
      "App tự ghi sự cố (run_incidents) ngay khi trang Video được mở, không chờ người dùng báo.",
    ],
    tour: [
      { key: "missing-file", anchor: "Trình phát có dấu “?”", title: g.missingTitle(2), body: g.missingBody, buttons: "Tiếp" },
      { key: "missing-file-feedback", anchor: "Form phản hồi của video thiếu", title: g.missingCtaTitle, body: g.missingCtaBody, buttons: `${g.later} / ${g.send} (tới form)` },
    ],
    data: "trigger = missing, videoIndex = video thiếu; sự cố missing_file với danh sách video thiếu.",
    todo: [
      "Xử lý từ bảng “Sự cố tự phát hiện” ở tab Phản hồi, kể cả khi người dùng chưa báo.",
      "Xem log bước Ghép video của run; lỗi hệ thống → hoàn tiền phần video thiếu (tab Run / video → Hoàn tiền) và ghi lời nhắn.",
      "Xong thì bấm “Đã xử lý” ở sự cố và đổi trạng thái phản hồi liên quan.",
    ],
    sla: "Trong 24 giờ, chủ động",
  },
];

const FLOW = [
  ["Người dùng gặp tình huống", "Run lỗi, run xong, cảnh báo, thiếu file"],
  ["CTA / hướng dẫn một lần", "Đúng chỗ, đúng lúc, không chồng nhau"],
  ["Form tự điền ngữ cảnh", "Bước lỗi, mã lỗi, video, nguồn CTA"],
  ["Hộp thư admin", "Lọc theo kịch bản, trạng thái Mới"],
  ["Xử lý & trả lời", "Đã xem → Đã xử lý, có lời nhắn"],
  ["Người dùng thấy kết quả", "“Acme đã xử lý” + lời nhắn ngay trên run"],
];

export function PlaybookTab({ openInbox }: { openInbox: (trigger: FeedbackTrigger | "") => void }) {
  return (
    <div className="pb">
      <header className="pb__hero">
        <span className="pb__eyebrow">DÀNH CHO ADMIN & NHÂN VIÊN</span>
        <h2>Trải nghiệm người dùng: app làm gì trong từng kịch bản run</h2>
        <p>
          Trang này mô tả chính xác người dùng thấy gì khi chạy video (CTA, hướng dẫn một lần, nội dung chữ), dữ liệu nào về tới hộp thư Phản hồi, và việc nhân viên cần làm tiếp. Nội dung chữ được lấy
          trực tiếp từ app nên luôn khớp với bản đang chạy.
        </p>
        <div className="adm__row">
          <button type="button" className="btn btn--primary btn--sm" onClick={() => openInbox("")}>
            Mở hộp thư Phản hồi
          </button>
          <a className="btn btn--sm" href="#pb-errors">
            Phân loại lỗi
          </a>
          <a className="btn btn--sm" href="#pb-rules">
            Quy tắc không làm phiền
          </a>
        </div>
      </header>

      <section className="pb__section">
        <h3>Vòng phản hồi</h3>
        <ol className="pb__flow">
          {FLOW.map(([title, sub], i) => (
            <li key={title}>
              <span className="pb__flow-n">{i + 1}</span>
              <b>{title}</b>
              <span>{sub}</span>
            </li>
          ))}
        </ol>
      </section>

      <section className="pb__section">
        <h3>Mức độ chủ động theo kịch bản</h3>
        <table className="adm__table pb__matrix">
          <thead>
            <tr>
              <th>Kịch bản</th>
              <th>Mức chủ động</th>
              <th>CTA</th>
              <th>Hướng dẫn một lần</th>
              <th>Trigger</th>
            </tr>
          </thead>
          <tbody>
            {[
              ["Run thành công, không cảnh báo", "Thấp", "Thẻ chấm sao sau khi xem / tải", "Không", "success_prompt"],
              ["Run thành công, vượt ngưỡng trùng", "Trung bình", "Dòng báo lỗi viền đỏ dưới video", "3 bước, bước cuối tới CTA", "overlap"],
              ["Thiếu file final", "Cao", "Banner đầu trang + form mở sẵn", "2 bước: video → form", "missing"],
              ["Run lỗi do hệ thống", "Cao", "Nút chính trong banner lỗi + link trong ô lỗi", "2 bước: node lỗi → CTA", "run_failed"],
              ["Run lỗi người dùng tự sửa được", "Thấp", "Nút phụ trong banner lỗi", "Không", "run_failed"],
            ].map((row) => (
              <tr key={row[0]}>
                {row.map((c, i) => (
                  <td key={i}>{i === 4 ? <code className="adm__mono">{c}</code> : c}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      {SCENARIOS.map((s) => (
        <section key={s.id} id={`pb-${s.id}`} className="pb__section pb__scenario">
          <div className="pb__scenario-head">
            <h3>{s.title}</h3>
            <span className="adm__pill">{s.sla}</span>
            <button type="button" className="btn btn--sm" onClick={() => openInbox(s.trigger)}>
              Xem phản hồi “{TRIGGER_LABEL[s.trigger]}” →
            </button>
          </div>
          <p className="pb__when">
            <b>Khi nào:</b> {s.when}
          </p>
          <div className="pb__cols">
            <div>
              <h4>Người dùng thấy</h4>
              <ul>
                {s.sees.map((x) => (
                  <li key={x}>{x}</li>
                ))}
              </ul>
            </div>
            <div>
              <h4>Nhân viên cần làm</h4>
              <ol>
                {s.todo.map((x) => (
                  <li key={x}>{x}</li>
                ))}
              </ol>
            </div>
          </div>
          {s.tour.length > 0 && (
            <div className="pb__tour">
              <h4>Hướng dẫn một lần (mỗi tài khoản xem một lần, khoá trang tới khi bấm nút)</h4>
              <div className="pb__steps">
                {s.tour.map((step, i) => (
                  <div key={step.key} className="pb__step">
                    <span className="pb__step-n">
                      Bước {i + 1}/{s.tour.length} · <code className="adm__mono">{step.key}</code>
                    </span>
                    <span className="adm__muted">Chỉ vào: {step.anchor}</span>
                    <b>{step.title}</b>
                    <p>{step.body}</p>
                    <span className="pb__buttons">Nút: {step.buttons}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
          <p className="pb__data">
            <b>Dữ liệu về hộp thư:</b> {s.data}
          </p>
        </section>
      ))}

      <section id="pb-errors" className="pb__section">
        <h3>Phân loại lỗi: ai sửa được?</h3>
        <p className="adm__muted">Quyết định có hiện hướng dẫn mời báo lỗi hay không. Mã không có trong hai nhóm dưới đây đều tính là lỗi hệ thống.</p>
        <table className="adm__table">
          <thead>
            <tr>
              <th>Nhóm</th>
              <th>Mã lỗi</th>
              <th>Phân loại</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>Người dùng tự sửa</td>
              <td>{USER_FIXABLE_ERRORS.map((c) => <code key={c} className="adm__mono">{c} </code>)}</td>
              <td>Luôn là lỗi người dùng</td>
            </tr>
            <tr>
              <td>Key / hạn mức</td>
              <td>{KEY_ERRORS.map((c) => <code key={c} className="adm__mono">{c} </code>)}</td>
              <td>Lỗi người dùng khi chạy bằng key của họ; lỗi hệ thống khi chạy bằng key của Acme</td>
            </tr>
            <tr>
              <td>Còn lại</td>
              <td>E_FFMPEG, E_INVALID_ANSWER, E_SERVER, E_UNEXPECTED, mã lạ…</td>
              <td>Lỗi hệ thống</td>
            </tr>
          </tbody>
        </table>
      </section>

      <section id="pb-rules" className="pb__section">
        <h3>Quy tắc không làm phiền</h3>
        <ul>
          <li>Mỗi hướng dẫn một lần cho mỗi tài khoản, trên mọi thiết bị (users.guides_seen). Admin vào thay tài khoản (impersonate) không làm mất hướng dẫn của người dùng thật.</li>
          <li>Không bao giờ có hai lớp chặn cùng lúc: hướng dẫn run lỗi chờ hộp thoại “hết lượt chạy lại” đóng xong mới hiện.</li>
          <li>Chỉ một CTA nổi bật mỗi trang: có cảnh báo hoặc thiếu file thì không hiện thẻ chấm sao.</li>
          <li>Thẻ chấm sao chỉ hiện sau khi người dùng xem / tải video; mỗi run hỏi một lần; “Để sau” 2 lần liên tiếp thì nghỉ 3 run.</li>
          <li>Hướng dẫn bắt xem hết, nhưng không ép gửi phản hồi: bước cuối luôn có “Để sau”.</li>
        </ul>
      </section>

      <section className="pb__section">
        <h3>Quy trình xử lý một phản hồi</h3>
        <ol className="pb__flow pb__flow--small">
          <li>
            <span className="pb__flow-n">1</span>
            <b>Mới</b>
            <span>Đọc ngữ cảnh: kịch bản, mã lỗi, video</span>
          </li>
          <li>
            <span className="pb__flow-n">2</span>
            <b>Đã xem</b>
            <span>Đang điều tra; người dùng thấy “Acme đã xem”</span>
          </li>
          <li>
            <span className="pb__flow-n">3</span>
            <b>Hành động</b>
            <span>Hoàn tiền, báo dev, gọi lại nếu được phép</span>
          </li>
          <li>
            <span className="pb__flow-n">4</span>
            <b>Đã xử lý</b>
            <span>Ghi lời nhắn: người dùng thấy ngay dưới phản hồi của họ</span>
          </li>
        </ol>
        <p className="adm__muted">Mọi thay đổi trạng thái và lời nhắn được ghi vào Nhật ký admin.</p>
      </section>
    </div>
  );
}
