import { randomBytes } from "node:crypto";
import { Injectable } from "@nestjs/common";
import type { TransactionSql } from "postgres";
import {
  KEEP_DAYS_FREE,
  KEEP_DAYS_PARTS,
  STEPS,
  type KeyMode,
  type RunBillingDto,
  stepLabel,
  type ParamValues,
  type RunContext,
  type RunDetailDto,
  type RunListDto,
  type RunResult,
  type RunStatus,
  type RunStepDto,
  type RunSummaryDto,
  type StepKey,
  type StepProgress,
  type StepStatus,
  type SlotResource,
  type ErrorParams,
  GEMINI_STEPS,
  isGeminiStep,
  RETRY_LIMITS,
} from "@media/shared";
import { defaultKeepUntilSql } from "../billing/storage.service.js";
import { DbService } from "../db/db.service.js";

interface RunRow {
  id: string; // bigint
  status: RunStatus;
  source_url: string;
  job_id: string | null;
  title: string | null;
  params: ParamValues;
  context: RunContext;
  result: RunResult | null;
  resumed_from: string | null;
  start_step: StepKey | null;
  salvage_step: StepKey | null;
  /** Run đo chi phí của tài khoản Dev: dùng key Acme, không thu tiền. */
  probe: boolean;
  current_step: StepKey | null;
  failed_step: StepKey | null;
  error_code: string | null;
  error_params: ErrorParams | null;
  error_message: string | null;
  created_at: Date;
  started_at: Date | null;
  finished_at: Date | null;
  duration_ms: number | null;
  profile_id: string | null;
  cleaned_at: Date | null;
  user_id: string | null;
  key_mode: KeyMode | null;
  hold_amount: string;
  free_videos_hold: number;
  /** Số video theo kế hoạch của Gemini; null: chưa qua bước lên kế hoạch. */
  planned_videos: number | null;
  charged_amount: string | null;
  charged_videos: number | null;
  charged_free_videos: number;
  refunded_amount: string;
  cancel_gemini_steps: number | null;
  cancel_free: boolean;
  storage_bytes: string | null;
  /** Hạn xoá video: chốt lúc run xong (30 ngày nếu lúc đó chủ run có gói dung lượng, không thì 7), hoặc admin đặt tay. */
  keep_until: Date | null;
  files_deleted_at: Date | null;
  /** Video gốc (bảng videos), sau bước "Lấy thông tin video". */
  aweme_id: string | null;
}

interface StepRow {
  run_id: string;
  step_key: StepKey;
  step_order: number;
  status: StepStatus;
  started_at: Date | null;
  finished_at: Date | null;
  duration_ms: number | null;
  exit_code: number | null;
  stdout: string | null;
  error_code: string | null;
  error_params: ErrorParams | null;
  error_message: string | null;
  progress: StepProgress | null;
  last_log: string | null;
  attempts: number | null;
  waiting_for: SlotResource | null;
  from_cache: boolean;
}

export type RunPatch = Partial<{
  status: RunStatus;
  title: string | null;
  context: RunContext;
  result: RunResult | null;
  currentStep: StepKey | null;
  failedStep: StepKey | null;
  errorCode: string | null;
  errorParams: ErrorParams | null;
  errorMessage: string | null;
  startedAt: Date | null;
  finishedAt: Date | null;
  durationMs: number | null;
}>;

export type StepPatch = Partial<{
  status: StepStatus;
  startedAt: Date | null;
  finishedAt: Date | null;
  durationMs: number | null;
  exitCode: number | null;
  stdout: string | null;
  errorCode: string | null;
  errorParams: ErrorParams | null;
  errorMessage: string | null;
  progress: StepProgress | null;
  lastLog: string | null;
  attempts: number | null;
  waitingFor: SlotResource | null;
  fromCache: boolean;
}>;

