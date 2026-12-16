"use client";

/**
 * Admin → Chỉ số MVP: kích hoạt, quay lại, trả tiền (tính từ dữ liệu thật), theo tuần đăng ký; và kết quả thật của
 * người dùng (ghi chép sau khi gọi điện / nhắn Zalo với người dùng tích cực). Định nghĩa: packages/shared/src/metrics.ts.
 */
import { useCallback, useEffect, useState } from "react";
import {
  INTERVIEW_TARGET,
  METRIC_TARGETS,
  type InterviewCandidateDto,
  type InterviewChannel,
  type InterviewDto,
  type MetricPeriod,
  type MvpMetricsDto,
  type RateDto,
} from "@media/shared";
import { request } from "@/client/api";

type Runner = <T>(fn: () => Promise<T>, ok?: string) => Promise<T | undefined>;

const json = (method: string, body?: unknown): RequestInit => ({
  method,
  body: body === undefined ? undefined : JSON.stringify(body),
});
const adm = <T,>(path: string, init?: RequestInit) =>
  request<T>(`/api/acmeemca/kratos${path}`, init);
const day = (iso: string | null) =>
  iso ? new Date(iso).toLocaleDateString("vi-VN") : "—";
const pct = (r: number | null) =>
  r === null ? "—" : `${Math.round(r * 1000) / 10}%`;
const num = (n: number) => n.toLocaleString("vi-VN");

/** Mẫu nhỏ hơn thế này: con số dao động mạnh, chưa nên kết luận. */
const SMALL_SAMPLE = 20;

const PERIOD_LABEL: Record<MetricPeriod, string> = {
  "30": "30 ngày qua",
  "90": "90 ngày qua",
  all: "Từ trước tới nay",
};
const CHANNEL_LABEL: Record<InterviewChannel, string> = {
  phone: "Gọi điện",
  zalo: "Zalo",
  other: "Khác",
};

type Level = "good" | "warn" | "bad" | "none";
function level(rate: number | null, target: number): Level {
  if (rate === null) return "none";
  if (rate >= target) return "good";
  return rate >= target * 0.6 ? "warn" : "bad";
}
const LEVEL_TEXT: Record<Level, string> = {
  good: "Đạt mục tiêu",
  warn: "Gần đạt",
  bad: "Dưới mục tiêu",
  none: "Chưa đủ dữ liệu",
};

function Kpi({
  id,
  title,
  rate,
  target,
  targetText,
  definition,
  children,
}: {
  id: string;
  title: string;
  rate: RateDto;
  target: number;
  targetText: string;
  definition: string;
  children?: React.ReactNode;
}) {
  const lv = level(rate.rate, target);
  return (
    <section className={`adm__card adm-kpi is-${lv}`} data-testid={`kpi-${id}`}>
      <h3>{title}</h3>
      <div className="adm-kpi__value">
        <b>{pct(rate.rate)}</b>
        <span className="adm-kpi__badge">{LEVEL_TEXT[lv]}</span>
      </div>
      <p className="adm-kpi__count">
        {num(rate.hit)} / {num(rate.of)} người · mục tiêu {targetText}
      </p>
      {rate.of > 0 && rate.of < SMALL_SAMPLE && (
        <p className="adm__muted adm-kpi__note">
          Mẫu còn nhỏ (dưới {SMALL_SAMPLE} người): con số dao động mạnh, chưa
          nên kết luận.
        </p>
      )}
      <p className="adm__muted adm-kpi__note">{definition}</p>
      {children}
    </section>
  );
}

