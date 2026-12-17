import { BadRequestException, Injectable, NotFoundException } from "@nestjs/common";
import {
  errorKind,
  FEEDBACK_ISSUES,
  FEEDBACK_MESSAGE_MAX,
  FEEDBACK_RATINGS,
  FEEDBACK_STATUSES,
  FEEDBACK_TRIGGERS,
  STEPS,
  type CreateFeedbackRequest,
  type FeedbackContext,
  type FeedbackDto,
  type FeedbackIssue,
  type FeedbackRatingKey,
  type FeedbackStatus,
  type FeedbackTrigger,
  type StepKey,
} from "@media/shared";
import { obj } from "../common/http.js";
import { DbService } from "../db/db.service.js";
import { SupportService } from "../support/support.service.js";
import { RunsRepository } from "./runs.repository.js";

interface FeedbackRow {
  id: string;
  user_id: string;
  run_id: string | null;
  video_index: number | null;
  ratings: Partial<Record<FeedbackRatingKey, number>>;
  issues: string[];
  message: string;
  contact_ok: boolean;
  trigger: string;
  step_key: string | null;
  context: FeedbackContext;
  status: string;
  reply: string | null;
  resolved_at: Date | null;
  created_at: Date;
}

export const FEEDBACK_REPLY_MAX = 1000;

/** Phản hồi kèm thông tin để admin xử lý (trang admin, tab Phản hồi). */
export interface AdminFeedbackDto extends FeedbackDto {
  context: FeedbackContext;
  user: { id: number; name: string; phone: string | null; email: string | null };
  run: { title: string | null; status: string } | null;
  /** Chủ đề chat của phản hồi này (có khi admin đã trả lời), mở ở tab Tin nhắn. */
  threadId: number | null;
}

export interface IncidentDto {
  id: number;
  runId: number;
  kind: string;
  detail: Record<string, unknown>;
  createdAt: string;
  resolvedAt: string | null;
  userId: number | null;
  /** Người dùng đã gửi phản hồi cho run này chưa. */
  feedbackCount: number;
}

/** Phản hồi của người dùng về một lần chạy / một video, và sự cố tự phát hiện (video thiếu file). */
@Injectable()
export class FeedbackService {
  constructor(
    private readonly db: DbService,
    private readonly runs: RunsRepository,
    private readonly support: SupportService,
  ) {}

  private get sql() {
    return this.db.sql;
  }

  /** Kiểm tra body; lỗi thì 400 kèm lý do. */
  static parse(body: unknown): CreateFeedbackRequest & { trigger: FeedbackTrigger } {
    const b = obj(body);
    const videoIndex = b.videoIndex === null || b.videoIndex === undefined ? null : Number(b.videoIndex);
    if (videoIndex !== null && !(Number.isSafeInteger(videoIndex) && videoIndex > 0 && videoIndex <= 100)) {
      throw new BadRequestException("Video không hợp lệ");
    }
    const rawRatings = obj(b.ratings);
    const ratings: CreateFeedbackRequest["ratings"] = {};
    for (const key of FEEDBACK_RATINGS) {
      const v = rawRatings[key];
      if (v === undefined || v === null) continue;
      if (!(typeof v === "number" && Number.isInteger(v) && v >= 1 && v <= 5)) throw new BadRequestException("Mức đánh giá phải từ 1 đến 5 sao");
      ratings[key] = v;
    }
    const issues = Array.isArray(b.issues) ? [...new Set(b.issues)] : [];
    if (!issues.every((i): i is FeedbackIssue => (FEEDBACK_ISSUES as readonly unknown[]).includes(i))) {
      throw new BadRequestException("Vấn đề không hợp lệ");
    }
    const message = typeof b.message === "string" ? b.message.trim() : "";
    if (message.length > FEEDBACK_MESSAGE_MAX) throw new BadRequestException(`Lời nhắn tối đa ${FEEDBACK_MESSAGE_MAX} ký tự`);
    if (!Object.keys(ratings).length && !issues.length && !message) {
      throw new BadRequestException("Chọn ít nhất một mức đánh giá, một vấn đề, hoặc viết vài dòng");
    }
    const trigger = b.trigger === undefined || b.trigger === null ? "manual" : b.trigger;
    if (!(FEEDBACK_TRIGGERS as readonly unknown[]).includes(trigger)) throw new BadRequestException("Nguồn phản hồi không hợp lệ");
    const stepKey = b.stepKey === undefined || b.stepKey === null ? null : b.stepKey;
    if (stepKey !== null && !STEPS.some((s) => s.key === stepKey)) throw new BadRequestException("Bước không hợp lệ");
    return { videoIndex, ratings, issues, message, contactOk: b.contactOk === true, trigger: trigger as FeedbackTrigger, stepKey: stepKey as StepKey | null };
  }