const RUN_COLUMNS: Record<keyof RunPatch, string> = {
  status: "status",
  title: "title",
  context: "context",
  result: "result",
  currentStep: "current_step",
  failedStep: "failed_step",
  errorCode: "error_code",
  errorParams: "error_params",
  errorMessage: "error_message",
  startedAt: "started_at",
  finishedAt: "finished_at",
  durationMs: "duration_ms",
};

const STEP_COLUMNS: Record<keyof StepPatch, string> = {
  status: "status",
  startedAt: "started_at",
  finishedAt: "finished_at",
  durationMs: "duration_ms",
  exitCode: "exit_code",
  stdout: "stdout",
  errorCode: "error_code",
  errorParams: "error_params",
  errorMessage: "error_message",
  progress: "progress",
  lastLog: "last_log",
  attempts: "attempts",
  waitingFor: "waiting_for",
  fromCache: "from_cache",
};

const JSON_COLUMNS = new Set(["context", "result", "progress", "params", "error_params"]);

const iso = (d: Date | null) => (d ? d.toISOString() : null);

@Injectable()
export class RunsRepository {
  constructor(private readonly db: DbService) {}

  private get sql() {
    return this.db.sql;
  }

  /**
   * Tạo run mới với đủ các bước. `reuseUntil`: các bước trước bước này lấy kết quả của run cũ
   * (trạng thái "reused"), dùng khi chạy tiếp từ bước lỗi.
   */
  async create(input: {
    sourceUrl: string;
    params: ParamValues;
    profileId: number;
    userId?: number | null;
    keyMode?: KeyMode | null;
    hold?: { amount: number; freeVideos: number };
    context?: RunContext;
    title?: string | null;
    jobId?: string;
    resumedFrom?: number;
    startStep?: StepKey;
    /** Bước Gemini đã hết lượt: run này giữ các video đạt ở bước đó (--salvage) thay vì gọi lại Gemini. */
    salvageStep?: StepKey;
    reusedSteps?: Map<StepKey, StepRow | undefined>;
    /** Run đo chi phí của tài khoản Dev (không thu tiền). */
    probe?: boolean;
  }, outer?: TransactionSql<Record<string, never>>): Promise<number> {
    const body = async (tx: TransactionSql<Record<string, never>>) => {
      const [row] = await tx<{ id: string }[]>`
        insert into runs (status, created_at, source_url, title, params, context, resumed_from, start_step, salvage_step,
                          profile_id, user_id, key_mode, hold_amount, free_videos_hold, probe)
        values ('queued', ${new Date()}, ${input.sourceUrl}, ${input.title ?? null}, ${tx.json(input.params as never)},
                ${tx.json((input.context ?? {}) as never)}, ${input.resumedFrom ?? null}, ${input.startStep ?? null},
                ${input.salvageStep ?? null}, ${input.profileId}, ${input.userId ?? null}, ${input.keyMode ?? null}, ${input.hold?.amount ?? 0},
                ${input.hold?.freeVideos ?? 0}, ${input.probe ?? false})
        returning id`;
      const id = Number(row!.id);
      // thêm đuôi ngẫu nhiên: id run đếm lại từ 1 khi đổi database, thư mục media/jobs/run-<id> cũ không bị dùng chung
      await tx`update runs set job_id = ${input.jobId ?? `run-${id}-${randomBytes(3).toString("hex")}`} where id = ${id}`;

      const startIndex = input.startStep ? STEPS.findIndex((s) => s.key === input.startStep) : 0;
      const steps = STEPS.map((s, order) => {
        const previous = input.reusedSteps?.get(s.key);
        const reused = order < startIndex;
        return {
          run_id: id,
          step_key: s.key,
          step_order: order,
          status: reused ? "reused" : "pending",
          duration_ms: reused ? (previous?.duration_ms ?? null) : null,
          stdout: reused ? (previous?.stdout ?? null) : null,
        };
      });
      await tx`insert into run_steps ${tx(steps)}`;
      return id;
    };
    if (outer) return body(outer);
    return this.sql.begin((tx) => body(tx as unknown as TransactionSql<Record<string, never>>)) as Promise<number>;
  }

