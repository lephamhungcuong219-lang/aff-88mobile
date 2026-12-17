import { randomInt } from "node:crypto";
import {
  BadRequestException,
  ConflictException,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
} from "@nestjs/common";
import type { TransactionSql } from "postgres";
import {
  ACME_AI_COST_PER_VIDEO,
  BONUS_CAP_BASE,
  FREE_CANCELS_PER_WEEK,
  FIRST_WEEK_DAYS,
  FREE_VIDEOS_FIRST_WEEK,
  ORDER_TTL_MIN,
  TOPUP_MAX,
  TOPUP_MIN,
  WEEKLY_FREE_CREDIT,
  cancelFee,
  priceFor,
  storagePlan,
  topupBonus,
  transferContent,
  type BonusDto,
  type BonusSource,
  type KeyMode,
  type OrderStatus,
  type PayMethod,
  type StoragePlanId,
  type TopupOrderDto,
  type TxDto,
  type TxGroup,
  type TxKind,
  type TxListDto,
  type WalletDto,
} from "@media/shared";
import { APP_CONFIG, type AppConfig } from "../config/config.js";
import { addDays, vnNextWeekStart, vnWeekStart } from "../common/time.js";
import { DbService } from "../db/db.service.js";
import { SettingsService } from "./settings.service.js";
import { StorageService } from "./storage.service.js";
import { paidSources, type PaidLedgerRow, type PaidSources } from "./paid-sources.js";

type Tx = TransactionSql<Record<string, never>>;
export type Actor = "system" | "user" | "admin";

interface WalletRow {
  user_id: string;
  paid_balance: string;
  free_balance: string;
  free_week_start: Date | string | null;
  free_videos_used: number;
  topped_up_total: string;
}

interface LedgerRow {
  id: string;
  user_id: string;
  kind: TxKind;
  paid_delta: string;
  free_delta: string;
  run_id: string | null;
  order_code: string | null;
  actor: Actor;
  note: string | null;
  meta: TxDto["meta"];
  created_at: Date;
}

interface OrderRow {
  code: string;
  user_id: string;
  amount: string;
  bonus: string;
  method: PayMethod;
  status: OrderStatus;
  provider_ref: string | null;
  created_at: Date;
  expires_at: Date;
  paid_at: Date | null;
  balance_after: string | null;
}

/** Lỗi 402 kèm mã để giao diện hiện đúng thông báo. */
export class PaymentRequired extends HttpException {
  constructor(message: string, extra: Record<string, unknown> = {}) {
    super({ statusCode: 402, code: "E_INSUFFICIENT_CREDIT", message, ...extra }, HttpStatus.PAYMENT_REQUIRED);
  }
}

const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

/**
 * Ví credit: hai ngăn "đã nạp" (không hết hạn) và "miễn phí" (50.000đ mỗi tuần, reset thứ Hai, không cộng dồn).
 * Mọi thay đổi số dư đi qua `apply()` trong một transaction có khoá dòng ví và ghi một dòng sổ (ledger).
 * Run giữ chỗ credit khi tạo (đủ cho số video tối đa), trừ đúng số video thật khi thành công, nhả khi lỗi.
 */
