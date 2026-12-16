import { BadRequestException, Injectable, NotFoundException } from "@nestjs/common";
import {
  ACTIVATION_DAYS,
  INTERVIEW_CHANNELS,
  METRIC_PERIODS,
  rateOf,
  type CohortDto,
  type InterviewCandidateDto,
  type InterviewChannel,
  type InterviewDto,
  type InterviewSummaryDto,
  type MetricPeriod,
  type MvpMetricsDto,
} from "@media/shared";
import { obj } from "../common/http.js";
import { DAY_MS, vnWeekStart } from "../common/time.js";
import { DbService } from "../db/db.service.js";

/** Một người dùng (không nội bộ) và các mốc cần cho chỉ số. */
interface UserFacts {
  created_at: Date;
  first_video_at: Date | null;
  ran_w1: boolean;
  ran_w2: boolean;
  free_exhausted_at: Date | null;
  first_paid_at: Date | null;
}

const WEEK = ACTIVATION_DAYS * DAY_MS;
const iso = (d: Date | null) => (d ? d.toISOString() : null);

export function median(values: number[]): number | null {
  if (!values.length) return null;
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2;
}

const round1 = (n: number | null) => (n === null ? null : Math.round(n * 10) / 10);

/** Gom chỉ số MVP từ danh sách người dùng (tách riêng để test không cần database). */
export function summarize(users: UserFacts[], now: number) {
  const age = (u: UserFacts) => now - u.created_at.getTime();
  const activatedInWeek1 = (u: UserFacts) => !!u.first_video_at && u.first_video_at.getTime() - u.created_at.getTime() < WEEK;

  const actEligible = users.filter((u) => age(u) >= WEEK);
  const actPending = users.filter((u) => age(u) < WEEK);
  const retEligible = users.filter((u) => u.ran_w1 && age(u) >= 2 * WEEK);
  const exhausted = users.filter((u) => u.free_exhausted_at);
  const paidAfter = exhausted.filter((u) => u.first_paid_at);
  const daysToPay = paidAfter
    .filter((u) => u.first_paid_at!.getTime() >= u.free_exhausted_at!.getTime())
    .map((u) => (u.first_paid_at!.getTime() - u.free_exhausted_at!.getTime()) / DAY_MS);
  const hoursToFirst = users.filter((u) => u.first_video_at).map((u) => (u.first_video_at!.getTime() - u.created_at.getTime()) / 3_600_000);

  return {
    signups: users.length,
    activation: {
      ...rateOf(actEligible.filter(activatedInWeek1).length, actEligible.length),
      pending: actPending.length,
      pendingActivated: actPending.filter((u) => u.first_video_at).length,
      medianHoursToFirstVideo: round1(median(hoursToFirst)),
    },
    retention: { ...rateOf(retEligible.filter((u) => u.ran_w2).length, retEligible.length), pending: users.filter((u) => u.ran_w1 && age(u) < 2 * WEEK).length },
    payment: {
      ...rateOf(paidAfter.length, exhausted.length),
      paidBeforeLimit: users.filter((u) => u.first_paid_at && (!u.free_exhausted_at || u.first_paid_at < u.free_exhausted_at)).length,
      medianDaysToPay: round1(median(daysToPay)),
      ofSignups: rateOf(users.filter((u) => u.first_paid_at).length, users.length),
    },
  };
}

/** Chia người dùng theo tuần đăng ký (giờ VN), mới nhất trước. */
export function cohorts(users: UserFacts[], now: number): CohortDto[] {
  const byWeek = new Map<string, { at: number; users: UserFacts[] }>();
  for (const u of users) {
    const w = vnWeekStart(u.created_at);
    const entry = byWeek.get(w.date) ?? { at: w.at.getTime(), users: [] };
    entry.users.push(u);
    byWeek.set(w.date, entry);
  }
  return [...byWeek.entries()]
    .sort((a, b) => b[1].at - a[1].at)
    .map(([week, { at, users: group }]) => {
      const s = summarize(group, now);
      // người đăng ký cuối tuần cần thêm 14 ngày mới đủ để tính quay lại
      return { week, signups: group.length, activation: rateOf(s.activation.hit, s.activation.of), retention: rateOf(s.retention.hit, s.retention.of), payment: rateOf(s.payment.hit, s.payment.of), immature: at + 3 * WEEK > now };
    });
}

