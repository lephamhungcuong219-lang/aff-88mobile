import { BadRequestException, Injectable, NotFoundException } from "@nestjs/common";
import {
  FEEDBACK_TRIGGERS,
  SUPPORT_MESSAGE_MAX,
  SUPPORT_STATUSES,
  supportSubject,
  type FeedbackRatingKey,
  type FeedbackTrigger,
  type SupportAuthor,
  type SupportListDto,
  type SupportMessageDto,
  type SupportStatus,
  type SupportThreadDetailDto,
  type SupportThreadDto,
} from "@media/shared";
import type { Fragment } from "postgres";
import { obj } from "../common/http.js";
import { DbService } from "../db/db.service.js";

interface ThreadRow {
  id: string;
  user_id: string;
  feedback_id: string | null;
  subject: string;
  status: string;
  created_at: Date;
  last_message_at: Date;
  user_read_at: Date | null;
  admin_read_at: Date | null;
  last_author: string | null;
  last_body: string | null;
  unread: string;
  f_run_id: string | null;
  f_video_index: number | null;
  f_trigger: string | null;
  f_ratings: Partial<Record<FeedbackRatingKey, number>> | null;
  f_message: string | null;
  f_created_at: Date | null;
}

interface MessageRow {
  id: string;
  author: string;
  body: string;
  created_at: Date;
}

/** Chủ đề kèm người gửi, cho trang admin. */
export interface AdminSupportThreadDto extends SupportThreadDto {
  user: { id: number; name: string; phone: string | null; email: string | null };
}

type Viewer = "user" | "admin";

/**
 * Hộp thư hỗ trợ: chủ đề chat giữa người dùng và Acme (packages/shared support.ts). Người dùng chỉ thấy chủ đề của
 * mình; admin thấy mọi chủ đề. Mỗi bên có mốc đã đọc riêng: tin chưa đọc = tin của phía bên kia sau mốc đó.
 */
@Injectable()
export class SupportService {
  constructor(private readonly db: DbService) {}

  private get sql() {
    return this.db.sql;
  }

  static body(raw: unknown): string {
    const body = typeof raw === "string" ? raw.trim() : "";
    if (!body) throw new BadRequestException("Tin nhắn trống");
    if (body.length > SUPPORT_MESSAGE_MAX) throw new BadRequestException(`Tin nhắn tối đa ${SUPPORT_MESSAGE_MAX} ký tự`);
    return body;
  }

  /** Chủ đề (kèm tin cuối, số tin chưa đọc với người xem, phản hồi được trả lời) theo điều kiện `where`. */
  private threads(viewer: Viewer, where: Fragment, limit = 100) {
    const other = viewer === "user" ? "admin" : "user";
    const readAt = viewer === "user" ? this.sql`t.user_read_at` : this.sql`t.admin_read_at`;
    return this.sql<ThreadRow[]>`
      select t.*, lm.author as last_author, lm.body as last_body,
        (select count(*) from support_messages m
          where m.thread_id = t.id and m.author = ${other} and m.created_at > coalesce(${readAt}, '-infinity')) as unread,
        f.run_id as f_run_id, f.video_index as f_video_index, f.trigger as f_trigger, f.ratings as f_ratings,
        f.message as f_message, f.created_at as f_created_at
      from support_threads t
      left join lateral (select author, body from support_messages where thread_id = t.id order by id desc limit 1) lm on true
      left join feedback f on f.id = t.feedback_id
      where ${where}
      order by t.last_message_at desc, t.id desc
      limit ${limit}`;
  }