  async updateRun(id: number, patch: RunPatch): Promise<void> {
    const values = this.columns(patch, RUN_COLUMNS);
    if (!Object.keys(values).length) return;
    await this.sql`update runs set ${this.sql(values)} where id = ${id}`;
    // run vừa xong: chốt hạn xoá video ngay (theo gói dung lượng lúc này), mua hay hết gói sau đó không đổi
    if (patch.finishedAt) {
      await this.sql`update runs r set keep_until = ${defaultKeepUntilSql(this.sql)}
        where r.id = ${id} and r.keep_until is null and r.finished_at is not null`;
    }
  }

  async updateStep(id: number, key: StepKey, patch: StepPatch): Promise<void> {
    const values = this.columns(patch, STEP_COLUMNS);
    if (!Object.keys(values).length) return;
    await this.sql`update run_steps set ${this.sql(values)} where run_id = ${id} and step_key = ${key}`;
  }

  /** Các bước chưa chạy của run bị dừng giữa chừng: đánh dấu "skipped". */
  async skipPendingSteps(id: number): Promise<void> {
    await this.sql`update run_steps set status = 'skipped' where run_id = ${id} and status = 'pending'`;
  }

  async getRow(id: number): Promise<RunRow | null> {
    const [row] = await this.sql<RunRow[]>`
      select r.* from runs r where r.id = ${id}`;
    return row ?? null;
  }

  async getStepRows(id: number): Promise<StepRow[]> {
    return this.sql<StepRow[]>`select * from run_steps where run_id = ${id} order by step_order`;
  }

  async get(id: number): Promise<RunDetailDto | null> {
    // các truy vấn độc lập chạy song song: mở trang run nhanh hơn khi database ở xa (mỗi lượt ~ một vòng mạng)
    const [row, steps, chain] = await Promise.all([this.getRow(id), this.getStepRows(id), this.chain(id)]);
    if (!row) return null;
    const [runs, prior] = await Promise.all([this.geminiStepRuns(chain.ids), this.geminiStepRuns(chain.ids.filter((x) => x !== id))]);
    const failed = steps.find((s) => s.status === "failed")?.step_key ?? row.failed_step;
    const limit = RETRY_LIMITS.maxStepRuns;
    const blockedStep =
      row.status !== "success" && failed && isGeminiStep(failed) && (runs[failed] ?? 0) >= limit ? failed : null;
    return {
      ...this.summary(row),
      params: row.params,
      context: row.context,
      result: row.result,
      steps: steps.map((s) => this.step(s)),
      retry: { limit, runs, prior, blockedStep },
    };
  }

  /**
   * Chuỗi chạy tiếp chứa run `id` (retry.ts): đi ngược `resumed_from` qua các run chưa thành công tới run gốc,
   * rồi lấy mọi run nối tiếp từ run gốc (kể cả các nhánh), dừng ở run thành công (sau đó là chuỗi mới).
   * `active`: có run nào trong chuỗi đang chờ / đang chạy.
   */
  async chain(id: number): Promise<{ ids: number[]; active: boolean }> {
    const rows = await this.sql<{ id: string; status: RunStatus }[]>`
      with recursive up as (
        select r.id, r.resumed_from, 0 as depth from runs r where r.id = ${id}
        union all
        select p.id, p.resumed_from, up.depth + 1
        from runs p join up on p.id = up.resumed_from
        where p.status <> 'success'
      ),
      root as (select id from up order by depth desc limit 1),
      down as (
        select r.id, r.status from runs r join root on r.id = root.id
        union all
        select c.id, c.status from runs c join down d on c.resumed_from = d.id
        where d.status <> 'success'
      )
      select distinct id, status from down`;
    return {
      ids: rows.map((r) => Number(r.id)),
      active: rows.some((r) => r.status === "queued" || r.status === "running"),
    };
  }