/** Admin → Chỉ số MVP: kích hoạt, quay lại, trả tiền, và ghi chép phỏng vấn người dùng. */
@Injectable()
export class MetricsService {
  constructor(private readonly db: DbService) {}

  private get sql() {
    return this.db.sql;
  }

  static period(raw: unknown): MetricPeriod {
    return (METRIC_PERIODS as readonly unknown[]).includes(raw) ? (raw as MetricPeriod) : "90";
  }

  async mvp(period: MetricPeriod): Promise<MvpMetricsDto> {
    const since = period === "all" ? null : new Date(Date.now() - Number(period) * DAY_MS);
    const users = await this.sql<UserFacts[]>`
      select u.created_at, u.free_exhausted_at,
        (select min(r.finished_at) from runs r
          where r.user_id = u.id and r.status = 'success' and coalesce(r.charged_videos, 0) > 0) as first_video_at,
        exists (select 1 from runs r where r.user_id = u.id
          and r.created_at < u.created_at + interval '7 days') as ran_w1,
        exists (select 1 from runs r where r.user_id = u.id
          and r.created_at >= u.created_at + interval '7 days' and r.created_at < u.created_at + interval '14 days') as ran_w2,
        (select min(o.paid_at) from topup_orders o where o.user_id = u.id and o.status = 'paid') as first_paid_at
      from users u
      where not u.internal and (${since}::timestamptz is null or u.created_at >= ${since})`;
    const [internal] = await this.sql<{ n: number }[]>`select count(*)::int as n from users where internal`;
    const now = Date.now();
    return { period, ...summarize(users, now), internalUsers: internal?.n ?? 0, cohorts: cohorts(users, now), interviews: await this.interviewSummary() };
  }

  /** Người dùng tích cực nhất (nhiều video nhất), để gọi điện / nhắn Zalo hỏi kết quả thật. */
  async candidates(limit = 30): Promise<InterviewCandidateDto[]> {
    const rows = await this.sql<
      { id: string; name: string; email: string | null; phone: string | null; videos: number; last_run_at: Date | null; paid: boolean; contact_ok: boolean; avg_result: string | null; interviews: number; last_interview_at: Date | null }[]
    >`
      select u.id, u.name, u.email, u.phone, v.videos, v.last_run_at,
        exists (select 1 from topup_orders o where o.user_id = u.id and o.status = 'paid') as paid,
        exists (select 1 from feedback f where f.user_id = u.id and f.contact_ok) as contact_ok,
        (select avg((f.ratings->>'result')::numeric) from feedback f where f.user_id = u.id and f.ratings ? 'result') as avg_result,
        (select count(*)::int from user_interviews i where i.user_id = u.id) as interviews,
        (select max(i.created_at) from user_interviews i where i.user_id = u.id) as last_interview_at
      from users u
      join lateral (
        select coalesce(sum(r.charged_videos) filter (where r.status = 'success'), 0)::int as videos, max(r.created_at) as last_run_at
        from runs r where r.user_id = u.id
      ) v on true
      where not u.internal and u.status = 'active' and v.videos > 0
      order by v.videos desc, v.last_run_at desc nulls last
      limit ${limit}`;
    return rows.map((r) => ({
      userId: Number(r.id),
      name: r.name,
      email: r.email,
      phone: r.phone,
      videos: r.videos,
      lastRunAt: iso(r.last_run_at),
      paid: r.paid,
      contactOk: r.contact_ok,
      avgResult: r.avg_result === null ? null : round1(Number(r.avg_result)),
      interviews: r.interviews,
      lastInterviewAt: iso(r.last_interview_at),
    }));
  }