@Injectable()
export class BillingService {
  private readonly logger = new Logger(BillingService.name);

  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly db: DbService,
    private readonly storage: StorageService,
    private readonly settings: SettingsService,
  ) {}

  private get sql() {
    return this.db.sql;
  }

  // ----- Ví -----

  /** Tạo ví cho tài khoản mới (credit miễn phí tuần này được cấp ngay). */
  async createWallet(tx: Tx, userId: number): Promise<void> {
    await tx`insert into wallets (user_id) values (${userId}) on conflict do nothing`;
    await this.lockWallet(tx, userId);
  }

  /** Khoá dòng ví trong transaction và cấp lại credit miễn phí nếu đã sang tuần mới. */
  private async lockWallet(tx: Tx, userId: number): Promise<WalletRow> {
    let [w] = await tx<WalletRow[]>`select * from wallets where user_id = ${userId} for update`;
    if (!w) {
      await tx`insert into wallets (user_id) values (${userId}) on conflict do nothing`;
      [w] = await tx<WalletRow[]>`select * from wallets where user_id = ${userId} for update`;
    }
    const week = vnWeekStart().date;
    const current = w!.free_week_start instanceof Date ? w!.free_week_start.toISOString().slice(0, 10) : w!.free_week_start;
    if (current !== week) {
      const delta = WEEKLY_FREE_CREDIT - Number(w!.free_balance);
      await tx`update wallets set free_week_start = ${week} where user_id = ${userId}`;
      w = await this.apply(tx, w!, { free: delta }, "weekly", { meta: { week } });
    }
    return w!;
  }

  /** Cộng / trừ số dư (đã khoá ví) và ghi sổ. */
  private async apply(
    tx: Tx,
    w: WalletRow,
    delta: { paid?: number; free?: number },
    kind: TxKind,
    extra: { runId?: number | null; orderCode?: string | null; actor?: Actor; note?: string | null; meta?: Record<string, unknown> } = {},
  ): Promise<WalletRow> {
    const paid = Number(w.paid_balance) + (delta.paid ?? 0);
    const free = Number(w.free_balance) + (delta.free ?? 0);
    if (paid < 0 || free < 0) throw new ConflictException("Số dư không đủ");
    const [next] = await tx<WalletRow[]>`
      update wallets set paid_balance = ${paid}, free_balance = ${free}, updated_at = now()
      where user_id = ${w.user_id} returning *`;
    await tx`
      insert into ledger (user_id, kind, paid_delta, free_delta, paid_after, free_after, run_id, order_code, actor, note, meta)
      values (${w.user_id}, ${kind}, ${delta.paid ?? 0}, ${delta.free ?? 0}, ${paid}, ${free}, ${extra.runId ?? null},
              ${extra.orderCode ?? null}, ${extra.actor ?? "system"}, ${extra.note ?? null}, ${tx.json((extra.meta ?? {}) as never)})`;
    return next!;
  }

  private async holds(tx: Tx | DbService["sql"], userId: number): Promise<{ amount: number; freeVideos: number }> {
    const [row] = await tx<{ amount: string | null; videos: string | null }[]>`
      select sum(hold_amount) as amount, sum(free_videos_hold) as videos from runs
      where user_id = ${userId} and status in ('queued', 'running')`;
    return { amount: Number(row?.amount ?? 0), freeVideos: Number(row?.videos ?? 0) };
  }

  private async userCreatedAt(tx: Tx | DbService["sql"], userId: number): Promise<Date> {
    const [row] = await tx<{ created_at: Date }[]>`select created_at from users where id = ${userId}`;
    if (!row) throw new NotFoundException(`Không có người dùng ${userId}`);
    return row.created_at;
  }

  static firstWeekEnds(createdAt: Date): Date {
    return addDays(createdAt, FIRST_WEEK_DAYS);
  }

  private static freeVideosLeft(createdAt: Date, used: number): number {
    return Date.now() < BillingService.firstWeekEnds(createdAt).getTime() ? Math.max(0, FREE_VIDEOS_FIRST_WEEK - used) : 0;
  }

  async wallet(userId: number): Promise<WalletDto> {
    // khoá ví (có thể reset tuần) trong lúc đọc các phần độc lập song song: /api/me hiện trên mọi trang
    const [w, createdAt, holds, bonuses, acmeKeysBusy, freeCancelsUsed] = await Promise.all([
      this.sql.begin((tx) => this.lockWallet(tx as unknown as Tx, userId)),
      this.userCreatedAt(this.sql, userId),
      this.holds(this.sql, userId),
      this.bonuses(userId),
      this.settings.acmeKeysBusy(),
      this.freeCancelsUsed(this.sql, userId),
    ]);
    const paid = Number(w.paid_balance);
    const free = Number(w.free_balance);
    const toppedUp = Number(w.topped_up_total);
    const firstWeekEnds = BillingService.firstWeekEnds(createdAt);
    return {
      paid,
      free,
      balance: paid + free,
      held: holds.amount,
      available: Math.max(0, paid + free - holds.amount),
      inFirstWeek: Date.now() < firstWeekEnds.getTime(),
      firstWeekEndsAt: firstWeekEnds.toISOString(),
      freeVideosLeft: Math.max(0, BillingService.freeVideosLeft(createdAt, w.free_videos_used) - holds.freeVideos),
      freeVideosTotal: FREE_VIDEOS_FIRST_WEEK,
      nextWeeklyResetAt: vnNextWeekStart().toISOString(),
      toppedUp,
      bonusLeft: Math.max(0, BONUS_CAP_BASE - toppedUp),
      ...bonuses,
      storage: await this.storage.summary(userId),
      acmeKeysBusy,
      freeCancelsLeft: Math.max(0, FREE_CANCELS_PER_WEEK - freeCancelsUsed),
      freeCancelsTotal: FREE_CANCELS_PER_WEEK,
    };
  }

  /** Số lượt huỷ miễn phí đã dùng tuần này (giờ VN, từ thứ Hai). */
  private async freeCancelsUsed(tx: Tx | DbService["sql"], userId: number, exceptRunId?: number): Promise<number> {
    const [row] = await tx<{ n: number }[]>`
      select count(*)::int as n from runs
      where user_id = ${userId} and cancel_free and finished_at >= ${vnWeekStart().at} and id <> ${exceptRunId ?? 0}`;
    return row?.n ?? 0;
  }

  /** Bonus credit đã nhận, cộng theo nguồn (`meta.bonusSource`; dòng nạp tiền không ghi nguồn = "topup"). */
  private async bonuses(userId: number): Promise<{ bonusTotal: number; bonuses: BonusDto[] }> {
    const rows = await this.sql<{ source: string; amount: string }[]>`
      select coalesce(meta->>'bonusSource', 'topup') as source, sum((meta->>'bonus')::bigint) as amount
      from ledger
      where user_id = ${userId} and (meta->>'bonus') ~ '^[0-9]+$' and (meta->>'bonus')::bigint > 0
      group by 1 order by 2 desc`;
    const bonuses = rows.map((r) => ({ source: r.source as BonusSource, amount: Number(r.amount) }));
    return { bonusTotal: bonuses.reduce((n, b) => n + b.amount, 0), bonuses };
  }

  // ----- Run: giữ chỗ khi tạo, tính phí khi xong -----

  /**
   * Giữ chỗ credit cho run mới rồi tạo run (trong cùng transaction, để hai run tạo cùng lúc không cùng
   * dùng một khoản credit). Lượt miễn phí tuần đầu (chỉ với key của Acme) được dùng trước.
   */
  async reserveAndCreate<T>(
    userId: number,
    keyMode: KeyMode,
    maxVideos: number,
    create: (tx: Tx, hold: { amount: number; freeVideos: number }) => Promise<T>,
  ): Promise<T> {
    try {
      return await this.reserve(userId, keyMode, maxVideos, create);
    } catch (err) {
      // chạm trần miễn phí: mốc cho chỉ số "trả tiền" (admin → Chỉ số MVP)
      if (err instanceof PaymentRequired) await this.markFreeExhausted(this.sql as unknown as Tx, userId);
      throw err;
    }
  }

  /** Lần đầu người dùng không đủ credit miễn phí cho thêm một video (giữ mốc đầu tiên). */
  private async markFreeExhausted(tx: Tx, userId: number): Promise<void> {
    await tx`update users set free_exhausted_at = now() where id = ${userId} and free_exhausted_at is null`;
  }

  private async reserve<T>(
    userId: number,
    keyMode: KeyMode,
    maxVideos: number,
    create: (tx: Tx, hold: { amount: number; freeVideos: number }) => Promise<T>,
  ): Promise<T> {
    return this.sql.begin(async (raw) => {
      const tx = raw as unknown as Tx;
      const w = await this.lockWallet(tx, userId);
      const createdAt = await this.userCreatedAt(tx, userId);
      const holds = await this.holds(tx, userId);
      const freeLeft = keyMode === "acme" ? Math.max(0, BillingService.freeVideosLeft(createdAt, w.free_videos_used) - holds.freeVideos) : 0;
      const freeVideos = Math.min(maxVideos, freeLeft);
      const amount = (maxVideos - freeVideos) * priceFor(keyMode);
      const available = Number(w.paid_balance) + Number(w.free_balance) - holds.amount;
      if (amount > available) {
        throw new PaymentRequired(
          `Không đủ credit: cần giữ ${amount.toLocaleString("vi-VN")}đ cho tối đa ${maxVideos} video, còn dùng được ${Math.max(0, available).toLocaleString("vi-VN")}đ`,
          { need: amount, available: Math.max(0, available) },
        );
      }
      return create(tx, { amount, freeVideos });
    }) as Promise<T>;
  }

  /**
   * Gemini đã chốt số video (bước lên kế hoạch xong, hoặc bước lời thoại / đọc thoại bỏ bớt video): ghi lại và hạ khoản
   * giữ chỗ theo số đó, để phần credit (và lượt miễn phí) giữ thừa dùng được ngay cho run khác. Chỉ hạ, không bao giờ
   * tăng: kế hoạch nhiều video hơn lúc giữ chỗ (không xảy ra nếu Gemini theo đúng giới hạn) thì giữ nguyên.
   * Run đã tính phí hoặc đã kết thúc: không làm gì. Trả về true khi có thay đổi.
   */
  async applyPlan(runId: number, planned: number): Promise<boolean> {
    if (!Number.isInteger(planned) || planned < 0) return false;
    return this.sql.begin(async (raw) => {
      const tx = raw as unknown as Tx;
      const [run] = await tx<
        { status: string; key_mode: KeyMode | null; hold_amount: string; free_videos_hold: number; charged_amount: string | null; planned_videos: number | null }[]
      >`select status, key_mode, hold_amount, free_videos_hold, charged_amount, planned_videos from runs where id = ${runId} for update`;
      if (!run || run.charged_amount !== null || (run.status !== "running" && run.status !== "queued")) return false;
      const videos = Math.min(planned, run.planned_videos ?? planned);
      const freeVideos = Math.min(run.free_videos_hold, videos);
      const amount = Math.min(Number(run.hold_amount), (videos - freeVideos) * priceFor(run.key_mode ?? "own"));
      if (videos === run.planned_videos && amount === Number(run.hold_amount) && freeVideos === run.free_videos_hold) return false;
      await tx`update runs set planned_videos = ${videos}, hold_amount = ${amount}, free_videos_hold = ${freeVideos} where id = ${runId}`;
      return true;
    }) as Promise<boolean>;
  }

  /**
   * Tính phí khi run kết thúc (gọi một lần; gọi lại không làm gì).
   * Thành công: số video thật × giá, trừ lượt miễn phí tuần đầu trước, rồi credit miễn phí, rồi credit đã nạp.
   * Lỗi / huỷ / gián đoạn: không tính phí, chỉ ghi một dòng "không tính phí" vào sổ.
   */
  async settleRun(runId: number): Promise<void> {
    await this.sql.begin(async (raw) => {
      const tx = raw as unknown as Tx;
      const [run] = await tx<
        {
          user_id: string | null;
          status: string;
          key_mode: KeyMode | null;
          charged_amount: string | null;
          result: { videos?: string[] } | null;
          cancel_gemini_steps: number | null;
          probe: boolean;
        }[]
      >`select user_id, status, key_mode, charged_amount, result, cancel_gemini_steps, probe from runs where id = ${runId} for update`;
      if (!run?.user_id || run.charged_amount !== null) return;
      if (run.status === "queued" || run.status === "running") return;
      // run đo chi phí (tài khoản Dev): không thu tiền, không ghi sổ ví
      if (run.probe) {
        await tx`update runs set charged_amount = 0, charged_videos = 0, hold_amount = 0, free_videos_hold = 0 where id = ${runId}`;
        return;
      }
      const userId = Number(run.user_id);
      const keyMode = run.key_mode ?? "own";
      let w = await this.lockWallet(tx, userId);

      if (run.status === "cancelled" && keyMode === "acme" && (run.cancel_gemini_steps ?? 0) > 0) {
        await this.settleCancel(tx, w, runId, keyMode, run.cancel_gemini_steps!);
        return;
      }
      if (run.status !== "success") {
        await this.apply(tx, w, {}, "run_failed", { runId, meta: { keys: keyMode, status: run.status } });
        await tx`update runs set charged_amount = 0, charged_videos = 0, hold_amount = 0, free_videos_hold = 0 where id = ${runId}`;
        return;
      }

      const videos = run.result?.videos?.length ?? 0;
      const createdAt = await this.userCreatedAt(tx, userId);
      const freeVideos = keyMode === "acme" ? Math.min(videos, BillingService.freeVideosLeft(createdAt, w.free_videos_used)) : 0;
      const amount = (videos - freeVideos) * priceFor(keyMode);
      const fromFree = Math.min(Number(w.free_balance), amount);
      const fromPaid = Math.min(Number(w.paid_balance), amount - fromFree);
      const shortfall = amount - fromFree - fromPaid;
      if (shortfall > 0) this.logger.warn(`Run ${runId}: thiếu ${shortfall}đ khi tính phí (số dư bị đổi giữa chừng?)`);
      if (freeVideos) {
        await tx`update wallets set free_videos_used = free_videos_used + ${freeVideos} where user_id = ${userId}`;
        w = { ...w, free_videos_used: w.free_videos_used + freeVideos };
      }
      await this.apply(tx, w, { paid: -fromPaid, free: -fromFree }, "run", {
        runId,
        meta: { videos, freeVideos, keys: keyMode, ...(shortfall > 0 ? { shortfall } : {}) },
      });
      await tx`
        update runs set charged_amount = ${fromFree + fromPaid}, charged_videos = ${videos}, charged_free_videos = ${freeVideos},
          charged_from_free = ${fromFree}, charged_from_paid = ${fromPaid},
          acme_cost = ${keyMode === "acme" ? videos * ACME_AI_COST_PER_VIDEO : 0},
          hold_amount = 0, free_videos_hold = 0
        where id = ${runId}`;
      // hết lượt miễn phí tuần đầu và credit miễn phí còn lại không đủ cho một video nữa
      const freeLeftAfter = Number(w.free_balance) - fromFree;
      if (BillingService.freeVideosLeft(createdAt, w.free_videos_used) === 0 && freeLeftAfter < priceFor(keyMode)) await this.markFreeExhausted(tx, userId);
    });
  }

  /**
   * Người dùng huỷ run sau khi `geminiSteps` bước Gemini đã xong: dùng lượt huỷ miễn phí của tuần nếu còn (không trừ),
   * hết lượt thì trừ phí huỷ, credit miễn phí trước rồi credit đã nạp (không đủ thì trừ hết phần còn, ghi shortfall).
   * Gọi trong transaction đã khoá ví và dòng run.
   */
  private async settleCancel(tx: Tx, w: WalletRow, runId: number, keyMode: KeyMode, geminiSteps: number): Promise<void> {
    const userId = Number(w.user_id);
    const fee = cancelFee(geminiSteps);
    const free = (await this.freeCancelsUsed(tx, userId, runId)) < FREE_CANCELS_PER_WEEK;
    const amount = free ? 0 : fee;
    const fromFree = Math.min(Number(w.free_balance), amount);
    const fromPaid = Math.min(Number(w.paid_balance), amount - fromFree);
    const shortfall = amount - fromFree - fromPaid;
    if (shortfall > 0) this.logger.warn(`Run ${runId}: thiếu ${shortfall}đ khi trừ phí huỷ`);
    await this.apply(tx, w, { paid: -fromPaid, free: -fromFree }, "run_cancel", {
      runId,
      meta: { keys: keyMode, geminiSteps, fee, freeCancel: free, ...(shortfall > 0 ? { shortfall } : {}) },
    });
    await tx`
      update runs set charged_amount = ${fromFree + fromPaid}, charged_videos = 0, charged_free_videos = 0,
        charged_from_free = ${fromFree}, charged_from_paid = ${fromPaid}, cancel_free = ${free},
        hold_amount = 0, free_videos_hold = 0
      where id = ${runId}`;
  }

  /** Admin: hoàn phí một run đã tính (trả lại đúng ngăn đã trừ). */
  async refundRun(runId: number, note: string | null): Promise<void> {
    await this.sql.begin(async (raw) => {
      const tx = raw as unknown as Tx;
      const [run] = await tx<
        { user_id: string | null; charged_from_free: string; charged_from_paid: string; refunded_amount: string; charged_free_videos: number }[]
      >`select user_id, charged_from_free, charged_from_paid, refunded_amount, charged_free_videos from runs where id = ${runId} for update`;
      if (!run?.user_id) throw new NotFoundException("Run không gắn tài khoản");
      if (Number(run.refunded_amount) > 0) throw new ConflictException("Run này đã được hoàn phí");
      const free = Number(run.charged_from_free);
      const paid = Number(run.charged_from_paid);
      if (!free && !paid && !run.charged_free_videos) throw new ConflictException("Run này không bị tính phí");
      const userId = Number(run.user_id);
      const w = await this.lockWallet(tx, userId);
      if (run.charged_free_videos) {
        await tx`update wallets set free_videos_used = greatest(0, free_videos_used - ${run.charged_free_videos}) where user_id = ${userId}`;
      }
      await this.apply(tx, w, { paid, free }, "refund", { runId, actor: "admin", note, meta: { freeVideos: run.charged_free_videos } });
      await tx`update runs set refunded_amount = ${paid + free} where id = ${runId}`;
    });
  }

  // ----- Sổ giao dịch -----

  /**
   * Giao dịch của người dùng, mới nhất trước, có lọc: nhóm, khoảng ngày (giờ VN, tính cả hai đầu: from = to là đúng
   * ngày đó) và tìm theo mã run, mã đơn nạp, số tiền hoặc ghi chú.
   */
  async transactions(
    userId: number,
    q: { limit: number; offset: number; group?: TxGroup; search?: string; from?: Date; to?: Date },
  ): Promise<TxListDto> {
    const conds = [this.sql`user_id = ${userId}`];
    if (q.group) {
      const kinds: TxKind[] = q.group === "run" ? ["run", "run_failed", "run_cancel"] : [q.group];
      conds.push(this.sql`kind in ${this.sql(kinds)}`);
    }
    if (q.from) conds.push(this.sql`created_at >= ${q.from}`);
    // `to` là ngày cuối (tính cả ngày): lấy tới trước 00:00 ngày hôm sau
    if (q.to) conds.push(this.sql`created_at < ${addDays(q.to, 1)}`);
    const term = q.search?.trim();
    if (term) {
      const like = `%${term.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
      const digits = term.replace(/^#/, "").replace(/[.,\s]/g, "").replace(/đ$/i, "");
      const ors = [this.sql`order_code ilike ${like}`, this.sql`note ilike ${like}`];
      if (/^\d{1,15}$/.test(digits)) {
        ors.push(this.sql`run_id = ${Number(digits)}`, this.sql`abs(paid_delta + free_delta) = ${Number(digits)}`);
      }
      conds.push(this.sql`(${ors.reduce((a, c) => this.sql`${a} or ${c}`)})`);
    }
    const where = conds.reduce((a, c) => this.sql`${a} and ${c}`);
    const [rows, [count]] = await Promise.all([
      this.sql<LedgerRow[]>`
        select * from ledger where ${where} order by created_at desc, id desc limit ${q.limit} offset ${q.offset}`,
      this.sql<{ n: string }[]>`select count(*) as n from ledger where ${where}`,
    ]);
    return { items: rows.map(txDto), total: Number(count?.n ?? 0) };
  }

  // ----- Nạp tiền -----

  async createOrder(userId: number, body: { amount?: unknown; method?: unknown }): Promise<TopupOrderDto> {
    const amount = Number(body.amount);
    if (!Number.isSafeInteger(amount) || amount < TOPUP_MIN || amount > TOPUP_MAX) {
      throw new BadRequestException(`Số tiền nạp từ ${TOPUP_MIN.toLocaleString("vi-VN")}đ đến ${TOPUP_MAX.toLocaleString("vi-VN")}đ`);
    }
    if (amount % 1000 !== 0) throw new BadRequestException("Số tiền nạp phải là bội của 1.000đ");
    const method = body.method === "momo" ? "momo" : body.method === "vietqr" ? "vietqr" : null;
    if (!method) throw new BadRequestException("Phương thức thanh toán không hợp lệ");
    const [w] = await this.sql<{ topped_up_total: string }[]>`select topped_up_total from wallets where user_id = ${userId}`;
    const bonus = topupBonus(amount, Number(w?.topped_up_total ?? 0));
    const expiresAt = new Date(Date.now() + ORDER_TTL_MIN[method] * 60_000);
    for (let attempt = 0; attempt < 5; attempt++) {
      const code = Array.from({ length: 6 }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join("");
      const [row] = await this.sql<OrderRow[]>`
        insert into topup_orders (code, user_id, amount, bonus, method, expires_at)
        values (${code}, ${userId}, ${amount}, ${bonus}, ${method}, ${expiresAt})
        on conflict (code) do nothing returning *`;
      if (row) return this.orderDto(row);
    }
    throw new ConflictException("Không tạo được mã đơn, thử lại");
  }

  /** Đơn của người dùng (owner = null: admin). Đơn chờ quá hạn được đóng khi đọc. */
  async order(code: string, owner: number | null): Promise<TopupOrderDto> {
    const row = await this.orderRow(code);
    if (!row || (owner !== null && Number(row.user_id) !== owner)) throw new NotFoundException("Không tìm thấy đơn nạp");
    if (row.status === "pending" && row.expires_at.getTime() <= Date.now()) {
      return this.orderDto(await this.expireOrder(row.code, "system"));
    }
    return this.orderDto(row);
  }

  async listOrders(q: { userId?: number; status?: string; limit: number; offset: number }): Promise<{ items: (TopupOrderDto & { userId: number })[]; total: number }> {
    const conds = [this.sql`true`];
    if (q.userId) conds.push(this.sql`user_id = ${q.userId}`);
    if (q.status) conds.push(this.sql`status = ${q.status}`);
    const where = conds.reduce((a, c) => this.sql`${a} and ${c}`);
    const rows = await this.sql<OrderRow[]>`
      select * from topup_orders where ${where} order by created_at desc limit ${q.limit} offset ${q.offset}`;
    const [count] = await this.sql<{ n: string }[]>`select count(*) as n from topup_orders where ${where}`;
    return { items: rows.map((r) => ({ ...this.orderDto(r), userId: Number(r.user_id) })), total: Number(count?.n ?? 0) };
  }

  private async orderRow(code: string): Promise<OrderRow | null> {
    const clean = code.replace(/^ACME\s*/i, "").trim().toUpperCase();
    if (!/^[A-Z0-9]{6}$/.test(clean)) return null;
    const [row] = await this.sql<OrderRow[]>`select * from topup_orders where code = ${clean}`;
    return row ?? null;
  }

  /**
   * Ghi nhận đã nhận tiền: cộng tiền + thưởng nạp lần đầu (tính theo tổng đã nạp lúc nhận tiền).
   * Đơn đã hết hạn vẫn được cộng (chuyển khoản đến muộn). `received`: số tiền thật nhận được (webhook).
   */
  async markOrderPaid(code: string, opts: { actor: Actor; providerRef?: string | null; received?: number | null; note?: string | null }): Promise<TopupOrderDto> {
    const row = await this.orderRow(code);
    if (!row) throw new NotFoundException("Không tìm thấy đơn nạp");
    const updated = await this.sql.begin(async (raw) => {
      const tx = raw as unknown as Tx;
      const [o] = await tx<OrderRow[]>`select * from topup_orders where code = ${row.code} for update`;
      if (o!.status === "paid") return o!;
      const userId = Number(o!.user_id);
      const amount = opts.received && opts.received > 0 ? opts.received : Number(o!.amount);
      let w = await this.lockWallet(tx, userId);
      const bonus = topupBonus(amount, Number(w.topped_up_total));
      w = await this.apply(tx, w, { paid: amount + bonus }, "topup", {
        orderCode: o!.code,
        actor: opts.actor,
        note: opts.note ?? null,
        meta: { method: o!.method, bonus, amount, ...(amount !== Number(o!.amount) ? { ordered: Number(o!.amount) } : {}) },
      });
      await tx`update wallets set topped_up_total = topped_up_total + ${amount} where user_id = ${userId}`;
      const [next] = await tx<OrderRow[]>`
        update topup_orders set status = 'paid', paid_at = now(), amount = ${amount}, bonus = ${bonus},
          provider_ref = ${opts.providerRef ?? o!.provider_ref}, balance_after = ${Number(w.paid_balance) + Number(w.free_balance)}
        where code = ${o!.code} returning *`;
      return next!;
    });
    return this.orderDto(updated as OrderRow);
  }

  async expireOrder(code: string, _actor: Actor): Promise<OrderRow> {
    const row = await this.orderRow(code);
    if (!row) throw new NotFoundException("Không tìm thấy đơn nạp");
    const [next] = await this.sql<OrderRow[]>`
      update topup_orders set status = 'expired' where code = ${row.code} and status = 'pending' returning *`;
    return next ?? row;
  }

  /** Đóng mọi đơn chờ đã quá hạn. */
  async expireStaleOrders(): Promise<number> {
    const rows = await this.sql`update topup_orders set status = 'expired' where status = 'pending' and expires_at < now() returning code`;
    return rows.length;
  }

  orderDto(row: OrderRow): TopupOrderDto {
    return {
      code: row.code,
      amount: Number(row.amount),
      bonus: Number(row.bonus),
      method: row.method,
      status: row.status,
      createdAt: row.created_at.toISOString(),
      expiresAt: row.expires_at.toISOString(),
      paidAt: row.paid_at?.toISOString() ?? null,
      transferContent: transferContent(row.code),
      bank: row.method === "vietqr" ? this.config.payments.bank : null,
      balanceAfter: row.balance_after === null ? null : Number(row.balance_after),
      simulate: this.config.stagingTools,
    };
  }

  // ----- Dung lượng -----

  /** Mua một gói dung lượng: thêm một gói mới (cộng dồn), không lùi hạn gói đang có. Trừ credit miễn phí trước. */
  async buyStoragePack(userId: number, planId: StoragePlanId): Promise<WalletDto> {
    const plan = storagePlan(planId);
    if (!plan) throw new BadRequestException("Gói dung lượng không hợp lệ");
    await this.sql.begin(async (raw) => {
      const tx = raw as unknown as Tx;
      const w = await this.lockWallet(tx, userId);
      const holds = await this.holds(tx, userId);
      const free = Number(w.free_balance);
      const paid = Number(w.paid_balance);
      if (free + paid - holds.amount < plan.price) {
        throw new PaymentRequired(`Không đủ credit để mua gói dung lượng (${plan.price.toLocaleString("vi-VN")}đ)`, {
          need: plan.price,
          available: Math.max(0, free + paid - holds.amount),
        });
      }
      const now = new Date();
      const until = addDays(now, plan.days);
      const fromFree = Math.min(free, plan.price);
      await this.apply(tx, w, { free: -fromFree, paid: -(plan.price - fromFree) }, "storage", {
        actor: "user",
        meta: { plan: plan.id, bytes: plan.bytes, days: plan.days, until: until.toISOString() },
      });
      await tx`
        insert into storage_packs (user_id, plan, bytes, starts_at, expires_at, ledger_id)
        values (${userId}, ${plan.id}, ${plan.bytes}, ${now}, ${until},
                (select max(id) from ledger where user_id = ${userId} and kind = 'storage'))`;
    });
    return this.wallet(userId);
  }

  // ----- Admin -----

  /** Số dư ngăn đã nạp còn lại tách theo nguồn (xem paid-sources.ts); không truyền userId = cộng mọi ví. */
  async paidSourcesLeft(userId?: number): Promise<PaidSources> {
    const where = userId === undefined ? this.sql`true` : this.sql`user_id = ${userId}`;
    const rows = await this.sql<(PaidLedgerRow & { user_id: string })[]>`
      select user_id, kind, paid_delta::float8 as paid_delta, actor, meta from ledger
      where paid_delta <> 0 and ${where} order by user_id, id`;
    const balances = await this.sql<{ user_id: string; paid_balance: string }[]>`
      select user_id, paid_balance from wallets where ${where}`;
    const byUser = new Map<string, PaidLedgerRow[]>();
    for (const r of rows) byUser.set(r.user_id, [...(byUser.get(r.user_id) ?? []), r]);
    const total: PaidSources = { user: 0, bonus: 0, admin: 0 };
    for (const b of balances) {
      const left = paidSources(byUser.get(b.user_id) ?? [], Number(b.paid_balance));
      total.user += left.user;
      total.bonus += left.bonus;
      total.admin += left.admin;
    }
    return total;
  }

  /** Cấp (+) hoặc thu hồi (−) credit ở một ngăn. Không cho âm. */
  async adjust(userId: number, pool: "paid" | "free", amount: number, note: string): Promise<WalletDto> {
    if (!Number.isSafeInteger(amount) || amount === 0) throw new BadRequestException("Số tiền phải là số nguyên khác 0");
    await this.sql.begin(async (raw) => {
      const tx = raw as unknown as Tx;
      const w = await this.lockWallet(tx, userId);
      const current = Number(pool === "paid" ? w.paid_balance : w.free_balance);
      if (current + amount < 0) throw new BadRequestException(`Ngăn ${pool} chỉ còn ${current.toLocaleString("vi-VN")}đ`);
      await this.apply(tx, w, pool === "paid" ? { paid: amount } : { free: amount }, "adjust", { actor: "admin", note, meta: { pool } });
    });
    return this.wallet(userId);
  }

  async setFreeVideosUsed(userId: number, used: number): Promise<WalletDto> {
    if (!Number.isSafeInteger(used) || used < 0 || used > FREE_VIDEOS_FIRST_WEEK) {
      throw new BadRequestException(`Số lượt đã dùng từ 0 đến ${FREE_VIDEOS_FIRST_WEEK}`);
    }
    await this.sql`update wallets set free_videos_used = ${used} where user_id = ${userId}`;
    return this.wallet(userId);
  }

  /** Admin cấp một gói (không trừ credit), hạn `days` ngày tính từ bây giờ. */
  async grantPack(userId: number, planId: StoragePlanId, days: number): Promise<WalletDto> {
    const plan = storagePlan(planId);
    if (!plan) throw new BadRequestException("Gói dung lượng không hợp lệ");
    if (!Number.isSafeInteger(days) || days < 1 || days > 3650) throw new BadRequestException("Số ngày từ 1 đến 3650");
    const now = new Date();
    await this.sql`
      insert into storage_packs (user_id, plan, bytes, starts_at, expires_at, granted)
      values (${userId}, ${plan.id}, ${plan.bytes}, ${now}, ${addDays(now, days)}, true)`;
    return this.wallet(userId);
  }

  /** Admin cho mọi gói còn hạn của người dùng hết hạn ngay (giữ lịch sử, không hoàn credit). */
  async expirePacks(userId: number): Promise<WalletDto> {
    await this.sql`update storage_packs set expires_at = now() where user_id = ${userId} and expires_at > now()`;
    return this.wallet(userId);
  }

  /** Cấp lại credit miễn phí tuần này ngay (đặt lại về 50.000đ). */
  async forceWeeklyReset(userId: number): Promise<WalletDto> {
    await this.sql`update wallets set free_week_start = null where user_id = ${userId}`;
    return this.wallet(userId);
  }

  async ledgerAll(q: { userId?: number; kind?: string; limit: number; offset: number }): Promise<{ items: (TxDto & { userId: number })[]; total: number }> {
    const conds = [this.sql`true`];
    if (q.userId) conds.push(this.sql`user_id = ${q.userId}`);
    if (q.kind) conds.push(this.sql`kind = ${q.kind}`);
    const where = conds.reduce((a, c) => this.sql`${a} and ${c}`);
    const rows = await this.sql<LedgerRow[]>`
      select * from ledger where ${where} order by created_at desc, id desc limit ${q.limit} offset ${q.offset}`;
    const [count] = await this.sql<{ n: string }[]>`select count(*) as n from ledger where ${where}`;
    return { items: rows.map((r) => ({ ...txDto(r), userId: Number(r.user_id) })), total: Number(count?.n ?? 0) };
  }
}

function txDto(r: LedgerRow): TxDto {
  const paidDelta = Number(r.paid_delta);
  const freeDelta = Number(r.free_delta);
  return {
    id: Number(r.id),
    kind: r.kind,
    at: r.created_at.toISOString(),
    paidDelta,
    freeDelta,
    amount: paidDelta + freeDelta,
    runId: r.run_id ? Number(r.run_id) : null,
    orderCode: r.order_code,
    actor: r.actor,
    note: r.note,
    meta: r.meta ?? {},
  };
}
