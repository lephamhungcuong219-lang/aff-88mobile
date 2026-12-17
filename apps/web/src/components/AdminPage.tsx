"use client";

/**
 * Trang admin (backdoor cho dev, chỉ tiếng Việt): xem / sửa dữ liệu người dùng, credit, video, key, đơn nạp.
 * Gọi /api/acmeemca/kratos/* bằng cookie acme_admin (đăng nhập bằng ADMIN_TOKEN). Mọi thao tác ghi vào nhật ký admin.
 */
import { useCallback, useEffect, useState } from "react";
import type { AcmeKeyDto, AcmeKeyState, ProfileDto, ProfileSecretKey, RunListDto, RunSummaryDto, StoragePlanId, TopupOrderDto, TxDto, UserDto, WalletDto } from "@media/shared";
import { PROFILE_SECRETS } from "@media/shared";
import { ApiError, request } from "@/client/api";
import { refreshAccount } from "@/lib/account";
import { fileSize } from "@/lib/format";
import { KEEP_DAYS_PARTS, money, STORAGE_PLANS } from "@/lib/pricing";
import type { AcmeCostBreakdown, FeedbackTrigger } from "@media/shared";
import { FeedbackTab, PlaybookTab, StatsStrip, type FeedbackStats } from "./AdminFeedback";
import { SupportTab } from "./AdminSupport";
import { MetricsTab } from "./AdminMetrics";
import { VideosTab } from "./AdminVideos";
import { SystemTab } from "./AdminSystem";
import { GeminiUsageTab } from "./AdminGeminiUsage";

type Tab = "overview" | "metrics" | "ux" | "feedback" | "support" | "users" | "runs" | "videos" | "orders" | "keys" | "ai" | "system" | "audit";
const TABS: Tab[] = ["overview", "metrics", "ux", "feedback", "support", "users", "runs", "videos", "orders", "keys", "ai", "system", "audit"];
/** "#ux", "#feedback"…: mở thẳng tab đó (gửi link cho nhân viên). */
const tabFromHash = (): Tab => {
  const h = typeof window === "undefined" ? "" : window.location.hash.slice(1);
  return (TABS as string[]).includes(h) ? (h as Tab) : "overview";
};

interface Overview {
  counts: Record<string, number>;
  acme: { costThisMonth: AcmeCostBreakdown; busy: boolean; acmeMonthlyCap: number; acmeKeysPaused: boolean };
}

interface AdminUserRow extends UserDto {
  status: string;
  lastSeenAt: string | null;
  paid: number;
  free: number;
  runs: number;
  storageUsedBytes: number;
  /** Tổng dung lượng các gói còn hạn, và hạn muộn nhất. */
  packBytes: number;
  packUntil: string | null;
}

interface SessionInfo {
  id: number;
  createdAt: string;
  expiresAt: string;
  lastSeenAt: string;
  userAgent: string | null;
  ip: string | null;
  impersonatedBy: string | null;
  revokedAt: string | null;
  active: boolean;
}

interface UserDetail {
  user: UserDto & {
    status: string;
    note: string | null;
    lastSeenAt: string | null;
    termsAcceptedAt: string | null;
    /** Mức riêng (VIP / Enterprise); null = theo mặc định của server. */
    maxActiveRuns: number | null;
    maxActiveRunsDefault: number;
    /** Tài khoản nội bộ / thử: không tính vào Chỉ số MVP. */
    internal: boolean;
    freeExhaustedAt: string | null;
  };
  wallet: WalletDto;
  /** Credit admin cấp / thu hồi tay (tách khỏi tiền người dùng tự nạp). */
  adminCredits: { granted: number; revoked: number };
  /** Số dư ngăn đã nạp còn lại theo nguồn (tiêu credit admin cấp trước, rồi thưởng, rồi tiền tự nạp). */
  paidLeft: { user: number; bonus: number; admin: number };
  keys: ProfileDto;
  sessions: SessionInfo[];
  ledger: (TxDto & { userId: number })[];
  orders: (TopupOrderDto & { userId: number })[];
  runs: RunSummaryDto[];
}

const json = (method: string, body?: unknown): RequestInit => ({ method, body: body === undefined ? undefined : JSON.stringify(body) });
const adm = <T,>(path: string, init?: RequestInit) => request<T>(`/api/acmeemca/kratos${path}`, init);
const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString("vi-VN", { hour12: false }) : "—");

