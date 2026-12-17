import { readFile } from "node:fs/promises";
import path from "node:path";
import { Inject, Injectable, NotFoundException } from "@nestjs/common";
import type { AdminVideoDetailDto, AdminVideoDto, ParamComboDto, ParamSuggestionDto, ParamValues, StepKey, VideoLookupDto } from "@media/shared";
import { APP_CONFIG, type AppConfig } from "../config/config.js";
import { DbService } from "../db/db.service.js";
import { jobPaths } from "../pipeline/step-commands.js";
import { reportDurations } from "../runs/final-report.js";
import { RunsRepository } from "../runs/runs.repository.js";
import { StepCacheService } from "./step-cache.service.js";
import { VideoLibraryService, type VideoRow } from "./library.service.js";
import { bestSuggestion, scoreCombos, type ScoredRun } from "./suggestions.js";

/** Số run gần nhất của một video dùng để chấm điểm (đủ cho gợi ý, không quét cả bảng). */
const RUNS_PER_VIDEO = 500;

/**
 * Gợi ý cấu hình từ cộng đồng: cùng một video, bộ tham số nào được người dùng chấm cao nhất (suggestions.ts).
 * Chỉ trả số đếm và tham số, không lộ ai đã chạy.
 */
@Injectable()
export class VideosService {
  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly db: DbService,
    private readonly runs: RunsRepository,
    private readonly library: VideoLibraryService,
    private readonly stepCache: StepCacheService,
  ) {}

  private get sql() {
    return this.db.sql;
  }

  /** Các run đã xong của video, kèm sao người dùng chấm (mọi phản hồi có ratings.result của run đó). */
  private async scoredRuns(awemeId: string): Promise<ScoredRun[]> {
    const rows = await this.sql<
      {
        id: string; user_id: string | null; params: ParamValues; status: string; failed_step: StepKey | null; error_code: string | null;
        videos: number | null; durations: number[] | null; job_id: string | null; report: string | null; rating: string | null; created_at: Date;
      }[]
    >`
      select r.id, r.user_id, r.params, r.status, r.failed_step, r.error_code, r.created_at, r.job_id,
        r.result->'durationsS' as durations, r.result->>'report' as report,
        case when r.status = 'success' then coalesce(r.charged_videos, jsonb_array_length(coalesce(r.result->'videos', '[]'::jsonb))) end as videos,
        (select avg((f.ratings->>'result')::numeric) from feedback f
          where f.run_id = r.id and jsonb_typeof(f.ratings->'result') = 'number') as rating
      from runs r
      where r.aweme_id = ${awemeId} and r.status in ('success', 'failed')
      order by r.id desc limit ${RUNS_PER_VIDEO}`;
    // run thành công trước khi có durationsS: đọc thời lượng từ báo cáo (nếu còn file) và ghi lại, chỉ một lần
    for (const r of rows) {
      if (r.status !== "success" || r.durations || !r.report || !r.job_id) continue;
      r.durations = await this.backfillDurations(Number(r.id), r.job_id, r.report);
    }
    return rows.map((r) => ({
      userId: r.user_id === null ? null : Number(r.user_id),
      params: r.params ?? {},
      status: r.status,
      failedStep: r.failed_step,
      errorCode: r.error_code,
      videos: r.videos === null ? null : Number(r.videos),
      durations: r.durations,
      rating: r.rating === null ? null : Number(r.rating),
      createdAt: r.created_at,
    }));
  }

  private async backfillDurations(runId: number, jobId: string, report: string): Promise<number[] | null> {
    const text = await readFile(path.join(jobPaths(this.config.jobsRoot, jobId).final, report), "utf8").catch(() => null);
    const durations = text ? reportDurations(text) : null;
    // không đọc được: ghi mảng rỗng để không đọc lại file mỗi lần tra cứu
    await this.sql`update runs set result = jsonb_set(result, '{durationsS}', ${this.sql.json(durations ?? [])}) where id = ${runId}`;
    return durations;
  }

  async combos(awemeId: string): Promise<ParamComboDto[]> {
    return scoreCombos(await this.scoredRuns(awemeId));
  }

  /** Hộp thoại Cài đặt xử lý: link này là video nào, dài bao nhiêu, người khác hay dùng cấu hình nào. */
  async lookup(url: string): Promise<VideoLookupDto> {
    const awemeId = url.trim() ? await this.library.awemeIdFor(url) : null;
    const empty: VideoLookupDto = { awemeId, known: false, title: null, durationS: null, stored: false, runs: 0, suggestion: null };
    if (!awemeId) return empty;
    const row = await this.library.row(awemeId);
    if (!row) return empty;
    const [count] = await this.sql<{ n: number }[]>`select count(*)::int as n from runs where aweme_id = ${awemeId}`;
    return {
      awemeId,
      known: true,
      title: row.title,
      durationS: row.duration_s === null ? null : Number(row.duration_s),
      stored: await this.library.hasFiles(awemeId),
      runs: count?.n ?? 0,
      suggestion: bestSuggestion(await this.combos(awemeId)),
    };
  }

  /**
   * Run bị lỗi (thường vì tham số không hợp thời lượng video): bộ tham số người khác đã chạy cùng video thành công và
   * được chấm cao, khác bộ của run này. null: chưa có dữ liệu (giao diện dùng cấu hình nhẹ hơn như cũ, retry.ts).
   */
  async suggestionForRun(runId: number, userId: number): Promise<ParamSuggestionDto | null> {
    const owner = await this.runs.ownerOf(runId);
    if (owner === undefined || owner !== userId) throw new NotFoundException(`Không tìm thấy run ${runId}`);
    const row = await this.runs.getRow(runId);
    const awemeId = row?.aweme_id ?? row?.context?.awemeId ?? null;
    if (!row || !awemeId) return null;
    return bestSuggestion(await this.combos(awemeId), row.params);
  }

  // ----- admin -----

  async adminList(q: { limit: number; offset: number; query?: string }): Promise<{ items: AdminVideoDto[]; total: number }> {
    const like = q.query?.trim() ? `%${q.query.trim()}%` : null;
    const where = this.sql`(${like}::text is null or v.aweme_id ilike ${like} or v.title ilike ${like})`;
    const rows = await this.sql<(VideoRow & { runs: number; users: number; combos: number })[]>`
      select v.*,
        (select count(*)::int from runs r where r.aweme_id = v.aweme_id) as runs,
        (select count(distinct r.user_id)::int from runs r where r.aweme_id = v.aweme_id) as users,
        (select count(distinct r.params)::int from runs r where r.aweme_id = v.aweme_id) as combos
      from videos v where ${where}
      order by coalesce(v.last_used_at, v.first_seen_at) desc limit ${q.limit} offset ${q.offset}`;
    const [count] = await this.sql<{ n: number }[]>`select count(*)::int as n from videos v where ${where}`;
    const items = await Promise.all(
      rows.map(async (r) => ({ ...VideosService.dto(r), bestScore: (await this.combos(r.aweme_id))[0]?.score ?? null })),
    );
    return { items, total: count?.n ?? 0 };
  }

  async adminGet(awemeId: string): Promise<AdminVideoDetailDto> {
    const [row] = await this.sql<(VideoRow & { runs: number; users: number })[]>`
      select v.*,
        (select count(*)::int from runs r where r.aweme_id = v.aweme_id) as runs,
        (select count(distinct r.user_id)::int from runs r where r.aweme_id = v.aweme_id) as users
      from videos v where v.aweme_id = ${awemeId}`;
    if (!row) throw new NotFoundException(`Không tìm thấy video ${awemeId}`);
    const items = await this.combos(awemeId);
    return { ...VideosService.dto({ ...row, combos: items.length }), combos: items.length, bestScore: items[0]?.score ?? null, items };
  }

  async adminEvict(awemeId: string): Promise<void> {
    if (!(await this.library.evict(awemeId))) throw new NotFoundException(`Không tìm thấy video ${awemeId}`);
    // kết quả các bước (cắt cảnh…) của video cũng xoá theo
    await this.stepCache.evict(awemeId);
  }

  private static dto(r: VideoRow & { runs: number; users: number; combos: number }): AdminVideoDto {
    return {
      awemeId: r.aweme_id,
      title: r.title,
      sourceUrl: r.source_url,
      durationS: r.duration_s === null ? null : Number(r.duration_s),
      storedAt: r.stored_at?.toISOString() ?? null,
      fileBytes: r.file_bytes === null ? null : Number(r.file_bytes),
      firstSeenAt: r.first_seen_at.toISOString(),
      lastUsedAt: r.last_used_at?.toISOString() ?? null,
      runs: r.runs,
      users: r.users,
      combos: r.combos,
      bestScore: null,
    };
  }
}