export function MetricsTab({
  run,
  openUser,
}: {
  run: Runner;
  openUser: (id: number) => void;
}) {
  const [period, setPeriod] = useState<MetricPeriod>("90");
  const [data, setData] = useState<MvpMetricsDto | null>(null);
  const [candidates, setCandidates] = useState<InterviewCandidateDto[] | null>(
    null,
  );
  const [interviews, setInterviews] = useState<InterviewDto[] | null>(null);
  const [writing, setWriting] = useState<InterviewCandidateDto | null>(null);

  const load = useCallback(() => {
    void run(() => adm<MvpMetricsDto>(`/metrics?period=${period}`)).then(
      (d) => d && setData(d),
    );
    void run(() => adm<InterviewCandidateDto[]>("/metrics/candidates")).then(
      (d) => d && setCandidates(d),
    );
    void run(() => adm<{ items: InterviewDto[] }>("/metrics/interviews")).then(
      (d) => d && setInterviews(d.items),
    );
  }, [run, period]);
  useEffect(load, [load]);

  if (!data) return <p className="adm__muted">Đang tải…</p>;
  const a = data.activation;
  const r = data.retention;
  const p = data.payment;
  const iv = data.interviews;
  return (
    <div className="adm__grid" data-testid="adm-metrics">
      <section className="adm__card adm__wide">
        <div className="adm__row">
          <h3 style={{ margin: 0, marginRight: "auto" }}>Chỉ số MVP</h3>
          <label>
            Người đăng ký trong{" "}
            <select
              value={period}
              onChange={(e) => setPeriod(e.target.value as MetricPeriod)}
              data-testid="metrics-period"
            >
              {(Object.keys(PERIOD_LABEL) as MetricPeriod[]).map((k) => (
                <option key={k} value={k}>
                  {PERIOD_LABEL[k]}
                </option>
              ))}
            </select>
          </label>
        </div>
        <p className="adm__muted">
          {num(data.signups)} người đăng ký trong{" "}
          {PERIOD_LABEL[data.period].toLowerCase()}. Không tính{" "}
          {num(data.internalUsers)} tài khoản nội bộ (đánh dấu ở tab Người dùng
          → chi tiết → &quot;Tài khoản nội bộ&quot;). Trả tiền là con số quan
          trọng nhất.
        </p>
      </section>

      <div className="adm__wide adm-kpis">
        <Kpi
          id="activation"
          title="1. Kích hoạt"
          rate={a}
          target={METRIC_TARGETS.activation}
          targetText="trên 50%"
          definition="Người đăng ký làm xong ít nhất 1 video trong 7 ngày đầu. Chỉ tính người đã đăng ký đủ 7 ngày."
        >
          <p className="adm-kpi__note">
            Chưa đủ 7 ngày: {num(a.pending)} người ({num(a.pendingActivated)} đã
            có video).
            {a.medianHoursToFirstVideo !== null && (
              <>
                {" "}
                Từ lúc đăng ký tới video đầu tiên: trung vị{" "}
                {a.medianHoursToFirstVideo} giờ.
              </>
            )}
          </p>
        </Kpi>
        <Kpi
          id="retention"
          title="2. Quay lại tuần 2"
          rate={r}
          target={METRIC_TARGETS.retention}
          targetText="trên 30%"
          definition="Trong số người đã chạy ở 7 ngày đầu, bao nhiêu người tạo run trong ngày 8–14. Chỉ tính người đã đăng ký đủ 14 ngày."
        >
          <p className="adm-kpi__note">
            Đang ở tuần 2, chưa tính: {num(r.pending)} người.
          </p>
        </Kpi>
        <Kpi
          id="payment"
          title="3. Trả tiền ★"
          rate={p}
          target={METRIC_TARGETS.payment}
          targetText="10–15% trở lên"
          definition="Trong số người đã hết miễn phí (lần đầu không đủ credit miễn phí cho thêm một video), bao nhiêu người nạp tiền thành công. Credit admin cấp tay không tính."
        >
          <p className="adm-kpi__note">
            Nạp khi chưa hết miễn phí: {num(p.paidBeforeLimit)} người. Đã nạp /
            mọi người đăng ký: {pct(p.ofSignups.rate)} ({num(p.ofSignups.hit)} /{" "}
            {num(p.ofSignups.of)}).
            {p.medianDaysToPay !== null && (
              <>
                {" "}
                Từ lúc hết miễn phí tới lần nạp đầu: trung vị{" "}
                {p.medianDaysToPay} ngày.
              </>
            )}
          </p>
        </Kpi>
        <section
          className={`adm__card adm-kpi is-${iv.people >= INTERVIEW_TARGET.min ? "good" : iv.people ? "warn" : "none"}`}
          data-testid="kpi-interviews"
        >
          <h3>4. Kết quả thật</h3>
          <div className="adm-kpi__value">
            <b>
              {iv.people} / {INTERVIEW_TARGET.min}–{INTERVIEW_TARGET.max}
            </b>
            <span className="adm-kpi__badge">người đã hỏi trực tiếp</span>
          </div>
          <table className="adm__kv">
            <tbody>
              <tr>
                <td>Lượt xem (trung vị, video cao nhất)</td>
                <td>{iv.medianViews === null ? "—" : num(iv.medianViews)}</td>
              </tr>
              <tr>
                <td>Có ra đơn</td>
                <td>
                  {pct(iv.withOrders.rate)} ({iv.withOrders.hit} /{" "}
                  {iv.withOrders.of})
                </td>
              </tr>
              <tr>
                <td>Kênh bị phạt</td>
                <td className={iv.penalized.hit ? "adm__err" : undefined}>
                  {pct(iv.penalized.rate)} ({iv.penalized.hit} /{" "}
                  {iv.penalized.of})
                </td>
              </tr>
            </tbody>
          </table>
          <p className="adm__muted adm-kpi__note">
            Gọi điện hoặc nhắn Zalo với 5–10 người tích cực (danh sách bên
            dưới), ghi lại câu trả lời. Form phản hồi trong app bổ sung, không
            thay được.
          </p>
        </section>
      </div>

      <section className="adm__card adm__wide">
        <h3>Theo tuần đăng ký</h3>
        <p className="adm__muted">
          Tuần còn mới (in nghiêng) chưa đủ ngày để kết luận về kích hoạt / quay
          lại.
        </p>
        <table className="adm__table" data-testid="metrics-cohorts">
          <thead>
            <tr>
              <th>Tuần (thứ Hai)</th>
              <th>Đăng ký</th>
              <th>Kích hoạt</th>
              <th>Quay lại tuần 2</th>
              <th>Trả tiền</th>
            </tr>
          </thead>
          <tbody>
            {data.cohorts.length === 0 && (
              <tr>
                <td colSpan={5} className="adm__muted">
                  Chưa có người đăng ký trong khoảng này.
                </td>
              </tr>
            )}
            {data.cohorts.map((c) => (
              <tr
                key={c.week}
                className={c.immature ? "adm-cohort--young" : undefined}
              >
                <td>{day(c.week)}</td>
                <td>{c.signups}</td>
                {[
                  [c.activation, METRIC_TARGETS.activation],
                  [c.retention, METRIC_TARGETS.retention],
                  [c.payment, METRIC_TARGETS.payment],
                ].map(([rate, target], i) => (
                  <td
                    key={i}
                    className={`adm-rate is-${level((rate as RateDto).rate, target as number)}`}
                  >
                    {pct((rate as RateDto).rate)}{" "}
                    <span className="adm__muted">
                      ({(rate as RateDto).hit}/{(rate as RateDto).of})
                    </span>
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section className="adm__card adm__wide">
        <h3>Nên hỏi trực tiếp: người dùng tích cực nhất</h3>
        <p className="adm__muted">
          Ưu tiên người đã đồng ý cho liên hệ trong form phản hồi, và người đã
          nạp tiền. Hỏi: video được bao nhiêu lượt xem, có ra đơn không, kênh có
          bị phạt không.
        </p>
        <table className="adm__table" data-testid="metrics-candidates">
          <thead>
            <tr>
              <th>Người dùng</th>
              <th>Liên hệ</th>
              <th>Video</th>
              <th>Chạy gần nhất</th>
              <th>Đã nạp</th>
              <th>Phản hồi</th>
              <th>Đã hỏi</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {candidates?.length === 0 && (
              <tr>
                <td colSpan={8} className="adm__muted">
                  Chưa có ai làm xong video.
                </td>
              </tr>
            )}
            {candidates?.map((c) => (
              <tr key={c.userId}>
                <td>
                  <button
                    type="button"
                    className="btn btn--sm btn--link"
                    onClick={() => openUser(c.userId)}
                  >
                    #{c.userId} {c.name}
                  </button>
                </td>
                <td>{[c.phone, c.email].filter(Boolean).join(" · ") || "—"}</td>
                <td>{c.videos}</td>
                <td>{day(c.lastRunAt)}</td>
                <td>{c.paid ? "Có" : "—"}</td>
                <td>
                  {c.contactOk ? "Cho liên hệ" : "—"}
                  {c.avgResult !== null && ` · kết quả ${c.avgResult}/5`}
                </td>
                <td>
                  {c.interviews
                    ? `${c.interviews} lần · ${day(c.lastInterviewAt)}`
                    : "—"}
                </td>
                <td>
                  <button
                    type="button"
                    className="btn btn--sm"
                    onClick={() => setWriting(c)}
                  >
                    Ghi kết quả
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {writing && (
          <InterviewForm
            key={writing.userId}
            who={writing}
            onCancel={() => setWriting(null)}
            onSave={(body) =>
              void run(
                () => adm("/metrics/interviews", json("POST", body)),
                "Đã ghi kết quả",
              ).then((ok) => {
                if (!ok) return;
                setWriting(null);
                load();
              })
            }
          />
        )}
      </section>

      <section className="adm__card adm__wide">
        <h3>Ghi chép phỏng vấn</h3>
        <table className="adm__table" data-testid="metrics-interviews">
          <thead>
            <tr>
              <th>Ngày</th>
              <th>Người dùng</th>
              <th>Kênh</th>
              <th>Lượt xem</th>
              <th>Số đơn</th>
              <th>Bị phạt</th>
              <th>Ghi chú</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {interviews?.length === 0 && (
              <tr>
                <td colSpan={8} className="adm__muted">
                  Chưa có ghi chép nào.
                </td>
              </tr>
            )}
            {interviews?.map((i) => (
              <tr key={i.id}>
                <td>{day(i.createdAt)}</td>
                <td>
                  #{i.userId} {i.userName}
                </td>
                <td>{CHANNEL_LABEL[i.channel]}</td>
                <td>{i.views === null ? "?" : num(i.views)}</td>
                <td>{i.orders === null ? "?" : num(i.orders)}</td>
                <td className={i.penalized ? "adm__err" : undefined}>
                  {i.penalized === null ? "?" : i.penalized ? "Có" : "Không"}
                </td>
                <td style={{ whiteSpace: "pre-wrap" }}>{i.note}</td>
                <td>
                  <button
                    type="button"
                    className="btn btn--sm btn--danger"
                    onClick={() => {
                      if (confirm("Xoá ghi chép này?"))
                        void run(
                          () =>
                            adm(`/metrics/interviews/${i.id}`, json("DELETE")),
                          "Đã xoá",
                        ).then(load);
                    }}
                  >
                    Xoá
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </div>
  );
}

function InterviewForm({
  who,
  onSave,
  onCancel,
}: {
  who: InterviewCandidateDto;
  onSave: (body: Record<string, unknown>) => void;
  onCancel: () => void;
}) {
  const [channel, setChannel] = useState<InterviewChannel>(
    who.phone ? "zalo" : "other",
  );
  const [views, setViews] = useState("");
  const [orders, setOrders] = useState("");
  const [penalized, setPenalized] = useState<"" | "yes" | "no">("");
  const [note, setNote] = useState("");
  const digits = (v: string) => v.replace(/\D/g, "");
  return (
    <form
      className="adm-interview"
      data-testid="interview-form"
      onSubmit={(e) => {
        e.preventDefault();
        onSave({
          userId: who.userId,
          channel,
          views: views || null,
          orders: orders || null,
          penalized: penalized === "" ? null : penalized === "yes",
          note,
        });
      }}
    >
      <b>
        Kết quả hỏi #{who.userId} {who.name}
      </b>
      <div className="adm__row">
        <label>
          Kênh{" "}
          <select
            value={channel}
            onChange={(e) => setChannel(e.target.value as InterviewChannel)}
          >
            {(Object.keys(CHANNEL_LABEL) as InterviewChannel[]).map((k) => (
              <option key={k} value={k}>
                {CHANNEL_LABEL[k]}
              </option>
            ))}
          </select>
        </label>
        <label>
          Lượt xem cao nhất{" "}
          <input
            inputMode="numeric"
            value={views}
            onChange={(e) => setViews(digits(e.target.value))}
            placeholder="không rõ"
            aria-label="Lượt xem cao nhất"
          />
        </label>
        <label>
          Số đơn ra được{" "}
          <input
            inputMode="numeric"
            value={orders}
            onChange={(e) => setOrders(digits(e.target.value))}
            placeholder="không rõ"
            aria-label="Số đơn ra được"
          />
        </label>
        <label>
          Kênh bị phạt?{" "}
          <select
            value={penalized}
            onChange={(e) => setPenalized(e.target.value as typeof penalized)}
            aria-label="Kênh bị phạt"
          >
            <option value="">Không rõ</option>
            <option value="no">Không</option>
            <option value="yes">Có</option>
          </select>
        </label>
      </div>
      <textarea
        rows={3}
        value={note}
        onChange={(e) => setNote(e.target.value)}
        placeholder="Ghi chú: nền tảng, ngách sản phẩm, điều họ thích / chưa thích…"
        aria-label="Ghi chú"
      />
      <div className="adm__row">
        <button type="submit" className="btn btn--sm btn--primary">
          Lưu
        </button>
        <button type="button" className="btn btn--sm" onClick={onCancel}>
          Huỷ
        </button>
      </div>
    </form>
  );
}