  private async ownRun(runId: number, userId: number): Promise<void> {
    const owner = await this.runs.ownerOf(runId);
    if (owner === undefined || owner !== userId) throw new NotFoundException(`Không tìm thấy run ${runId}`);
  }

  /** Ngữ cảnh lúc gửi, đọc từ run: trạng thái, bước lỗi, mã lỗi và loại lỗi. */
  private async context(runId: number): Promise<FeedbackContext> {
    const row = await this.runs.getRow(runId);
    if (!row) return {};
    const errorCode = row.error_code ?? null;
    return {
      runStatus: row.status,
      failedStep: row.failed_step,
      errorCode,
      errorKind: row.status === "failed" ? errorKind(errorCode, row.key_mode) : null,
      keyMode: row.key_mode,
    };
  }

  async create(runId: number, userId: number, body: unknown): Promise<FeedbackDto> {
    await this.ownRun(runId, userId);
    const f = FeedbackService.parse(body);
    const context = await this.context(runId);
    const [row] = await this.sql<FeedbackRow[]>`
      insert into feedback (user_id, run_id, video_index, ratings, issues, message, contact_ok, trigger, step_key, context)
      values (${userId}, ${runId}, ${f.videoIndex}, ${this.sql.json(f.ratings)}, ${f.issues}, ${f.message}, ${f.contactOk},
              ${f.trigger}, ${f.stepKey ?? null}, ${this.sql.json(context as never)})
      returning *`;
    return FeedbackService.dto(row!);
  }

  /** Phản hồi người dùng đã gửi cho run này (mới nhất trước). */
  async list(runId: number, userId: number): Promise<FeedbackDto[]> {
    await this.ownRun(runId, userId);
    const rows = await this.sql<FeedbackRow[]>`
      select * from feedback where run_id = ${runId} and user_id = ${userId} order by created_at desc limit 50`;
    return rows.map(FeedbackService.dto);
  }

  static dto(r: FeedbackRow): FeedbackDto {
    return {
      id: Number(r.id),
      runId: r.run_id === null ? null : Number(r.run_id),
      videoIndex: r.video_index,
      ratings: r.ratings ?? {},
      issues: r.issues as FeedbackIssue[],
      message: r.message,
      contactOk: r.contact_ok,
      trigger: (FEEDBACK_TRIGGERS as readonly string[]).includes(r.trigger) ? (r.trigger as FeedbackTrigger) : "manual",
      stepKey: (r.step_key as StepKey | null) ?? null,
      status: (FEEDBACK_STATUSES as readonly string[]).includes(r.status) ? (r.status as FeedbackStatus) : "new",
      reply: r.reply,
      resolvedAt: r.resolved_at ? r.resolved_at.toISOString() : null,
      createdAt: r.created_at.toISOString(),
    };
  }

  // ----- sự cố tự phát hiện -----

  /** Ghi nhận một lần (mỗi run, mỗi loại) sự cố hệ thống tự phát hiện, ví dụ video thiếu file final. */
  async recordIncident(runId: number, kind: string, detail: Record<string, unknown>): Promise<void> {
    await this.sql`
      insert into run_incidents (run_id, kind, detail) values (${runId}, ${kind}, ${this.sql.json(detail as never)})
      on conflict (run_id, kind) do update set detail = excluded.detail where run_incidents.resolved_at is null`;
  }

  // ----- admin -----

  async adminList(q: { status?: string; trigger?: string; limit: number; offset: number }): Promise<{ items: AdminFeedbackDto[]; total: number }> {
    const status = (FEEDBACK_STATUSES as readonly string[]).includes(q.status ?? "") ? q.status! : null;
    const trigger = (FEEDBACK_TRIGGERS as readonly string[]).includes(q.trigger ?? "") ? q.trigger! : null;
    const where = this.sql`(${status}::text is null or f.status = ${status}) and (${trigger}::text is null or f.trigger = ${trigger})`;
    const rows = await this.sql<(FeedbackRow & { user_name: string; phone: string | null; email: string | null; run_title: string | null; run_status: string | null })[]>`
      select f.*, u.name as user_name, u.phone, u.email, r.title as run_title, r.status as run_status
      from feedback f join users u on u.id = f.user_id left join runs r on r.id = f.run_id
      where ${where} order by f.created_at desc limit ${q.limit} offset ${q.offset}`;
    const [count] = await this.sql<{ n: string }[]>`select count(*) as n from feedback f where ${where}`;
    const threads = await this.support.threadIdsForFeedback(rows.map((r) => Number(r.id)));
    return {
      items: rows.map((r) => ({
        ...FeedbackService.dto(r),
        context: r.context ?? {},
        user: { id: Number(r.user_id), name: r.user_name, phone: r.phone, email: r.email },
        run: r.run_status ? { title: r.run_title, status: r.run_status } : null,
        threadId: threads.get(Number(r.id)) ?? null,
      })),
      total: Number(count?.n ?? 0),
    };
  }