  /**
   * Số lần mỗi bước Gemini đã thực sự chạy (= số lần gọi Gemini, mỗi video một lần) trong các run `ids`: một dòng
   * run_steps tính `attempts` lần (app tự chạy lại trong cùng run), không tính reused / skipped / pending.
   */
  async geminiStepRuns(ids: number[]): Promise<Partial<Record<StepKey, number>>> {
    if (!ids.length) return {};
    const rows = await this.sql<{ step_key: StepKey; n: string }[]>`
      select step_key, sum(coalesce(attempts, 1)) as n from run_steps
      where run_id = any(${ids}::bigint[]) and step_key = any(${[...GEMINI_STEPS]}::text[])
        and status not in ('pending', 'skipped', 'reused')
      group by step_key`;
    return Object.fromEntries(rows.map((r) => [r.step_key, Number(r.n)]));
  }

  async getStep(id: number, key: StepKey): Promise<RunStepDto | null> {
    const [row] = await this.sql<StepRow[]>`select * from run_steps where run_id = ${id} and step_key = ${key}`;
    return row ? this.step(row) : null;
  }

  async getSummary(id: number): Promise<RunSummaryDto | null> {
    const row = await this.getRow(id);
    return row ? this.summary(row) : null;
  }

  /** `userId`: số = run của người đó, "legacy" = run cũ không gắn tài khoản, undefined = mọi run (admin). */
  async list(options: { limit: number; offset: number; status?: RunStatus; userId?: number | "legacy" }): Promise<RunListDto> {
    const conds = [this.sql`true`];
    if (options.status) conds.push(this.sql`r.status = ${options.status}`);
    if (options.userId === "legacy") conds.push(this.sql`r.user_id is null`);
    else if (options.userId !== undefined) conds.push(this.sql`r.user_id = ${options.userId}`);
    const where = conds.reduce((a, c) => this.sql`${a} and ${c}`);
    const rows = await this.sql<RunRow[]>`
      select r.* from runs r
      where ${where} order by r.created_at desc limit ${options.limit} offset ${options.offset}`;
    const [count] = await this.sql<{ n: string }[]>`select count(*) as n from runs r where ${where}`;
    return { items: rows.map((r) => this.summary(r)), total: Number(count?.n ?? 0) };
  }

  /** Chủ và thư mục job của run (một truy vấn nhẹ, không dựng cả chi tiết). undefined = không có run. */
  async brief(id: number): Promise<{ userId: number | null; jobId: string } | undefined> {
    const [row] = await this.sql<{ user_id: string | null; job_id: string }[]>`select user_id, job_id from runs where id = ${id}`;
    return row ? { userId: row.user_id ? Number(row.user_id) : null, jobId: row.job_id } : undefined;
  }

  async ownerOf(id: number): Promise<number | null | undefined> {
    const [row] = await this.sql<{ user_id: string | null }[]>`select user_id from runs where id = ${id}`;
    return row ? (row.user_id ? Number(row.user_id) : null) : undefined;
  }

  async listByStatus(statuses: RunStatus[]): Promise<{ id: number; status: RunStatus }[]> {
    const rows = await this.sql<{ id: string; status: RunStatus }[]>`
      select id, status from runs where status in ${this.sql(statuses)} order by id`;
    return rows.map((r) => ({ id: Number(r.id), status: r.status }));
  }

  /** Mọi run dùng thư mục job này. */
  async idsByJobId(jobId: string): Promise<number[]> {
    const rows = await this.sql<{ id: string }[]>`select id from runs where job_id = ${jobId} order by id`;
    return rows.map((r) => Number(r.id));
  }

  async markCleaned(jobId: string, at: Date): Promise<void> {
    await this.sql`update runs set cleaned_at = ${at} where job_id = ${jobId}`;
  }

  /** Run khác đang dùng chung thư mục job (để không xoá nhầm). */
  async countByJobId(jobId: string): Promise<number> {
    const [row] = await this.sql<{ n: string }[]>`select count(*) as n from runs where job_id = ${jobId}`;
    return Number(row?.n ?? 0);
  }

  async delete(id: number): Promise<void> {
    await this.sql`update runs set resumed_from = null where resumed_from = ${id}`;
    await this.sql`delete from runs where id = ${id}`;
  }

