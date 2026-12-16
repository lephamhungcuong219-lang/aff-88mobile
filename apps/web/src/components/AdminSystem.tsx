"use client";

/**
 * Admin → Hệ thống: hàng đợi xử lý (đang chạy, đang chờ, số run chạy cùng lúc), máy chủ (CPU, RAM, ổ đĩa),
 * sự kiện hệ thống (lỗi 5xx, run lỗi do hệ thống, ổ đầy, hàng đợi chờ lâu, trần chi phí key Acme) và kênh cảnh báo.
 */
import { useCallback, useEffect, useState } from "react";
import { stepLabel, isStepKey, type SlotPoolDto, type SystemEventListDto, type SystemStatusDto } from "@media/shared";
import { request } from "@/client/api";
import { fileSize } from "@/lib/format";

type Runner = <T>(fn: () => Promise<T>, ok?: string) => Promise<T | undefined>;

const json = (method: string, body?: unknown): RequestInit => ({ method, body: body === undefined ? undefined : JSON.stringify(body) });
const adm = <T,>(path: string, init?: RequestInit) => request<T>(`/api/acmeemca/kratos${path}`, init);
const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString("vi-VN", { hour12: false }) : "—");
const ago = (iso: string) => {
  const m = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60_000));
  return m < 60 ? `${m} phút` : `${Math.floor(m / 60)} giờ ${m % 60} phút`;
};

const KIND_LABEL: Record<string, string> = {
  "http.5xx": "Lỗi API (5xx)",
  "run.failed": "Run lỗi do hệ thống",
  "run.crash": "Run lỗi ngoài dự kiến",
  "run.interrupted": "Run làm sập server nhiều lần",
  "billing.settle": "Lỗi khi tính phí",
  "process.unhandled": "Lỗi không được xử lý",
  "pipeline.lock_lost": "Mất kết nối giữ hàng đợi",
  "pipeline.no_lock": "Không giữ được hàng đợi",
  "db.down": "Mất kết nối database",
  "disk.low": "Ổ đĩa sắp đầy",
  "queue.wait": "Hàng đợi chờ lâu",
  "queue.paused": "Hàng đợi đang tạm dừng",
  "acme.cap": "Chạm trần chi phí key Acme",
  "acme.cap80": "Qua 80% trần chi phí key Acme",
};