export function AdminPage() {
  const [authed, setAuthed] = useState<boolean | null>(null);
  const [tab, setTabState] = useState<Tab>("overview");
  const [userId, setUserId] = useState<number | null>(null);
  const [inboxTrigger, setInboxTrigger] = useState<FeedbackTrigger | "">("");
  const [newFeedback, setNewFeedback] = useState<number | null>(null);
  const [unreadSupport, setUnreadSupport] = useState(0);
  const [threadId, setThreadId] = useState<number | null>(null);
  const setTab = useCallback((next: Tab) => {
    setTabState(next);
    window.history.replaceState(window.history.state, "", next === "overview" ? window.location.pathname : `#${next}`);
  }, []);
  // mở link "#ux" / "#feedback" khi đang ở trang admin (chỉ đổi hash, không tải lại trang)
  useEffect(() => {
    const sync = () => setTabState(tabFromHash());
    sync();
    window.addEventListener("hashchange", sync);
    return () => window.removeEventListener("hashchange", sync);
  }, []);
  const [toast, setToast] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    adm("/session").then(
      () => setAuthed(true),
      () => setAuthed(false),
    );
  }, []);

  /** Chạy một thao tác, báo kết quả. */
  const run = useCallback(async <T,>(fn: () => Promise<T>, ok?: string): Promise<T | undefined> => {
    try {
      const out = await fn();
      if (ok) setToast({ ok: true, text: ok });
      return out;
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) setAuthed(false);
      setToast({ ok: false, text: e instanceof Error ? e.message : String(e) });
      return undefined;
    }
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 4000);
    return () => clearTimeout(timer);
  }, [toast]);

  // số phản hồi mới: hiện trên tab, để nhân viên thấy ngay khi mở trang admin
  useEffect(() => {
    if (!authed) return;
    adm<FeedbackStats>("/feedback/stats").then(
      (s) => setNewFeedback(s.new),
      () => undefined,
    );
  }, [authed, tab]);

  // số chủ đề có tin người dùng chưa đọc: hiện trên tab Tin nhắn, kiểm tra lại mỗi 30 giây
  useEffect(() => {
    if (!authed) return;
    const load = () =>
      adm<{ unread: number }>("/support/unread").then(
        (s) => setUnreadSupport(s.unread),
        () => undefined,
      );
    void load();
    const timer = setInterval(load, 30_000);
    return () => clearInterval(timer);
  }, [authed, tab]);

  if (authed === null) return <div className="adm">Đang tải…</div>;
  if (!authed) return <Login onDone={() => setAuthed(true)} />;

  const openUser = (id: number) => {
    setUserId(id);
    setTab("users");
  };
  const openThread = (id: number) => {
    setThreadId(id);
    setTab("support");
  };
  const openInbox = (trigger: FeedbackTrigger | "") => {
    setInboxTrigger(trigger);
    setTab("feedback");
  };

  return (
    <div className="adm">
      <header className="adm__head">
        <b>Acme admin</b>
        <span className="adm__muted">Backdoor cho dev · mọi thao tác được ghi nhật ký</span>
        <a
          className={`adm__ux-link${tab === "ux" ? " is-on" : ""}`}
          href="#ux"
          onClick={(e) => {
            e.preventDefault();
            setTab("ux");
          }}
        >
          📘 Trải nghiệm người dùng
        </a>
        <nav className="adm__tabs">
          {(
            [
              ["overview", "Tổng quan"],
              ["metrics", "Chỉ số MVP"],
              ["ux", "Trải nghiệm người dùng"],
              ["feedback", newFeedback ? `Phản hồi (${newFeedback} mới)` : "Phản hồi"],
              ["support", unreadSupport ? `Tin nhắn (${unreadSupport} chưa đọc)` : "Tin nhắn"],
              ["users", "Người dùng"],
              ["runs", "Run / video"],
              ["videos", "Kho video"],
              ["orders", "Nạp tiền"],
              ["keys", "Key của Acme"],
              ["ai", "Chi phí & thu chi AI"],
              ["system", "Hệ thống"],
              ["audit", "Nhật ký"],
            ] as [Tab, string][]
          ).map(([k, label]) => (
            <button key={k} type="button" className={tab === k ? "is-on" : ""} onClick={() => setTab(k)}>
              {label}
            </button>
          ))}
        </nav>
        <button type="button" className="btn btn--sm" onClick={() => void run(() => adm("/logout", json("POST"))).then(() => setAuthed(false))}>
          Thoát admin
        </button>
      </header>
      {toast && <div className={`adm__toast ${toast.ok ? "is-ok" : "is-err"}`}>{toast.text}</div>}
      {tab === "overview" && <OverviewTab run={run} openTab={setTab} />}
      {tab === "metrics" && <MetricsTab run={run} openUser={openUser} />}
      {tab === "ux" && <PlaybookTab openInbox={openInbox} />}
      {tab === "feedback" && <FeedbackTab key={inboxTrigger} run={run} openUser={openUser} openPlaybook={() => setTab("ux")} openThread={openThread} initialTrigger={inboxTrigger} />}
      {tab === "support" && <SupportTab key={threadId ?? "list"} run={run} openUser={openUser} initialThread={threadId} />}
      {tab === "users" && <UsersTab run={run} userId={userId} setUserId={setUserId} />}
      {tab === "runs" && <RunsTab run={run} openUser={openUser} />}
      {tab === "videos" && <VideosTab run={run} />}
      {tab === "orders" && <OrdersTab run={run} openUser={openUser} />}
      {tab === "keys" && <AcmeKeysTab run={run} />}
      {tab === "ai" && <GeminiUsageTab run={run} />}
      {tab === "system" && <SystemTab run={run} openUser={openUser} />}
      {tab === "audit" && <AuditTab />}
    </div>
  );
}

type Runner = <T>(fn: () => Promise<T>, ok?: string) => Promise<T | undefined>;

function Login({ onDone }: { onDone: () => void }) {
  const [token, setToken] = useState("");
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="adm adm--login">
      <form
        className="adm__card"
        onSubmit={(e) => {
          e.preventDefault();
          setError(null);
          adm("/login", json("POST", { token })).then(onDone, (err: Error) => setError(err.message));
        }}
      >
        {/* không ghi rõ đây là trang quản trị: người lạ mở được trang này cũng không biết nhập gì */}
        <b>Kratos</b>
        <input type="password" autoFocus autoComplete="off" aria-label="Mã truy cập" value={token} onChange={(e) => setToken(e.target.value)} placeholder="Mã truy cập" />
        {error && <p className="adm__err">{error}</p>}
        <button type="submit" className="btn btn--primary" disabled={!token}>
          Đăng nhập
        </button>
      </form>
    </div>
  );
}

// ---------------------------------------------------------------- Tổng quan