  private columns<P extends object>(patch: P, map: Record<keyof P, string>): Record<string, unknown> {
    const values: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(patch)) {
      if (value === undefined) continue;
      const column = map[key as keyof P];
      values[column] = JSON_COLUMNS.has(column) && value !== null ? this.sql.json(value as never) : value;
    }
    return values;
  }

  private summary(row: RunRow): RunSummaryDto {
    return {
      id: Number(row.id),
      status: row.status,
      probe: !!row.probe,
      sourceUrl: row.source_url,
      jobId: row.job_id ?? `run-${row.id}`,
      title: row.title,
      createdAt: row.created_at.toISOString(),
      startedAt: iso(row.started_at),
      finishedAt: iso(row.finished_at),
      durationMs: row.duration_ms,
      currentStep: row.current_step,
      failedStep: row.failed_step,
      errorCode: row.error_code,
      errorParams: row.error_params ?? null,
      errorMessage: row.error_message,
      videoCount: row.result ? row.result.videos.length : null,
      resumedFrom: row.resumed_from ? Number(row.resumed_from) : null,
      salvageStep: row.salvage_step ?? null,
      profileId: row.profile_id ? Number(row.profile_id) : null,
      cleanedAt: iso(row.cleaned_at),
      userId: row.user_id ? Number(row.user_id) : null,
      billing: this.billing(row),
    };
  }

  /** Hạn lưu video: chốt lúc run xong (xem `defaultKeepUntilSql`) hoặc admin đặt tay; null khi chưa xong. */
  static keptUntil(row: Pick<RunRow, "keep_until" | "finished_at">): Date | null {
    if (row.keep_until) return row.keep_until;
    if (!row.finished_at) return null;
    // run xong trước khi có cột hạn chốt sẵn (không còn sau migration 9): tính như không có gói
    return new Date(row.finished_at.getTime() + KEEP_DAYS_FREE * 86_400_000);
  }

  /** Hạn giữ file thành phần: lúc xong + KEEP_DAYS_PARTS, mọi tài khoản; null khi chưa xong hoặc đã dọn / xoá. */
  static partsKeptUntil(row: Pick<RunRow, "finished_at" | "cleaned_at" | "files_deleted_at">): Date | null {
    if (!row.finished_at || row.cleaned_at || row.files_deleted_at) return null;
    return new Date(row.finished_at.getTime() + KEEP_DAYS_PARTS * 86_400_000);
  }

  private billing(row: RunRow): RunBillingDto | null {
    if (!row.user_id) return null;
    return {
      keyMode: row.key_mode ?? "own",
      held: Number(row.hold_amount),
      charged: row.charged_amount === null ? null : Number(row.charged_amount),
      chargedVideos: row.charged_videos,
      freeVideos: row.charged_free_videos,
      freeVideosHeld: row.free_videos_hold,
      plannedVideos: row.planned_videos,
      refunded: Number(row.refunded_amount),
      cancelGeminiSteps: row.cancel_gemini_steps,
      cancelFree: row.cancel_free,
      keptUntil: iso(RunsRepository.keptUntil(row)),
      partsKeptUntil: iso(RunsRepository.partsKeptUntil(row)),
      filesDeletedAt: iso(row.files_deleted_at),
    };
  }

  private step(row: StepRow): RunStepDto {
    return {
      key: row.step_key,
      label: stepLabel(row.step_key),
      order: row.step_order,
      status: row.status,
      startedAt: iso(row.started_at),
      finishedAt: iso(row.finished_at),
      durationMs: row.duration_ms,
      exitCode: row.exit_code,
      stdout: row.stdout,
      errorCode: row.error_code,
      errorParams: row.error_params ?? null,
      errorMessage: row.error_message,
      progress: row.progress,
      lastLog: row.last_log,
      attempts: row.attempts ?? null,
      waitingFor: row.waiting_for ?? null,
      fromCache: row.from_cache ?? false,
    };
  }
}

export type { StepRow, RunRow };