  /** Số liệu 30 ngày cho đầu tab Phản hồi và trang Tổng quan. */
  async adminStats() {
    const [row] = await this.sql<Record<string, string | null>[]>`
      select
        (select count(*) from feedback where status = 'new') as new,
        (select count(*) from feedback where created_at > now() - interval '30 days') as last30,
        (select avg((ratings->>'result')::numeric) from feedback
           where ratings ? 'result' and created_at > now() - interval '30 days') as avg_result,
        (select count(*) from feedback where contact_ok and status <> 'resolved') as contact_open,
        (select count(*) from run_incidents where resolved_at is null) as open_incidents,
        (select count(*) from runs where status = 'failed' and finished_at > now() - interval '7 days') as failed_7d`;
    const byTrigger = await this.sql<{ trigger: string; n: string }[]>`
      select trigger, count(*) as n from feedback where created_at > now() - interval '30 days' group by trigger`;
    const num = (v: string | null | undefined) => (v === null || v === undefined ? null : Number(v));
    return {
      new: num(row?.new) ?? 0,
      last30: num(row?.last30) ?? 0,
      avgResult: row?.avg_result ? Math.round(Number(row.avg_result) * 10) / 10 : null,
      contactOpen: num(row?.contact_open) ?? 0,
      openIncidents: num(row?.open_incidents) ?? 0,
      failed7d: num(row?.failed_7d) ?? 0,
      byTrigger: Object.fromEntries(byTrigger.map((r) => [r.trigger, Number(r.n)])) as Partial<Record<FeedbackTrigger, number>>,
    };
  }

  /** Đổi trạng thái / lời nhắn gửi lại người dùng. Body: { status?, reply? }. */
  async adminUpdate(id: number, body: unknown): Promise<FeedbackDto> {
    const b = obj(body);
    const status = b.status === undefined ? undefined : b.status;
    if (status !== undefined && !(FEEDBACK_STATUSES as readonly unknown[]).includes(status)) throw new BadRequestException("Trạng thái không hợp lệ");
    let reply: string | null | undefined;
    if (b.reply !== undefined) {
      reply = typeof b.reply === "string" && b.reply.trim() ? b.reply.trim() : null;
      if (reply && reply.length > FEEDBACK_REPLY_MAX) throw new BadRequestException(`Lời nhắn tối đa ${FEEDBACK_REPLY_MAX} ký tự`);
    }
    const [before] = await this.sql<{ reply: string | null }[]>`select reply from feedback where id = ${id}`;
    const [row] = await this.sql<FeedbackRow[]>`
      update feedback set
        status = coalesce(${(status as string | undefined) ?? null}, status),
        reply = case when ${reply !== undefined} then ${reply ?? null} else reply end,
        resolved_at = case
          when ${(status as string | undefined) ?? null}::text = 'resolved' then coalesce(resolved_at, now())
          when ${(status as string | undefined) ?? null}::text is not null then null
          else resolved_at end
      where id = ${id} returning *`;
    if (!row) throw new NotFoundException(`Không tìm thấy phản hồi ${id}`);
    // lời trả lời mới thành tin nhắn trong chủ đề của phản hồi: người dùng thấy ở nút chuông
    if (reply && reply !== before?.reply) {
      await this.support.replyToFeedback({ id, userId: Number(row.user_id), runId: row.run_id === null ? null : Number(row.run_id) }, reply);
    }
    return FeedbackService.dto(row);
  }

  async incidents(q: { open?: boolean; limit: number; offset: number }): Promise<IncidentDto[]> {
    const rows = await this.sql<{ id: string; run_id: string; kind: string; detail: Record<string, unknown>; created_at: Date; resolved_at: Date | null; user_id: string | null; fb: string }[]>`
      select i.*, r.user_id, (select count(*) from feedback f where f.run_id = i.run_id) as fb
      from run_incidents i join runs r on r.id = i.run_id
      where ${q.open ? this.sql`i.resolved_at is null` : this.sql`true`}
      order by i.created_at desc limit ${q.limit} offset ${q.offset}`;
    return rows.map((r) => ({
      id: Number(r.id),
      runId: Number(r.run_id),
      kind: r.kind,
      detail: r.detail ?? {},
      createdAt: r.created_at.toISOString(),
      resolvedAt: r.resolved_at ? r.resolved_at.toISOString() : null,
      userId: r.user_id === null ? null : Number(r.user_id),
      feedbackCount: Number(r.fb),
    }));
  }

  async resolveIncident(id: number, resolved: boolean): Promise<void> {
    const rows = await this.sql`update run_incidents set resolved_at = case when ${resolved} then now() else null end where id = ${id} returning id`;
    if (!rows.length) throw new NotFoundException(`Không tìm thấy sự cố ${id}`);
  }
}
