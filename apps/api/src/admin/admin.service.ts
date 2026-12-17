import { BadRequestException, Inject, Injectable, NotFoundException } from "@nestjs/common";
import { AuthService, type SessionRow, type UserRow } from "../auth/auth.service.js";
import { BillingService } from "../billing/billing.service.js";
import { SettingsService } from "../billing/settings.service.js";
import { StorageService, defaultKeepUntilSql } from "../billing/storage.service.js";
import { APP_CONFIG, type AppConfig } from "../config/config.js";
import { DbService } from "../db/db.service.js";
import { ProfilesService } from "../profiles/profiles.service.js";
import { RunsRepository } from "../runs/runs.repository.js";

const iso = (d: Date | null) => (d ? d.toISOString() : null);

/** Truy vấn và thao tác cho trang admin; mọi thao tác thay đổi dữ liệu được ghi vào admin_audit. */
@Injectable()
export class AdminService {
  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly db: DbService,
    private readonly billing: BillingService,
    private readonly settings: SettingsService,
    private readonly storage: StorageService,
    private readonly profiles: ProfilesService,
    private readonly runs: RunsRepository,
  ) {}

  private get sql() {
    return this.db.sql;
  }

  async audit(action: string, target: string | null, detail: Record<string, unknown>, ip: string | null): Promise<void> {
    await this.sql`
      insert into admin_audit (action, target, detail, ip) values (${action}, ${target}, ${this.sql.json(detail as never)}, ${ip})`;
  }

  async auditLog(limit: number, offset: number) {
    const rows = await this.sql<{ id: string; action: string; target: string | null; detail: unknown; ip: string | null; created_at: Date }[]>`
      select * from admin_audit order by created_at desc limit ${limit} offset ${offset}`;
    return rows.map((r) => ({ id: Number(r.id), action: r.action, target: r.target, detail: r.detail, ip: r.ip, at: r.created_at.toISOString() }));
  }

  async overview() {
    const [counts] = await this.sql<Record<string, string | null>[]>`
      select
        (select count(*) from users) as users,
        (select count(*) from users where created_at > now() - interval '7 days') as users_7d,
        (select count(*) from runs) as runs,
        (select count(*) from runs where status in ('queued', 'running')) as active_runs,
        (select count(*) from runs where created_at > now() - interval '1 day') as runs_24h,
        (select count(*) from runs where user_id is null) as legacy_runs,
        (select count(*) from topup_orders where status = 'pending') as pending_orders,
        (select coalesce(sum(amount), 0) from topup_orders where status = 'paid') as topped_up,
        (select coalesce(sum(paid_delta + free_delta), 0) from ledger
          where kind = 'adjust' and actor = 'admin' and paid_delta + free_delta > 0) as admin_granted,
        (select coalesce(sum(-(paid_delta + free_delta)), 0) from ledger
          where kind = 'adjust' and actor = 'admin' and paid_delta + free_delta < 0) as admin_revoked,
        (select coalesce(sum(-(paid_delta + free_delta)), 0) from ledger where kind in ('run', 'storage')) as spent,
        (select coalesce(sum(paid_balance), 0) from wallets) as paid_balances,
        (select count(*) from payment_events where status = 'unmatched') as unmatched_payments,
        (select count(*) from feedback where status = 'new') as feedback_new,
        (select count(*) from run_incidents where resolved_at is null) as open_incidents`;
    const settings = await this.settings.get();
    const left = await this.billing.paidSourcesLeft();
    return {
      counts: {
        ...Object.fromEntries(Object.entries(counts ?? {}).map(([k, v]) => [k, Number(v ?? 0)])),
        paid_left_user: left.user,
        paid_left_bonus: left.bonus,
        paid_left_admin: left.admin,
      },
      acme: { costThisMonth: await this.settings.acmeCostBreakdown(), busy: await this.settings.acmeKeysBusy(), ...settings },
    };
  }

  async users(q: { q?: string; limit: number; offset: number }) {
    const term = q.q?.trim();
    const where = term
      ? this.sql`(u.name ilike ${"%" + term + "%"} or u.email ilike ${"%" + term + "%"} or u.phone ilike ${"%" + term + "%"} or u.id::text = ${term})`
      : this.sql`true`;
    const rows = await this.sql<(UserRow & { paid_balance: string | null; free_balance: string | null; runs: string; pack_bytes: string | null; pack_until: Date | null })[]>`
      select u.*, w.paid_balance, w.free_balance, p.pack_bytes, p.pack_until,
        (select count(*) from runs r where r.user_id = u.id) as runs
      from users u left join wallets w on w.user_id = u.id
      left join lateral (
        select sum(bytes) as pack_bytes, max(expires_at) as pack_until from storage_packs
        where user_id = u.id and starts_at <= now() and expires_at > now()
      ) p on true
      where ${where} order by u.created_at desc limit ${q.limit} offset ${q.offset}`;
    const [count] = await this.sql<{ n: string }[]>`select count(*) as n from users u where ${where}`;
    const items = [];
    for (const r of rows) {
      items.push({
        ...AuthService.dto(r),
        status: r.status,
        lastSeenAt: iso(r.last_seen_at),
        paid: Number(r.paid_balance ?? 0),
        free: Number(r.free_balance ?? 0),
        runs: Number(r.runs),
        storageUsedBytes: await this.storage.usedBytes(Number(r.id)),
        packBytes: Number(r.pack_bytes ?? 0),
        packUntil: iso(r.pack_until),
      });
    }
    return { items, total: Number(count?.n ?? 0) };
  }

  async userRow(id: number): Promise<UserRow> {
    const [row] = await this.sql<UserRow[]>`select * from users where id = ${id}`;
    if (!row) throw new NotFoundException(`Không có người dùng ${id}`);
    return row;
  }

  async user(id: number) {
    const row = await this.userRow(id);
    const sessions = await this.sql<SessionRow[]>`
      select * from sessions where user_id = ${id} order by created_at desc limit 30`;
    // credit admin cấp / thu hồi tay (Cấp credit), tách khỏi tiền người dùng tự nạp (wallet.toppedUp)
    const [grants] = await this.sql<{ granted: string; revoked: string }[]>`
      select coalesce(sum(paid_delta + free_delta) filter (where paid_delta + free_delta > 0), 0) as granted,
             coalesce(sum(-(paid_delta + free_delta)) filter (where paid_delta + free_delta < 0), 0) as revoked
      from ledger where user_id = ${id} and kind = 'adjust' and actor = 'admin'`;
    return {
      adminCredits: { granted: Number(grants?.granted ?? 0), revoked: Number(grants?.revoked ?? 0) },
      paidLeft: await this.billing.paidSourcesLeft(id),
      user: {
        ...AuthService.dto(row),
        status: row.status,
        note: row.note,
        lastSeenAt: iso(row.last_seen_at),
        termsAcceptedAt: iso(row.terms_accepted_at),
        maxActiveRuns: row.max_active_runs ?? null,
        internal: row.internal,
        freeExhaustedAt: iso(row.free_exhausted_at),
        maxActiveRunsDefault: this.config.maxActiveRunsPerUser,
      },
      wallet: await this.billing.wallet(id),
      keys: await this.profiles.get(id),
      sessions: sessions.map((s) => ({
        id: Number(s.id),
        createdAt: s.created_at.toISOString(),
        expiresAt: s.expires_at.toISOString(),
        lastSeenAt: s.last_seen_at.toISOString(),
        userAgent: s.user_agent,
        ip: s.ip,
        impersonatedBy: s.impersonated_by,
        revokedAt: iso(s.revoked_at),
        active: !s.revoked_at && s.expires_at.getTime() > Date.now(),
      })),
      ledger: (await this.billing.ledgerAll({ userId: id, limit: 50, offset: 0 })).items,
      orders: (await this.billing.listOrders({ userId: id, limit: 20, offset: 0 })).items,
      runs: (await this.runs.list({ userId: id, limit: 20, offset: 0 })).items,
    };
  }

  /** Sửa thông tin người dùng. `createdAt` đổi được để thử tuần đầu / hết tuần đầu. */
  async updateUser(id: number, body: Record<string, unknown>): Promise<void> {
    await this.userRow(id);
    if (body.name !== undefined) {
      if (typeof body.name !== "string" || !body.name.trim()) throw new BadRequestException("Tên không hợp lệ");
      await this.sql`update users set name = ${body.name.trim().slice(0, 80)} where id = ${id}`;
    }
    if (body.status !== undefined) {
      if (body.status !== "active" && body.status !== "disabled") throw new BadRequestException("status: active | disabled");
      await this.sql`update users set status = ${body.status} where id = ${id}`;
      if (body.status === "disabled") await this.revokeSessions(id);
    }
    if (body.note !== undefined) {
      await this.sql`update users set note = ${typeof body.note === "string" && body.note.trim() ? body.note.trim() : null} where id = ${id}`;
    }
    if (body.maxActiveRuns !== undefined) {
      // mức riêng cho tài khoản VIP / Enterprise; null = về mặc định của server
      const n = body.maxActiveRuns === null || body.maxActiveRuns === "" ? null : Number(body.maxActiveRuns);
      if (n !== null && (!Number.isInteger(n) || n < 1 || n > 50)) throw new BadRequestException("maxActiveRuns: số nguyên 1–50, hoặc để trống");
      await this.sql`update users set max_active_runs = ${n} where id = ${id}`;
    }
    if (body.role !== undefined) {
      // dev: được tạo run đo chi phí (dùng key Acme, không thu tiền)
      if (body.role !== "user" && body.role !== "dev") throw new BadRequestException("role: user | dev");
      await this.sql`update users set role = ${body.role} where id = ${id}`;
    }
    if (body.internal !== undefined) {
      if (typeof body.internal !== "boolean") throw new BadRequestException("internal: true | false");
      await this.sql`update users set internal = ${body.internal} where id = ${id}`;
    }
    if (body.preferredKeys !== undefined) {
      if (body.preferredKeys !== "acme" && body.preferredKeys !== "own") throw new BadRequestException("preferredKeys: acme | own");
      await this.sql`update users set preferred_keys = ${body.preferredKeys} where id = ${id}`;
    }
    if (body.termsAccepted !== undefined) {
      await this.sql`update users set terms_accepted_at = ${body.termsAccepted ? new Date() : null} where id = ${id}`;
    }
    if (body.createdAt !== undefined) {
      const at = new Date(String(body.createdAt));
      if (Number.isNaN(at.getTime())) throw new BadRequestException("createdAt không hợp lệ");
      await this.sql`update users set created_at = ${at} where id = ${id}`;
    }
  }

  async revokeSessions(userId: number): Promise<number> {
    const rows = await this.sql`update sessions set revoked_at = now() where user_id = ${userId} and revoked_at is null returning id`;
    return rows.length;
  }

  async revokeSession(sessionId: number): Promise<void> {
    const rows = await this.sql`update sessions set revoked_at = now() where id = ${sessionId} and revoked_at is null returning id`;
    if (!rows.length) throw new NotFoundException("Phiên không tồn tại hoặc đã thu hồi");
  }

  async paymentEvents(limit: number, offset: number, status?: string) {
    const where = status ? this.sql`status = ${status}` : this.sql`true`;
    const rows = await this.sql<{ id: string; provider: string; external_id: string | null; order_code: string | null; amount: string | null; status: string; payload: unknown; created_at: Date }[]>`
      select * from payment_events where ${where} order by created_at desc limit ${limit} offset ${offset}`;
    return rows.map((r) => ({
      id: Number(r.id),
      provider: r.provider,
      externalId: r.external_id,
      orderCode: r.order_code,
      amount: r.amount === null ? null : Number(r.amount),
      status: r.status,
      payload: r.payload,
      at: r.created_at.toISOString(),
    }));
  }

  async assignRun(runId: number, userId: number | null): Promise<void> {
    if (userId !== null) await this.userRow(userId);
    const [row] = await this.sql<{ job_id: string | null }[]>`select job_id from runs where id = ${runId}`;
    if (!row) throw new NotFoundException(`Không tìm thấy run ${runId}`);
    // cả chuỗi chạy tiếp dùng chung thư mục job đổi chủ cùng nhau (dung lượng tính theo thư mục)
    // run cũ (trước khi có tài khoản) không tính phí: đánh dấu đã tính = 0 để không hiện "chưa tính"
    await this.sql`
      update runs set user_id = ${userId},
        charged_amount = case when status in ('queued', 'running') then charged_amount else coalesce(charged_amount, 0) end,
        key_mode = coalesce(key_mode, 'own')
      where job_id = ${row.job_id}`;
    if (row.job_id) await this.storage.refreshJob(row.job_id);
  }

  async setKeepUntil(runId: number, until: Date | null): Promise<void> {
    const [row] = await this.sql<{ job_id: string | null }[]>`select job_id from runs where id = ${runId}`;
    if (!row) throw new NotFoundException(`Không tìm thấy run ${runId}`);
    if (until) await this.sql`update runs set keep_until = ${until} where job_id = ${row.job_id}`;
    // bỏ hạn đặt tay: về hạn chốt lúc mỗi run xong (7 / 30 ngày theo gói dung lượng lúc đó)
    else await this.sql`update runs r set keep_until = case when r.finished_at is null then null else ${defaultKeepUntilSql(this.sql)} end where r.job_id = ${row.job_id}`;
  }
}