function OverviewTab({ run, openTab }: { run: Runner; openTab: (t: Tab) => void }) {
  const [data, setData] = useState<Overview | null>(null);
  const [fb, setFb] = useState<FeedbackStats | null>(null);
  useEffect(() => {
    void run(() => adm<FeedbackStats>("/feedback/stats")).then((d) => d && setFb(d));
  }, [run]);
  const [cap, setCap] = useState("");
  const [sweep, setSweep] = useState<{ dryRun: boolean; jobs: { jobId: string; runIds: number[]; userId: number; keptUntil: string; bytes: number }[]; freedBytes: number; expiredOrders: number; parts: { jobId: string; userId: number }[]; partsFreedBytes: number } | null>(null);
  const load = useCallback(() => {
    void run(() => adm<Overview>("/overview")).then((d) => {
      if (!d) return;
      setData(d);
      setCap(String(d.acme.acmeMonthlyCap));
    });
  }, [run]);
  useEffect(load, [load]);
  if (!data) return <p className="adm__muted">Đang tải…</p>;
  const c = data.counts;
  const label: Record<string, string> = {
    users: "Người dùng",
    users_7d: "Người dùng mới 7 ngày",
    runs: "Run",
    active_runs: "Run đang chạy / chờ",
    runs_24h: "Run 24 giờ qua",
    legacy_runs: "Run cũ chưa gắn tài khoản",
    pending_orders: "Đơn nạp đang chờ",
    topped_up: "Người dùng tự nạp (chuyển khoản)",
    admin_granted: "Admin đã cấp tay",
    admin_revoked: "Admin đã thu hồi",
    spent: "Tổng đã tiêu (run + dung lượng)",
    paid_balances: "Credit đã nạp còn lại trong ví",
    paid_left_user: "↳ do người dùng tự nạp",
    paid_left_bonus: "↳ thưởng khi nạp",
    paid_left_admin: "↳ do admin cấp",
    unmatched_payments: "Chuyển khoản không khớp đơn",
    feedback_new: "Phản hồi chưa xem",
    open_incidents: "Sự cố tự phát hiện chưa xử lý",
  };
  const isMoney = (k: string) => ["topped_up", "admin_granted", "admin_revoked", "spent", "paid_balances", "paid_left_user", "paid_left_bonus", "paid_left_admin"].includes(k);
  // theo thứ tự nhãn (phần tách số dư nằm ngay dưới tổng), khoá lạ ở cuối
  const rows = [...Object.keys(label).filter((k) => k in c), ...Object.keys(c).filter((k) => !(k in label))];
  return (
    <div className="adm__grid">
      <section className="adm__card adm__wide adm__card--accent">
        <div className="adm__row">
          <h3 style={{ margin: 0, marginRight: "auto" }}>Chăm sóc khách hàng</h3>
          <button type="button" className="btn btn--sm btn--primary" onClick={() => openTab("feedback")}>
            Mở hộp thư Phản hồi
          </button>
          <button type="button" className="btn btn--sm" onClick={() => openTab("ux")}>
            📘 Trải nghiệm người dùng: app xử lý từng kịch bản run thế nào
          </button>
        </div>
        {fb ? <StatsStrip stats={fb} /> : <p className="adm__muted">Đang tải…</p>}
      </section>
      <section className="adm__card">
        <h3>Số liệu</h3>
        <table className="adm__kv">
          <tbody>
            {rows.map((k) => (
              <tr key={k} className={k.startsWith("paid_left_") ? "adm__kv-sub" : undefined}>
                <td>{label[k] ?? k}</td>
                <td>{isMoney(k) ? money(c[k]!) : c[k]}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
      <section className="adm__card">
        <h3>Key của Acme</h3>
        <p>
          Chi phí AI tháng này: <b>{money(data.acme.costThisMonth.total)}</b> / trần {money(data.acme.acmeMonthlyCap)} ·{" "}
          {data.acme.busy ? <b className="adm__err">đang tạm dừng</b> : "đang chạy"}
        </p>
        <p className="adm__muted">
          Gemini đo thật {money(data.acme.costThisMonth.gemini)} · Apify ước tính {money(data.acme.costThisMonth.apify)}
          {data.acme.costThisMonth.legacy > 0 && <> · run trước khi đo (ước tính 1.100đ/video) {money(data.acme.costThisMonth.legacy)}</>} ·{" "}
          <a
            href="#ai"
            onClick={(e) => {
              e.preventDefault();
              openTab("ai");
            }}
          >
            xem chi tiết
          </a>
        </p>
        {data.acme.costThisMonth.unpriced.length > 0 && (
          <p className="adm__warn">Model chưa có giá, chưa tính vào trần: {data.acme.costThisMonth.unpriced.join(", ")}.</p>
        )}
        <div className="adm__row">
          <label>
            Trần mỗi tháng (đ) <input value={cap} onChange={(e) => setCap(e.target.value.replace(/\D/g, ""))} />
          </label>
          <button type="button" className="btn btn--sm" onClick={() => void run(() => adm("/settings", json("PUT", { acmeMonthlyCap: Number(cap) })), "Đã lưu trần").then(load)}>
            Lưu
          </button>
          <button
            type="button"
            className="btn btn--sm"
            onClick={() => void run(() => adm("/settings", json("PUT", { acmeKeysPaused: !data.acme.acmeKeysPaused })), "Đã đổi").then(load)}
          >
            {data.acme.acmeKeysPaused ? "Bật lại key của Acme" : "Tạm dừng key của Acme"}
          </button>
        </div>
      </section>
      <section className="adm__card">
        <h3>Dọn video hết hạn lưu</h3>
        <p className="adm__muted">Dọn file thành phần (trừ video final và log) của mọi thư mục job đã xong quá {KEEP_DAYS_PARTS} ngày; việc này tự chạy mỗi giờ. Xoá file của thư mục job quá hạn lưu video (7 / 30 ngày hoặc hạn đặt tay), giữ bản ghi run. Đóng đơn nạp quá hạn.</p>
        <div className="adm__row">
          <button type="button" className="btn btn--sm" onClick={() => void run(() => adm<NonNullable<typeof sweep>>("/retention/sweep", json("POST", { dryRun: true }))).then((r) => r && setSweep(r))}>
            Chạy thử (không xoá)
          </button>
          <button
            type="button"
            className="btn btn--sm btn--danger"
            onClick={() => {
              if (confirm("Xoá thật các file quá hạn? Không khôi phục được."))
                void run(() => adm<NonNullable<typeof sweep>>("/retention/sweep", json("POST", { dryRun: false })), "Đã dọn").then((r) => r && setSweep(r));
            }}
          >
            Dọn thật
          </button>
        </div>
        {sweep && (
          <p>
            {sweep.dryRun ? "Sẽ xoá" : "Đã xoá"} {sweep.jobs.length} thư mục ({fileSize(sweep.dryRun ? sweep.jobs.reduce((a, j) => a + j.bytes, 0) : sweep.freedBytes)})
            {sweep.jobs.length > 0 && `: ${sweep.jobs.map((j) => `${j.jobId} (user ${j.userId})`).join(", ")}`}
            {!sweep.dryRun && ` · ${sweep.expiredOrders} đơn nạp quá hạn`}
            <br />
            {sweep.dryRun ? "Sẽ dọn file thành phần của" : "Đã dọn file thành phần của"} {(sweep.parts ?? []).length} thư mục
            {!sweep.dryRun && ` (${fileSize(sweep.partsFreedBytes ?? 0)})`}
            {(sweep.parts ?? []).length > 0 && `: ${(sweep.parts ?? []).map((j) => `${j.jobId} (user ${j.userId})`).join(", ")}`}
          </p>
        )}
      </section>
    </div>
  );
}

// ---------------------------------------------------------------- Người dùng

function UsersTab({ run, userId, setUserId }: { run: Runner; userId: number | null; setUserId: (id: number | null) => void }) {
  const [q, setQ] = useState("");
  const [list, setList] = useState<{ items: AdminUserRow[]; total: number } | null>(null);
  const search = useCallback(
    (term: string) => void run(() => adm<{ items: AdminUserRow[]; total: number }>(`/users?limit=100&q=${encodeURIComponent(term)}`)).then((d) => d && setList(d)),
    [run],
  );
  useEffect(() => search(""), [search]);
  if (userId !== null) return <UserDetailView run={run} id={userId} onBack={() => setUserId(null)} />;
  return (
    <section className="adm__card">
      <form
        className="adm__row"
        onSubmit={(e) => {
          e.preventDefault();
          search(q);
        }}
      >
        <input placeholder="Tìm theo tên, email, số điện thoại, id" value={q} onChange={(e) => setQ(e.target.value)} style={{ flex: 1 }} />
        <button type="submit" className="btn btn--sm">
          Tìm
        </button>
      </form>
      <table className="adm__table">
        <thead>
          <tr>
            <th>#</th>
            <th>Tên</th>
            <th>Đăng nhập</th>
            <th>Trạng thái</th>
            <th>Đã nạp</th>
            <th>Miễn phí</th>
            <th>Run</th>
            <th>Dung lượng</th>
            <th>Tạo lúc</th>
            <th>Hoạt động</th>
          </tr>
        </thead>
        <tbody>
          {list?.items.map((u) => (
            <tr key={u.id} onClick={() => setUserId(u.id)} className="is-link">
              <td>{u.id}</td>
              <td>{u.name}</td>
              <td>{u.phone ?? u.email ?? "—"}</td>
              <td>{u.status}</td>
              <td>{money(u.paid)}</td>
              <td>{money(u.free)}</td>
              <td>{u.runs}</td>
              <td>{fileSize(u.storageUsedBytes)}</td>
              <td>{when(u.createdAt)}</td>
              <td>{when(u.lastSeenAt)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="adm__muted">{list ? `${list.total} người dùng` : "Đang tải…"}</p>
    </section>
  );
}

function UserDetailView({ run, id, onBack }: { run: Runner; id: number; onBack: () => void }) {
  const [d, setD] = useState<UserDetail | null>(null);
  const load = useCallback(() => void run(() => adm<UserDetail>(`/users/${id}`)).then((x) => x && setD(x)), [run, id]);
  useEffect(load, [load]);
  const [pool, setPool] = useState<"paid" | "free">("paid");
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [freeUsed, setFreeUsed] = useState("");
  const [packPlan, setPackPlan] = useState<StoragePlanId>("1gb");
  const [packDays, setPackDays] = useState("30");
  const [createdAt, setCreatedAt] = useState("");
  const [keyValues, setKeyValues] = useState<Record<string, string>>({});
  const [maxRuns, setMaxRuns] = useState<string | null>(null);

  if (!d) return <p className="adm__muted">Đang tải…</p>;
  const u = d.user;
  const w = d.wallet;
  const act = (path: string, init: RequestInit, ok: string) => void run(() => adm(path, init), ok).then(load);

  return (
    <div className="adm__grid">
      <section className="adm__card adm__wide">
        <div className="adm__row">
          <button type="button" className="btn btn--sm" onClick={onBack}>
            ← Danh sách
          </button>
          <h3 style={{ margin: 0 }}>
            #{u.id} {u.name}
          </h3>
          <span className="adm__muted">
            {u.authMethod} · {u.phone ?? u.email} · {u.status} · tạo {when(u.createdAt)} · điều khoản {u.termsAcceptedAt ? when(u.termsAcceptedAt) : "chưa"}
          </span>
          <span style={{ flex: 1 }} />
          <button
            type="button"
            className="btn btn--sm btn--primary"
            onClick={() =>
              void run(() => adm(`/users/${id}/impersonate`, json("POST")), "Đã vào tài khoản (phiên admin trên trình duyệt này đã thoát)").then(async (r) => {
                if (r === undefined) return;
                await refreshAccount();
                window.open("/", "_blank");
              })
            }
          >
            Vào tài khoản này
          </button>
          <button type="button" className="btn btn--sm" onClick={() => act(`/users/${id}`, json("PATCH", { status: u.status === "active" ? "disabled" : "active" }), "Đã đổi trạng thái")}>
            {u.status === "active" ? "Khoá tài khoản" : "Mở khoá"}
          </button>
        </div>
        <p className="adm__muted">“Vào tài khoản này” mở phiên của người dùng trên trình duyệt này (thay phiên hiện tại), dùng để xem đúng như họ thấy.</p>
      </section>

      <section className="adm__card">
        <h3>Ví</h3>
        <table className="adm__kv">
          <tbody>
            <tr><td>Số dư ngăn đã nạp</td><td>{money(w.paid)}</td></tr>
            <tr className="adm__kv-sub"><td>↳ do người dùng tự nạp</td><td>{money(d.paidLeft.user)}</td></tr>
            {d.paidLeft.bonus > 0 && <tr className="adm__kv-sub"><td>↳ thưởng khi nạp</td><td>{money(d.paidLeft.bonus)}</td></tr>}
            <tr className="adm__kv-sub"><td>↳ do admin cấp</td><td>{money(d.paidLeft.admin)}</td></tr>
            <tr><td>Miễn phí (tuần này)</td><td>{money(w.free)}</td></tr>
            <tr><td>Đang giữ chỗ</td><td>{money(w.held)}</td></tr>
            <tr><td>Dùng được</td><td>{money(w.available)}</td></tr>
            <tr><td>Tự nạp (chuyển khoản)</td><td>{money(w.toppedUp)}</td></tr>
            <tr>
              <td>Admin đã cấp tay</td>
              <td>
                {money(d.adminCredits.granted)}
                {d.adminCredits.revoked > 0 && <span className="adm__muted"> · đã thu hồi {money(d.adminCredits.revoked)}</span>}
              </td>
            </tr>
            <tr><td>Tuần đầu</td><td>{w.inFirstWeek ? `còn ${w.freeVideosLeft}/${w.freeVideosTotal} video, hết ${when(w.firstWeekEndsAt)}` : "đã hết"}</td></tr>
            <tr><td>Dung lượng</td><td>{fileSize(w.storage.usedBytes)} / {fileSize(w.storage.quotaBytes)} · giữ {w.storage.keepDays} ngày</td></tr>
            <tr>
              <td>Gói dung lượng</td>
              <td>
                {w.storage.packs.length
                  ? w.storage.packs.map((p) => (
                      <div key={p.id}>
                        {p.plan} · {fileSize(p.bytes)} · tới {when(p.expiresAt)}
                        {p.granted ? " · admin cấp" : ""}
                      </div>
                    ))
                  : "không"}
              </td>
            </tr>
          </tbody>
        </table>
      </section>

      <section className="adm__card" data-testid="adm-internal">
        <h3>Chỉ số MVP</h3>
        <label className="adm__row">
          <input
            type="checkbox"
            checked={u.internal}
            onChange={(e) => act(`/users/${id}`, json("PATCH", { internal: e.target.checked }), e.target.checked ? "Đã đánh dấu tài khoản nội bộ" : "Đã bỏ đánh dấu")}
          />
          Tài khoản nội bộ / thử (không tính vào Chỉ số MVP)
        </label>
        <p className="adm__muted">Hết miễn phí lần đầu: {u.freeExhaustedAt ? when(u.freeExhaustedAt) : "chưa"}</p>
      </section>

      <section className="adm__card" data-testid="adm-role">
        <h3>Quyền Dev</h3>
        <label className="adm__row">
          <input
            type="checkbox"
            checked={u.role === "dev"}
            onChange={(e) =>
              act(`/users/${id}`, json("PATCH", { role: e.target.checked ? "dev" : "user" }), e.target.checked ? "Đã cấp quyền Dev" : "Đã bỏ quyền Dev")
            }
          />
          Tài khoản Dev
        </label>
        <p className="adm__muted">
          Dev tạo được run đo chi phí (dùng key Acme, không trừ tiền, số liệu riêng ở tab Chi phí AI) và xem được chi phí AI của từng run. Người
          dùng thường chỉ thấy số tiền bị trừ.
        </p>
      </section>

      <section className="adm__card" data-testid="adm-max-runs">
        <h3>Số lần chạy cùng lúc</h3>
        <p className="adm__muted">
          Số lần chạy chưa xong (đang chờ + đang chạy) tối đa của tài khoản này. Để trống = mặc định của server ({u.maxActiveRunsDefault}). Đặt số lớn hơn cho
          khách VIP / Enterprise (Enterprise: liên hệ riêng, cần nâng máy chủ cho đủ tải).
        </p>
        <div className="adm__row">
          <label>
            Tối đa{" "}
            <input
              aria-label="Số lần chạy cùng lúc tối đa"
              inputMode="numeric"
              placeholder={`${u.maxActiveRunsDefault} (mặc định)`}
              value={maxRuns ?? (u.maxActiveRuns === null ? "" : String(u.maxActiveRuns))}
              onChange={(e) => setMaxRuns(e.target.value.replace(/\D/g, ""))}
            />
          </label>
          <button
            type="button"
            className="btn btn--sm"
            onClick={() => {
              const value = maxRuns ?? (u.maxActiveRuns === null ? "" : String(u.maxActiveRuns));
              act(`/users/${id}`, json("PATCH", { maxActiveRuns: value === "" ? null : Number(value) }), "Đã lưu giới hạn");
              setMaxRuns(null);
            }}
          >
            Lưu
          </button>
        </div>
      </section>

      <section className="adm__card">
        <h3>Cấp / thu hồi credit</h3>
        <div className="adm__row">
          <select value={pool} onChange={(e) => setPool(e.target.value as "paid" | "free")}>
            <option value="paid">Ngăn đã nạp</option>
            <option value="free">Ngăn miễn phí</option>
          </select>
          <input placeholder="Số tiền (âm = thu hồi)" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^\d-]/g, ""))} />
        </div>
        <input placeholder="Lý do (bắt buộc)" value={note} onChange={(e) => setNote(e.target.value)} />
        <div className="adm__row">
          <button
            type="button"
            className="btn btn--sm btn--primary"
            disabled={!amount || !note.trim()}
            onClick={() => {
              act(`/users/${id}/credits`, json("POST", { pool, amount: Number(amount), note }), "Đã cập nhật credit");
              setAmount("");
              setNote("");
            }}
          >
            Áp dụng
          </button>
          <button type="button" className="btn btn--sm" onClick={() => act(`/users/${id}/weekly-reset`, json("POST"), "Đã cấp lại credit tuần")}>
            Cấp lại 50k tuần này
          </button>
        </div>
        <h3>Tuần đầu & dung lượng</h3>
        <div className="adm__row">
          <input placeholder={`Lượt miễn phí đã dùng (0–${w.freeVideosTotal})`} value={freeUsed} onChange={(e) => setFreeUsed(e.target.value.replace(/\D/g, ""))} />
          <button type="button" className="btn btn--sm" disabled={!freeUsed} onClick={() => act(`/users/${id}/free-videos`, json("POST", { used: Number(freeUsed) }), "Đã đặt")}>
            Đặt
          </button>
        </div>
        <div className="adm__row">
          <input placeholder="Ngày tạo tài khoản (ISO, để thử tuần đầu)" value={createdAt} onChange={(e) => setCreatedAt(e.target.value)} />
          <button type="button" className="btn btn--sm" disabled={!createdAt} onClick={() => act(`/users/${id}`, json("PATCH", { createdAt }), "Đã đổi ngày tạo")}>
            Đổi
          </button>
        </div>
        <div className="adm__row">
          <select
            value={packPlan}
            onChange={(e) => {
              const plan = STORAGE_PLANS.find((p) => p.id === e.target.value);
              if (!plan) return;
              setPackPlan(plan.id);
              setPackDays(String(plan.days));
            }}
          >
            {STORAGE_PLANS.map((p) => (
              <option key={p.id} value={p.id}>
                {fileSize(p.bytes)} / {p.days} ngày
              </option>
            ))}
          </select>
          <input placeholder="Số ngày" value={packDays} onChange={(e) => setPackDays(e.target.value.replace(/\D/g, ""))} />
          <button type="button" className="btn btn--sm" onClick={() => act(`/users/${id}/storage-pack`, json("POST", { plan: packPlan, days: Number(packDays) }), "Đã cấp thêm gói (không trừ credit)")}>
            Cấp gói
          </button>
          <button type="button" className="btn btn--sm" onClick={() => act(`/users/${id}/storage-pack`, json("POST", { expire: true }), "Đã cho mọi gói hết hạn")}>
            Cho hết hạn mọi gói
          </button>
        </div>
      </section>

      <section className="adm__card">
        <h3>Key của người dùng</h3>
        {PROFILE_SECRETS.map((def) => {
          const state = d.keys.secrets[def.key];
          return (
            <div key={def.key} className="adm__row">
              <span style={{ minWidth: 120 }}>{def.label}</span>
              <span className="adm__muted">{state.set ? state.hint : "chưa có"}</span>
              <input placeholder="Giá trị mới" value={keyValues[def.key] ?? ""} onChange={(e) => setKeyValues({ ...keyValues, [def.key]: e.target.value })} />
              <button type="button" className="btn btn--sm" disabled={!keyValues[def.key]} onClick={() => act(`/users/${id}/keys/${def.key}`, json("PUT", { value: keyValues[def.key] }), "Đã lưu key")}>
                Lưu
              </button>
              {state.set && (
                <button type="button" className="btn btn--sm" onClick={() => act(`/users/${id}/keys/${def.key}`, json("DELETE"), "Đã xoá key")}>
                  Xoá
                </button>
              )}
            </div>
          );
        })}
        <h3>Phiên đăng nhập (token)</h3>
        <button type="button" className="btn btn--sm" onClick={() => act(`/users/${id}/sessions/revoke`, json("POST"), "Đã thu hồi mọi phiên")}>
          Thu hồi mọi phiên
        </button>
        <table className="adm__table">
          <tbody>
            {d.sessions.map((s) => (
              <tr key={s.id}>
                <td>#{s.id}</td>
                <td>{s.active ? "còn hạn" : s.revokedAt ? "đã thu hồi" : "hết hạn"}{s.impersonatedBy ? " · admin" : ""}</td>
                <td>{when(s.lastSeenAt)}</td>
                <td className="adm__muted" title={s.userAgent ?? ""}>{s.ip}</td>
                <td>
                  {s.active && (
                    <button type="button" className="btn btn--sm" onClick={() => act(`/sessions/${s.id}`, json("DELETE"), "Đã thu hồi")}>
                      Thu hồi
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section className="adm__card adm__wide">
        <h3>Run gần đây</h3>
        <RunTable run={run} runs={d.runs} onChanged={load} />
      </section>

      <section className="adm__card adm__wide">
        <h3>Sổ giao dịch</h3>
        <LedgerTable items={d.ledger} />
      </section>

      <section className="adm__card adm__wide">
        <h3>Đơn nạp</h3>
        <OrderTable run={run} items={d.orders} onChanged={load} />
      </section>
    </div>
  );
}

function LedgerTable({ items }: { items: TxDto[] }) {
  return (
    <table className="adm__table">
      <thead>
        <tr>
          <th>Lúc</th>
          <th>Loại</th>
          <th>Đã nạp</th>
          <th>Miễn phí</th>
          <th>Run / đơn</th>
          <th>Bởi</th>
          <th>Ghi chú / chi tiết</th>
        </tr>
      </thead>
      <tbody>
        {items.map((x) => (
          <tr key={x.id}>
            <td>{when(x.at)}</td>
            <td>{x.kind}</td>
            <td>{x.paidDelta ? money(x.paidDelta) : ""}</td>
            <td>{x.freeDelta ? money(x.freeDelta) : ""}</td>
            <td>{x.runId ? `run #${x.runId}` : (x.orderCode ?? "")}</td>
            <td>{x.actor}</td>
            <td className="adm__muted">
              {x.note ?? ""} {Object.keys(x.meta).length ? JSON.stringify(x.meta) : ""}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

// ---------------------------------------------------------------- Run / video

function RunTable({ run, runs, onChanged, openUser }: { run: Runner; runs: RunSummaryDto[]; onChanged: () => void; openUser?: (id: number) => void }) {
  const act = (path: string, init: RequestInit, ok: string, confirmText?: string) => {
    if (confirmText && !confirm(confirmText)) return;
    void run(() => adm(path, init), ok).then(onChanged);
  };
  return (
    <table className="adm__table">
      <thead>
        <tr>
          <th>#</th>
          <th>Trạng thái</th>
          <th>Chủ</th>
          <th>Tiêu đề</th>
          <th>Video</th>
          <th>Key</th>
          <th>Giữ chỗ / đã tính</th>
          <th>Giữ tới</th>
          <th>Thao tác</th>
        </tr>
      </thead>
      <tbody>
        {runs.map((r) => {
          const b = r.billing;
          return (
            <tr key={r.id}>
              <td>{r.id}</td>
              <td>{r.status}{r.cleanedAt ? " · đã dọn" : ""}{b?.filesDeletedAt ? " · đã xoá file" : ""}</td>
              <td>{r.userId ? (openUser ? <button type="button" className="link" onClick={() => openUser(r.userId!)}>#{r.userId}</button> : `#${r.userId}`) : "cũ"}</td>
              <td title={r.sourceUrl}>{(r.title ?? r.sourceUrl).slice(0, 40)}</td>
              <td>{r.videoCount ?? "—"}</td>
              <td>{b?.keyMode ?? "—"}</td>
              <td>
                {b ? (b.charged === null ? `giữ ${money(b.held)}` : `${money(b.charged)}${b.freeVideos ? ` (+${b.freeVideos} miễn phí)` : ""}${b.refunded ? ` · hoàn ${money(b.refunded)}` : ""}`) : "—"}
              </td>
              <td>{b?.keptUntil ? when(b.keptUntil) : "—"}</td>
              <td className="adm__actions">
                <button
                  type="button"
                  className="btn btn--sm"
                  onClick={() => {
                    const v = prompt("Gán cho user id (để trống = bỏ gán):", r.userId ? String(r.userId) : "");
                    if (v === null) return;
                    act(`/runs/${r.id}/assign`, json("POST", { userId: v.trim() ? Number(v) : null }), "Đã gán");
                  }}
                >
                  Gán
                </button>
                {b && (
                  <button
                    type="button"
                    className="btn btn--sm"
                    onClick={() => {
                      const v = prompt("Giữ video tới (ISO, ví dụ 2027-01-31). Để trống = mặc định 7 / 30 ngày:", b.keptUntil?.slice(0, 10) ?? "");
                      if (v === null) return;
                      act(`/runs/${r.id}/keep-until`, json("POST", { until: v.trim() || null }), "Đã đặt hạn lưu");
                    }}
                  >
                    Hạn lưu
                  </button>
                )}
                {b && (b.charged ?? 0) > 0 && !b.refunded && (
                  <button type="button" className="btn btn--sm" onClick={() => act(`/runs/${r.id}/refund`, json("POST", { note: prompt("Lý do hoàn phí:") ?? "" }), "Đã hoàn phí")}>
                    Hoàn phí
                  </button>
                )}
                {(r.status === "running" || r.status === "queued") && (
                  <button type="button" className="btn btn--sm" onClick={() => act(`/runs/${r.id}/cancel`, json("POST"), "Đã huỷ")}>
                    Huỷ
                  </button>
                )}
                {!r.cleanedAt && r.status !== "running" && r.status !== "queued" && (
                  <button type="button" className="btn btn--sm" onClick={() => act(`/runs/${r.id}/clean`, json("POST"), "Đã dọn", "Dọn dữ liệu trung gian (giữ video final)?")}>
                    Dọn
                  </button>
                )}
                {!b?.filesDeletedAt && r.status !== "running" && r.status !== "queued" && (
                  <button type="button" className="btn btn--sm" onClick={() => act(`/runs/${r.id}/delete-files`, json("POST"), "Đã xoá file", "Xoá mọi file (cả video final), giữ bản ghi?")}>
                    Xoá file
                  </button>
                )}
                {r.status !== "running" && r.status !== "queued" && (
                  <button type="button" className="btn btn--sm btn--danger" onClick={() => act(`/runs/${r.id}`, json("DELETE"), "Đã xoá run", `Xoá hẳn run #${r.id} (bản ghi + file)? Không khôi phục được.`)}>
                    Xoá
                  </button>
                )}
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

function RunsTab({ run, openUser }: { run: Runner; openUser: (id: number) => void }) {
  const [filter, setFilter] = useState("");
  const [status, setStatus] = useState("");
  const [data, setData] = useState<RunListDto | null>(null);
  const load = useCallback(() => {
    const sp = new URLSearchParams({ limit: "100" });
    if (filter.trim()) sp.set("userId", filter.trim());
    if (status) sp.set("status", status);
    void run(() => adm<RunListDto>(`/runs?${sp}`)).then((d) => d && setData(d));
  }, [run, filter, status]);
  useEffect(load, [load]);
  return (
    <section className="adm__card">
      <div className="adm__row">
        <input placeholder='User id, hoặc "legacy" (run cũ chưa gắn tài khoản)' value={filter} onChange={(e) => setFilter(e.target.value)} style={{ flex: 1 }} />
        <select value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="">Mọi trạng thái</option>
          {["queued", "running", "success", "failed", "cancelled", "interrupted"].map((s) => (
            <option key={s}>{s}</option>
          ))}
        </select>
        <button type="button" className="btn btn--sm" onClick={load}>
          Tải lại
        </button>
      </div>
      {data ? <RunTable run={run} runs={data.items} onChanged={load} openUser={openUser} /> : <p className="adm__muted">Đang tải…</p>}
      {data && <p className="adm__muted">{data.total} run</p>}
    </section>
  );
}

// ---------------------------------------------------------------- Nạp tiền

function OrderTable({ run, items, onChanged, openUser }: { run: Runner; items: (TopupOrderDto & { userId: number })[]; onChanged: () => void; openUser?: (id: number) => void }) {
  return (
    <table className="adm__table">
      <thead>
        <tr>
          <th>Mã</th>
          <th>Chủ</th>
          <th>Số tiền</th>
          <th>Thưởng</th>
          <th>Cách</th>
          <th>Trạng thái</th>
          <th>Tạo</th>
          <th>Trả</th>
          <th />
        </tr>
      </thead>
      <tbody>
        {items.map((o) => (
          <tr key={o.code}>
            <td>{o.transferContent}</td>
            <td>{openUser ? <button type="button" className="link" onClick={() => openUser(o.userId)}>#{o.userId}</button> : `#${o.userId}`}</td>
            <td>{money(o.amount)}</td>
            <td>{o.bonus ? money(o.bonus) : ""}</td>
            <td>{o.method}</td>
            <td>{o.status}</td>
            <td>{when(o.createdAt)}</td>
            <td>{when(o.paidAt)}</td>
            <td className="adm__actions">
              {o.status !== "paid" && (
                <button
                  type="button"
                  className="btn btn--sm"
                  onClick={() => {
                    const v = prompt("Số tiền thực nhận (để trống = đúng số của đơn):", String(o.amount));
                    if (v === null) return;
                    void run(() => adm(`/orders/${o.code}/mark-paid`, json("POST", { amount: v.trim() ? Number(v) : undefined })), "Đã cộng credit").then(onChanged);
                  }}
                >
                  Xác nhận đã nhận tiền
                </button>
              )}
              {o.status === "pending" && (
                <button type="button" className="btn btn--sm" onClick={() => void run(() => adm(`/orders/${o.code}/expire`, json("POST")), "Đã đóng đơn").then(onChanged)}>
                  Đóng đơn
                </button>
              )}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

interface PaymentEvent {
  id: number;
  provider: string;
  externalId: string | null;
  orderCode: string | null;
  amount: number | null;
  status: string;
  payload: unknown;
  at: string;
}

function OrdersTab({ run, openUser }: { run: Runner; openUser: (id: number) => void }) {
  const [status, setStatus] = useState("");
  const [orders, setOrders] = useState<{ items: (TopupOrderDto & { userId: number })[]; total: number } | null>(null);
  const [events, setEvents] = useState<PaymentEvent[] | null>(null);
  const load = useCallback(() => {
    void run(() => adm<{ items: (TopupOrderDto & { userId: number })[]; total: number }>(`/orders?limit=100${status ? `&status=${status}` : ""}`)).then((d) => d && setOrders(d));
    void run(() => adm<PaymentEvent[]>("/payment-events?limit=50")).then((d) => d && setEvents(d));
  }, [run, status]);
  useEffect(load, [load]);
  return (
    <div className="adm__grid">
      <section className="adm__card adm__wide">
        <div className="adm__row">
          <h3 style={{ margin: 0 }}>Đơn nạp</h3>
          <select value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="">Mọi trạng thái</option>
            {["pending", "paid", "expired"].map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
        </div>
        {orders ? <OrderTable run={run} items={orders.items} onChanged={load} openUser={openUser} /> : <p className="adm__muted">Đang tải…</p>}
      </section>
      <section className="adm__card adm__wide">
        <h3>Webhook thanh toán nhận được</h3>
        <table className="adm__table">
          <thead>
            <tr>
              <th>Lúc</th>
              <th>Nguồn</th>
              <th>Mã GD</th>
              <th>Đơn</th>
              <th>Số tiền</th>
              <th>Kết quả</th>
              <th>Nội dung</th>
            </tr>
          </thead>
          <tbody>
            {events?.map((e) => (
              <tr key={e.id}>
                <td>{when(e.at)}</td>
                <td>{e.provider}</td>
                <td>{e.externalId}</td>
                <td>{e.orderCode ?? "—"}</td>
                <td>{e.amount === null ? "—" : money(e.amount)}</td>
                <td>{e.status}</td>
                <td className="adm__muted">{String((e.payload as { content?: string })?.content ?? "")}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </div>
  );
}

// ---------------------------------------------------------------- Key của Acme, nhật ký

const KEY_STATE: Record<AcmeKeyState, { label: string; cls: string }> = {
  active: { label: "Đang dùng được", cls: "adm__pill--ok" },
  cooldown: { label: "Hết hạn mức, đang nghỉ", cls: "adm__pill--warn" },
  invalid: { label: "Bị từ chối", cls: "adm__pill--bad" },
  disabled: { label: "Đã tắt", cls: "" },
};

/**
 * Kho key của Acme: mỗi loại key thêm được nhiều key; run dùng key của Acme mượn key xoay vòng,
 * key hỏng / hết hạn mức thì tự đổi sang key khác.
 */
function AcmeKeysTab({ run }: { run: Runner }) {
  const [data, setData] = useState<{ items: AcmeKeyDto[]; ready: { ok: boolean; missing: ProfileSecretKey[] } } | null>(null);
  const [draft, setDraft] = useState<Record<string, { value: string; label: string }>>({});
  const load = useCallback(() => void run(() => adm<NonNullable<typeof data>>("/acme-keys")).then((d) => d && setData(d)), [run]);
  useEffect(load, [load]);
  if (!data) return <p className="adm__muted">Đang tải…</p>;
  const patch = (id: number, body: object, done: string) => void run(() => adm(`/acme-keys/${id}`, json("PATCH", body)), done).then(load);
  return (
    <>
      <section className="adm__card">
        <h3>Kho key của Acme</h3>
        <p className="adm__muted">
          Dùng chung cho mọi run chọn “key của Acme”. Mỗi run mượn key dùng lâu nhất (xoay vòng). Key bị từ chối (hết hạn, thu hồi)
          thì ngừng dùng tới khi bấm “Dùng lại”; key hết hạn mức thì nghỉ tới lúc làm mới rồi tự dùng lại. Run đang chạy gặp lỗi do key
          sẽ tự đổi sang key khác và chạy lại bước đó. Chỉ hiện 4 ký tự cuối.
        </p>
        {!data.ready.ok && (
          <p className="adm__warn">
            Thiếu key dùng được: {data.ready.missing.map((k) => PROFILE_SECRETS.find((d) => d.key === k)?.label ?? k).join(", ")} — người dùng
            đang không chọn được “key của Acme”.
          </p>
        )}
      </section>
      {PROFILE_SECRETS.map((def) => {
        const items = data.items.filter((k) => k.kind === def.key);
        const d = draft[def.key] ?? { value: "", label: "" };
        const setD = (next: Partial<typeof d>) => setDraft({ ...draft, [def.key]: { ...d, ...next } });
        return (
          <section key={def.key} className="adm__card">
            <h3>
              {def.label} <span className="adm__muted">· {items.filter((k) => k.state === "active").length}/{items.length} đang dùng được</span>
            </h3>
            {items.length > 0 && (
              <table className="adm__table">
                <thead>
                  <tr>
                    <th>#</th>
                    <th>Key</th>
                    <th>Tên</th>
                    <th>Trạng thái</th>
                    <th>Lỗi gần nhất</th>
                    <th>Lượt dùng</th>
                    <th>Dùng lần cuối</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {items.map((k) => (
                    <tr key={k.id}>
                      <td>{k.id}</td>
                      <td className="adm__mono">{k.hint}</td>
                      <td>{k.label ?? <span className="adm__muted">—</span>}</td>
                      <td>
                        <span className={`adm__pill ${KEY_STATE[k.state].cls}`}>{KEY_STATE[k.state].label}</span>
                        {k.state === "cooldown" && <div className="adm__muted">tới {when(k.cooldownUntil)}</div>}
                      </td>
                      <td title={k.lastError?.message ?? ""}>
                        {k.lastError ? (
                          <>
                            {k.lastError.code} <span className="adm__muted">· {when(k.lastError.at)}</span>
                          </>
                        ) : (
                          <span className="adm__muted">—</span>
                        )}
                      </td>
                      <td>
                        {k.uses}
                        {k.failures > 0 && <span className="adm__muted"> · {k.failures} lỗi</span>}
                      </td>
                      <td>{when(k.lastUsedAt)}</td>
                      <td className="adm__actions">
                        {(k.state === "invalid" || k.state === "cooldown") && (
                          <button type="button" className="btn btn--sm" onClick={() => patch(k.id, { reset: true }, "Đã cho dùng lại")}>
                            Dùng lại
                          </button>
                        )}
                        <button type="button" className="btn btn--sm" onClick={() => patch(k.id, { enabled: !k.enabled }, k.enabled ? "Đã tắt" : "Đã bật")}>
                          {k.enabled ? "Tắt" : "Bật"}
                        </button>
                        <button
                          type="button"
                          className="btn btn--sm"
                          onClick={() => {
                            const label = prompt("Tên key", k.label ?? "");
                            if (label !== null) patch(k.id, { label }, "Đã đổi tên");
                          }}
                        >
                          Đổi tên
                        </button>
                        <button
                          type="button"
                          className="btn btn--sm btn--danger"
                          onClick={() => confirm(`Xoá key #${k.id} ${k.hint}?`) && void run(() => adm(`/acme-keys/${k.id}`, json("DELETE")), "Đã xoá").then(load)}
                        >
                          Xoá
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            <form
              className="adm__row"
              onSubmit={(e) => {
                e.preventDefault();
                void run(() => adm("/acme-keys", json("POST", { kind: def.key, value: d.value, label: d.label })), "Đã thêm key").then((ok) => {
                  if (ok) setD({ value: "", label: "" });
                  load();
                });
              }}
            >
              <input type="password" autoComplete="off" placeholder={`${def.label} mới`} value={d.value} onChange={(e) => setD({ value: e.target.value })} />
              <input placeholder="Tên (tuỳ chọn, vd. tài khoản 2)" value={d.label} onChange={(e) => setD({ label: e.target.value })} />
              <button type="submit" className="btn btn--sm btn--primary" disabled={!d.value.trim()}>
                Thêm key
              </button>
            </form>
          </section>
        );
      })}
    </>
  );
}

function AuditTab() {
  const [items, setItems] = useState<{ id: number; action: string; target: string | null; detail: unknown; ip: string | null; at: string }[] | null>(null);
  useEffect(() => {
    adm<typeof items>("/audit?limit=200").then(setItems, () => setItems([]));
  }, []);
  return (
    <section className="adm__card">
      <h3>Nhật ký admin</h3>
      <table className="adm__table">
        <thead>
          <tr>
            <th>Lúc</th>
            <th>Thao tác</th>
            <th>Đối tượng</th>
            <th>Chi tiết</th>
            <th>IP</th>
          </tr>
        </thead>
        <tbody>
          {items?.map((a) => (
            <tr key={a.id}>
              <td>{when(a.at)}</td>
              <td>{a.action}</td>
              <td>{a.target}</td>
              <td className="adm__muted">{JSON.stringify(a.detail)}</td>
              <td>{a.ip}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