  async interviews(userId?: number): Promise<InterviewDto[]> {
    const where = userId ? this.sql`i.user_id = ${userId}` : this.sql`true`;
    const rows = await this.sql<{ id: string; user_id: string; name: string; channel: InterviewChannel; views: string | null; orders: number | null; penalized: boolean | null; note: string; created_at: Date }[]>`
      select i.*, u.name from user_interviews i join users u on u.id = i.user_id where ${where} order by i.created_at desc limit 200`;
    return rows.map((r) => ({
      id: Number(r.id),
      userId: Number(r.user_id),
      userName: r.name,
      channel: r.channel,
      views: r.views === null ? null : Number(r.views),
      orders: r.orders,
      penalized: r.penalized,
      note: r.note,
      createdAt: r.created_at.toISOString(),
    }));
  }

  /** Body: { userId, channel, views?, orders?, penalized?, note? } (để trống = không rõ). */
  async addInterview(raw: unknown): Promise<InterviewDto> {
    const b = obj(raw);
    const userId = Number(b.userId);
    if (!Number.isInteger(userId) || userId <= 0) throw new BadRequestException("Cần userId");
    const [user] = await this.sql`select id from users where id = ${userId}`;
    if (!user) throw new NotFoundException(`Không có người dùng ${userId}`);
    if (!(INTERVIEW_CHANNELS as readonly unknown[]).includes(b.channel)) throw new BadRequestException("channel: phone | zalo | other");
    const count = (v: unknown, field: string, max: number): number | null => {
      if (v === null || v === undefined || v === "") return null;
      const n = Number(v);
      if (!Number.isInteger(n) || n < 0 || n > max) throw new BadRequestException(`${field}: số nguyên từ 0, hoặc để trống`);
      return n;
    };
    const views = count(b.views, "views", 10_000_000_000);
    const orders = count(b.orders, "orders", 1_000_000);
    if (b.penalized !== undefined && b.penalized !== null && typeof b.penalized !== "boolean") throw new BadRequestException("penalized: true | false | null");
    const note = typeof b.note === "string" ? b.note.trim().slice(0, 2000) : "";
    if (views === null && orders === null && (b.penalized ?? null) === null && !note) throw new BadRequestException("Chưa ghi gì: cần ít nhất lượt xem, số đơn, bị phạt hay ghi chú");
    const [row] = await this.sql<{ id: string }[]>`
      insert into user_interviews (user_id, channel, views, orders, penalized, note)
      values (${userId}, ${b.channel as string}, ${views}, ${orders}, ${(b.penalized as boolean | null | undefined) ?? null}, ${note})
      returning id`;
    return (await this.interviews(userId)).find((i) => i.id === Number(row!.id))!;
  }

  async deleteInterview(id: number): Promise<void> {
    const rows = await this.sql`delete from user_interviews where id = ${id} returning id`;
    if (!rows.length) throw new NotFoundException("Không có ghi chép này");
  }

  /** Mỗi người lấy lần phỏng vấn gần nhất có trả lời cho từng câu. */
  async interviewSummary(): Promise<InterviewSummaryDto> {
    const [row] = await this.sql<{ people: number; views: string[] | null; orders: number[] | null; penalized: boolean[] | null }[]>`
      with latest as (
        select user_id,
          (array_agg(views order by created_at desc) filter (where views is not null))[1] as views,
          (array_agg(orders order by created_at desc) filter (where orders is not null))[1] as orders,
          (array_agg(penalized order by created_at desc) filter (where penalized is not null))[1] as penalized
        from user_interviews i
        where not exists (select 1 from users u where u.id = i.user_id and u.internal)
        group by user_id
      )
      select count(*)::int as people,
        array_agg(views) filter (where views is not null) as views,
        array_agg(orders) filter (where orders is not null) as orders,
        array_agg(penalized) filter (where penalized is not null) as penalized
      from latest`;
    const orders = row?.orders ?? [];
    const penalized = row?.penalized ?? [];
    return {
      people: row?.people ?? 0,
      medianViews: median((row?.views ?? []).map(Number)),
      withOrders: rateOf(orders.filter((n) => n > 0).length, orders.length),
      penalized: rateOf(penalized.filter(Boolean).length, penalized.length),
    };
  }
}