  static dto(r: ThreadRow): SupportThreadDto {
    return {
      id: Number(r.id),
      subject: r.subject,
      status: (SUPPORT_STATUSES as readonly string[]).includes(r.status) ? (r.status as SupportStatus) : "open",
      feedback:
        r.feedback_id && r.f_created_at
          ? {
              id: Number(r.feedback_id),
              runId: r.f_run_id === null ? null : Number(r.f_run_id),
              videoIndex: r.f_video_index,
              trigger: (FEEDBACK_TRIGGERS as readonly string[]).includes(r.f_trigger ?? "") ? (r.f_trigger as FeedbackTrigger) : "manual",
              ratings: r.f_ratings ?? {},
              message: r.f_message ?? "",
              createdAt: r.f_created_at.toISOString(),
            }
          : null,
      createdAt: r.created_at.toISOString(),
      lastMessageAt: r.last_message_at.toISOString(),
      lastMessage: r.last_author ? { author: r.last_author as SupportAuthor, body: r.last_body ?? "" } : null,
      unread: Number(r.unread),
    };
  }

  private async messages(threadId: number): Promise<SupportMessageDto[]> {
    const rows = await this.sql<MessageRow[]>`
      select id, author, body, created_at from support_messages where thread_id = ${threadId} order by id limit 500`;
    return rows.map((m) => ({ id: Number(m.id), author: m.author as SupportAuthor, body: m.body, createdAt: m.created_at.toISOString() }));
  }

  private async addMessage(threadId: number, author: SupportAuthor, body: string): Promise<void> {
    await this.sql`insert into support_messages (thread_id, author, body) values (${threadId}, ${author}, ${body})`;
    // người gửi đã đọc tới tin của chính mình; người dùng nhắn thì chủ đề đã đóng mở lại
    await this.sql`
      update support_threads set last_message_at = now(),
        user_read_at = case when ${author} = 'user' then now() else user_read_at end,
        admin_read_at = case when ${author} = 'admin' then now() else admin_read_at end,
        status = case when ${author} = 'user' then 'open' else status end
      where id = ${threadId}`;
  }

  // ----- người dùng -----

  async list(userId: number): Promise<SupportListDto> {
    const threads = (await this.threads("user", this.sql`t.user_id = ${userId}`)).map(SupportService.dto);
    return { threads, unread: threads.reduce((sum, t) => sum + t.unread, 0) };
  }

  async get(userId: number, id: number): Promise<SupportThreadDetailDto> {
    const [row] = await this.threads("user", this.sql`t.id = ${id} and t.user_id = ${userId}`, 1);
    if (!row) throw new NotFoundException(`Không tìm thấy chủ đề ${id}`);
    await this.sql`update support_threads set user_read_at = now() where id = ${id}`;
    return { ...SupportService.dto(row), unread: 0, messages: await this.messages(id) };
  }

  async create(userId: number, raw: unknown): Promise<SupportThreadDetailDto> {
    const b = obj(raw);
    const body = SupportService.body(b.body);
    const subject = supportSubject(typeof b.subject === "string" ? b.subject : undefined, body);
    const [row] = await this.sql<{ id: string }[]>`
      insert into support_threads (user_id, subject) values (${userId}, ${subject}) returning id`;
    const id = Number(row!.id);
    await this.addMessage(id, "user", body);
    return this.get(userId, id);
  }

  async send(userId: number, id: number, raw: unknown): Promise<SupportThreadDetailDto> {
    const body = SupportService.body(obj(raw).body);
    const [owned] = await this.sql`select id from support_threads where id = ${id} and user_id = ${userId}`;
    if (!owned) throw new NotFoundException(`Không tìm thấy chủ đề ${id}`);
    await this.addMessage(id, "user", body);
    return this.get(userId, id);
  }

  // ----- admin -----

  async adminList(q: { status?: string; userId?: number | null }): Promise<{ threads: AdminSupportThreadDto[]; unread: number }> {
    const status = (SUPPORT_STATUSES as readonly string[]).includes(q.status ?? "") ? q.status! : null;
    const userId = q.userId ?? null;
    const rows = await this.threads(
      "admin",
      this.sql`(${status}::text is null or t.status = ${status}) and (${userId}::bigint is null or t.user_id = ${userId})`,
      200,
    );
    const users = await this.users(rows.map((r) => Number(r.user_id)));
    return {
      threads: rows.map((r) => ({ ...SupportService.dto(r), user: users.get(Number(r.user_id))! })),
      unread: await this.adminUnread(),
    };
  }