export function SystemTab({ run, openUser }: { run: Runner; openUser: (id: number) => void }) {
  const [status, setStatus] = useState<SystemStatusDto | null>(null);
  const [events, setEvents] = useState<SystemEventListDto | null>(null);
  const [openOnly, setOpenOnly] = useState(true);
  const [concurrency, setConcurrency] = useState<string | null>(null);
  const [unused, setUnused] = useState<{ saved: number; draft: string } | null>(null);
  useEffect(() => {
    void run(() => adm<{ unusedScenesPercent: number }>("/settings")).then((d) => d && setUnused({ saved: d.unusedScenesPercent, draft: String(d.unusedScenesPercent) }));
  }, [run]);
  const saveUnused = (value: number | null) =>
    void run(() => adm<{ unusedScenesPercent: number }>("/settings", json("PUT", { unusedScenesPercent: value })), "Đã lưu").then(
      (d) => d && setUnused({ saved: d.unusedScenesPercent, draft: String(d.unusedScenesPercent) }),
    );

  const load = useCallback(() => {
    void run(() => adm<SystemStatusDto>("/system")).then((d) => d && setStatus(d));
    void run(() => adm<SystemEventListDto>(`/system/events?limit=100${openOnly ? "&open=1" : ""}`)).then((d) => d && setEvents(d));
  }, [run, openOnly]);
  useEffect(() => {
    load();
    const timer = setInterval(load, 15_000);
    return () => clearInterval(timer);
  }, [load]);

  if (!status) return <p className="adm__muted">Đang tải…</p>;
  const q = status.queue;
  const h = status.host;
  const memUsed = h.memTotalBytes - h.memFreeBytes;
  const saveConcurrency = (value: number | null) =>
    void run(() => adm("/settings", json("PUT", { pipelineConcurrency: value })), value === 0 ? "Đã tạm dừng hàng đợi" : "Đã lưu").then(() => {
      setConcurrency(null);
      load();
    });

  return (
    <div className="adm__grid" data-testid="adm-system">
      <section className="adm__card adm__wide">
        <div className="adm__row">
          <h3 style={{ margin: 0, marginRight: "auto" }}>Hàng đợi xử lý</h3>
          <span className="adm__muted">
            {q.leader ? "Server này đang giữ hàng đợi" : q.worker ? <b className="adm__err">Server này không giữ được hàng đợi</b> : "Server này không chạy run (PIPELINE_WORKER=0)"}
          </span>
        </div>
        <div className="adm__row">
          <label>
            Số task CPU cùng lúc{" "}
            <input
              aria-label="Số task CPU cùng lúc"
              inputMode="numeric"
              style={{ width: 64 }}
              value={concurrency ?? String(q.concurrency)}
              onChange={(e) => setConcurrency(e.target.value.replace(/\D/g, ""))}
            />
          </label>
          <button type="button" className="btn btn--sm" disabled={concurrency === null || concurrency === ""} onClick={() => saveConcurrency(Number(concurrency))}>
            Lưu
          </button>
          {q.concurrency > 0 ? (
            <button type="button" className="btn btn--sm btn--danger" onClick={() => saveConcurrency(0)}>
              Tạm dừng hàng đợi
            </button>
          ) : (
            <b className="adm__err">Đang tạm dừng: run mới chỉ xếp hàng</b>
          )}
          <button type="button" className="btn btn--sm" onClick={() => saveConcurrency(null)}>
            Về mặc định ({q.concurrencyDefault})
          </button>
        </div>
        <p className="adm__muted">
          Task CPU = một bước dựng video (ffmpeg, OpenCV) của một run. Bước gọi AI / tải video không chiếm suất CPU, chỉ bị giới hạn số lần gọi
          cùng lúc của từng dịch vụ. Gợi ý cho máy này: <b>{status.recommendedConcurrency}</b> task CPU cùng lúc ({h.cpus} lõi,{" "}
          {fileSize(h.memTotalBytes)} RAM; mỗi task cần ~2,5 GB RAM lúc ghép video 4K). Mỗi task đang dùng {q.ffmpegThreads} luồng ffmpeg. Nhận tối đa{" "}
          {q.maxRuns} run cùng lúc; mỗi tài khoản tối đa {q.maxActiveRunsPerUser} lần chạy chưa xong (đặt mức riêng ở trang người dùng).
        </p>
        <Pools pools={q.pools} openUser={openUser} />
        <table className="adm__table">
          <thead>
            <tr>
              <th>Run</th>
              <th>Người dùng</th>
              <th>Trạng thái</th>
              <th>Bước</th>
              <th>Tạo lúc</th>
              <th>Đã chờ / chạy</th>
            </tr>
          </thead>
          <tbody>
            {[...q.running, ...q.queued].map((r, i) => (
              <tr key={r.id}>
                <td>
                  <a href={`/runs/${r.id}`} target="_blank" rel="noreferrer">
                    #{r.id}
                  </a>
                  {r.restarts > 0 && <span className="adm__muted"> · chạy tiếp {r.restarts} lần sau khi server khởi động lại</span>}
                </td>
                <td>
                  {r.userId ? (
                    <button type="button" className="link" onClick={() => openUser(r.userId!)}>
                      #{r.userId}
                    </button>
                  ) : (
                    "—"
                  )}
                </td>
                <td>{r.status === "running" ? "Đang chạy" : `Chờ · vị trí ${i - q.running.length + 1}`}</td>
                <td>{r.currentStep && isStepKey(r.currentStep) ? stepLabel(r.currentStep) : "—"}</td>
                <td>{when(r.createdAt)}</td>
                <td>{r.status === "running" && r.startedAt ? ago(r.startedAt) : ago(r.createdAt)}</td>
              </tr>
            ))}
            {!q.running.length && !q.queued.length && (
              <tr>
                <td colSpan={6} className="adm__muted">
                  Không có run nào đang chạy hay đang chờ.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </section>

      <section className="adm__card" data-testid="adm-ai-rules">
        <h3>Quy tắc AI</h3>
        {unused && (
          <div className="adm__row">
            <label>
              Được bỏ sót cảnh khi &quot;Dùng hết mọi cảnh&quot;{" "}
              <input
                aria-label="Phần trăm cảnh được bỏ sót"
                inputMode="decimal"
                style={{ width: 64 }}
                value={unused.draft}
                onChange={(e) => setUnused({ ...unused, draft: e.target.value.replace(/[^\d.]/g, "") })}
              />{" "}
              % thời lượng video gốc
            </label>
            <button
              type="button"
              className="btn btn--sm"
              aria-label="Lưu % cảnh được bỏ sót"
              disabled={unused.draft === "" || Number(unused.draft) > 100 || Number(unused.draft) === unused.saved}
              onClick={() => saveUnused(Number(unused.draft))}
            >
              Lưu
            </button>
            <button type="button" className="btn btn--sm" aria-label="% cảnh được bỏ sót về mặc định" onClick={() => saveUnused(null)}>
              Về mặc định (10%)
            </button>
          </div>
        )}
        <p className="adm__muted">
          &quot;Dùng hết mọi cảnh&quot; là <b>cố gắng</b> dùng hết: Gemini được dặn đưa mọi cảnh vào, nhưng được bỏ cảnh nếu đưa vào sẽ phạm quy tắc
          khác. Kế hoạch bỏ sót cảnh có tổng thời lượng tới mức này vẫn được nhận; quá mức thì bị yêu cầu sửa. Áp dụng cho các run chạy bước
          &quot;Nấu các cảnh&quot; sau khi lưu.
        </p>
      </section>

      <section className="adm__card">
        <h3>Máy chủ</h3>
        <table className="adm__kv">
          <tbody>
            <tr><td>CPU</td><td>{h.cpus} lõi · tải {h.loadAvg.map((n) => n.toFixed(2)).join(" / ")}</td></tr>
            <tr><td>RAM</td><td>{fileSize(memUsed)} / {fileSize(h.memTotalBytes)}</td></tr>
            <tr>
              <td>Ổ chứa video</td>
              <td>{h.diskFreeBytes !== null && h.diskTotalBytes !== null ? `còn ${fileSize(h.diskFreeBytes)} / ${fileSize(h.diskTotalBytes)}` : "không đọc được"}</td>
            </tr>
            <tr><td>Máy chạy được</td><td>{Math.floor(h.uptimeS / 86400)} ngày {Math.floor((h.uptimeS % 86400) / 3600)} giờ</td></tr>
          </tbody>
        </table>
      </section>

      <section className="adm__card">
        <h3>Kênh cảnh báo</h3>
        {events && events.channels.length ? (
          <p>Đang gửi tới: <b>{events.channels.join(", ")}</b>. Cùng một sự cố chỉ gửi lại sau 30 phút.</p>
        ) : (
          <p className="adm__err">
            Chưa cấu hình: sự cố chỉ lưu ở đây. Đặt TELEGRAM_BOT_TOKEN + TELEGRAM_CHAT_ID hoặc ALERT_WEBHOOK_URL (Slack / Discord) trong .env của server.
          </p>
        )}
        <div className="adm__row">
          <button type="button" className="btn btn--sm" onClick={() => void run(() => adm<{ sent: string[]; failed: string[] }>("/system/alerts/test", json("POST")), "Đã gửi tin thử")}>
            Gửi tin thử
          </button>
          <button
            type="button"
            className="btn btn--sm"
            onClick={() => void run(() => adm<{ problems: string[] }>("/system/check", json("POST"))).then((r) => r && load())}
          >
            Kiểm tra ngay
          </button>
        </div>
        <p className="adm__muted">Tự kiểm tra mỗi 5 phút: database, ổ đĩa, hàng đợi chờ lâu, trần chi phí key Acme. Theo dõi từ bên ngoài: trỏ UptimeRobot / Better Stack vào /api/health.</p>
      </section>

      <section className="adm__card adm__wide">
        <div className="adm__row">
          <h3 style={{ margin: 0, marginRight: "auto" }}>
            Sự cố hệ thống {events ? `(${events.open} chưa xử lý)` : ""}
          </h3>
          <label>
            <input type="checkbox" checked={openOnly} onChange={(e) => setOpenOnly(e.target.checked)} /> Chỉ chưa xử lý
          </label>
        </div>
        <table className="adm__table" data-testid="adm-system-events">
          <thead>
            <tr>
              <th>Loại</th>
              <th>Nội dung</th>
              <th>Số lần</th>
              <th>Gần nhất</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {events?.items.map((e) => (
              <tr key={e.id} className={e.resolvedAt ? "adm__muted" : undefined}>
                <td>
                  <span className={e.level === "error" ? "adm__err" : undefined}>{e.level === "error" ? "Lỗi" : "Cảnh báo"}</span> · {KIND_LABEL[e.kind] ?? e.kind}
                </td>
                <td style={{ maxWidth: 520, overflowWrap: "anywhere" }}>{e.message}</td>
                <td>{e.count}</td>
                <td>{when(e.lastAt)}</td>
                <td>
                  <button
                    type="button"
                    className="btn btn--sm"
                    onClick={() => void run(() => adm(`/system/events/${e.id}/resolve`, json("POST", { resolved: !e.resolvedAt })), e.resolvedAt ? "Đã mở lại" : "Đã đánh dấu xử lý").then(load)}
                  >
                    {e.resolvedAt ? "Mở lại" : "Đã xử lý"}
                  </button>
                </td>
              </tr>
            ))}
            {events && !events.items.length && (
              <tr>
                <td colSpan={5} className="adm__muted">
                  Không có sự cố nào{openOnly ? " chưa xử lý" : ""}.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </section>
    </div>
  );
}

const POOL_LABEL: Record<SlotPoolDto["resource"], string> = {
  cpu: "CPU (ffmpeg, OpenCV)",
  gemini: "Gemini",
  apify: "Apify",
  download: "Tải video",
};

/** Suất tài nguyên: task đang chạy và task đang chờ, theo đúng thứ tự sẽ được cấp suất (xoay vòng theo người dùng). */
function Pools({ pools, openUser }: { pools: SlotPoolDto[]; openUser: (id: number) => void }) {
  return (
    <table className="adm__table" data-testid="adm-pools">
      <thead>
        <tr>
          <th>Suất</th>
          <th>Đang dùng</th>
          <th>Đang chạy</th>
          <th>Đang chờ (theo thứ tự)</th>
        </tr>
      </thead>
      <tbody>
        {pools.map((p) => (
          <tr key={p.resource}>
            <td>{POOL_LABEL[p.resource]}</td>
            <td>
              {p.running.length} / {p.capacity}
            </td>
            <td>{p.running.length ? p.running.map((t) => <TaskChip key={`${t.runId}-${t.step}`} task={t} openUser={openUser} />) : "—"}</td>
            <td>
              {p.waiting.length
                ? p.waiting.map((t) => <TaskChip key={`${t.runId}-${t.step}`} task={t} openUser={openUser} />)
                : "—"}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function TaskChip({ task, openUser }: { task: SlotPoolDto["running"][number]; openUser: (id: number) => void }) {
  return (
    <div>
      {task.position !== null && <b>{task.position}. </b>}
      <a href={`/runs/${task.runId}`} target="_blank" rel="noreferrer">
        #{task.runId}
      </a>{" "}
      {isStepKey(task.step) ? stepLabel(task.step) : task.step}
      {task.userId !== null && (
        <>
          {" · "}
          <button type="button" className="link" onClick={() => openUser(task.userId!)}>
            user #{task.userId}
          </button>
        </>
      )}
      <span className="adm__muted"> · {ago(task.since)}</span>
    </div>
  );
}
