import { BadRequestException, Injectable, NotFoundException } from "@nestjs/common";
import {
  FEEDBACK_ISSUES,
  FEEDBACK_MESSAGE_MAX,
  FEEDBACK_RATINGS,
  type CreateFeedbackRequest,
  type FeedbackDto,
  type FeedbackIssue,
  type FeedbackRatingKey,
} from "@media/shared";
import { obj } from "../common/http.js";
import { DbService } from "../db/db.service.js";
import { RunsRepository } from "./runs.repository.js";

interface FeedbackRow {
  id: string;
  run_id: string | null;
  video_index: number | null;
  ratings: Partial<Record<FeedbackRatingKey, number>>;
  issues: string[];
  message: string;
  contact_ok: boolean;
  created_at: Date;
}

/** Phản hồi của người dùng về một lần chạy / một video của lần chạy (form ở trang Video). */
@Injectable()
export class FeedbackService {
  constructor(
    private readonly db: DbService,
    private readonly runs: RunsRepository,
  ) {}

  private get sql() {
    return this.db.sql;
  }

  /** Kiểm tra body; lỗi thì 400 kèm lý do. */
  static parse(body: unknown): CreateFeedbackRequest {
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
    return { videoIndex, ratings, issues, message, contactOk: b.contactOk === true };
  }

  private async ownRun(runId: number, userId: number): Promise<void> {
    const owner = await this.runs.ownerOf(runId);
    if (owner === undefined || owner !== userId) throw new NotFoundException(`Không tìm thấy run ${runId}`);
  }

  async create(runId: number, userId: number, body: unknown): Promise<FeedbackDto> {
    await this.ownRun(runId, userId);
    const f = FeedbackService.parse(body);
    const [row] = await this.sql<FeedbackRow[]>`
      insert into feedback (user_id, run_id, video_index, ratings, issues, message, contact_ok)
      values (${userId}, ${runId}, ${f.videoIndex}, ${this.sql.json(f.ratings)}, ${f.issues}, ${f.message}, ${f.contactOk})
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
      createdAt: r.created_at.toISOString(),
    };
  }
}