  /** Số chủ đề có tin người dùng mà admin chưa đọc (số trên tab Tin nhắn). */
  async adminUnread(): Promise<number> {
    const [row] = await this.sql<{ n: string }[]>`
      select count(*) as n from support_threads t
      where exists (select 1 from support_messages m
        where m.thread_id = t.id and m.author = 'user' and m.created_at > coalesce(t.admin_read_at, '-infinity'))`;
    return Number(row?.n ?? 0);
  }

  private async users(ids: number[]) {
    const rows = ids.length
      ? await this.sql<{ id: string; name: string; phone: string | null; email: string | null }[]>`
          select id, name, phone, email from users where id = any(${[...new Set(ids)]})`
      : [];
    return new Map(rows.map((u) => [Number(u.id), { id: Number(u.id), name: u.name, phone: u.phone, email: u.email }]));
  }

  async adminGet(id: number): Promise<SupportThreadDetailDto & AdminSupportThreadDto> {
    const [row] = await this.threads("admin", this.sql`t.id = ${id}`, 1);
    if (!row) throw new NotFoundException(`Không tìm thấy chủ đề ${id}`);
    await this.sql`update support_threads set admin_read_at = now() where id = ${id}`;
    const users = await this.users([Number(row.user_id)]);
    return { ...SupportService.dto(row), unread: 0, user: users.get(Number(row.user_id))!, messages: await this.messages(id) };
  }

  /** Admin trả lời trong chủ đề; chủ đề gắn với phản hồi thì lời trả lời mới nhất cũng là feedback.reply. */
  async adminSend(id: number, raw: unknown) {
    const body = SupportService.body(obj(raw).body);
    const [thread] = await this.sql<{ feedback_id: string | null }[]>`select feedback_id from support_threads where id = ${id}`;
    if (!thread) throw new NotFoundException(`Không tìm thấy chủ đề ${id}`);
    await this.addMessage(id, "admin", body);
    if (thread.feedback_id) await this.sql`update feedback set reply = ${body} where id = ${thread.feedback_id}`;
    return this.adminGet(id);
  }

  async adminSetStatus(id: number, raw: unknown) {
    const status = obj(raw).status;
    if (!(SUPPORT_STATUSES as readonly unknown[]).includes(status)) throw new BadRequestException("Trạng thái không hợp lệ");
    const rows = await this.sql`update support_threads set status = ${status as string} where id = ${id} returning id`;
    if (!rows.length) throw new NotFoundException(`Không tìm thấy chủ đề ${id}`);
    return this.adminGet(id);
  }

  /**
   * Admin trả lời một phản hồi (tab Phản hồi): lời trả lời thành tin nhắn trong chủ đề của phản hồi đó (tạo nếu chưa có),
   * để người dùng thấy ở nút chuông và biết Acme đang trả lời phản hồi nào.
   */
  async replyToFeedback(feedback: { id: number; userId: number; runId: number | null }, reply: string): Promise<number> {
    const subject = feedback.runId === null ? "Phản hồi của bạn" : `Phản hồi về lần chạy #${feedback.runId}`;
    const [row] = await this.sql<{ id: string }[]>`
      insert into support_threads (user_id, feedback_id, subject) values (${feedback.userId}, ${feedback.id}, ${subject})
      on conflict (feedback_id) do update set subject = support_threads.subject
      returning id`;
    const id = Number(row!.id);
    await this.addMessage(id, "admin", reply);
    return id;
  }

  /** Chủ đề của các phản hồi (để tab Phản hồi mở thẳng cuộc trò chuyện). */
  async threadIdsForFeedback(ids: number[]): Promise<Map<number, number>> {
    if (!ids.length) return new Map();
    const rows = await this.sql<{ id: string; feedback_id: string }[]>`
      select id, feedback_id from support_threads where feedback_id = any(${ids})`;
    return new Map(rows.map((r) => [Number(r.feedback_id), Number(r.id)]));
  }
}
