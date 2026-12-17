import { createHash, randomBytes } from "node:crypto";
import { constants } from "node:fs";
import { cp, mkdir, readdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { Inject, Injectable, Logger } from "@nestjs/common";
import { PARAMS, type CacheableStep, type ParamValues } from "@media/shared";
import { APP_CONFIG, type AppConfig } from "../config/config.js";
import { DbService } from "../db/db.service.js";

const SAFE_ID = /^[A-Za-z0-9_-]+$/;

/** File / thư mục (trong `<job>/temp/<awemeId>/`) mà mỗi bước tạo ra, theo docs/PIPELINE.md. */
const STEP_FILES: Record<CacheableStep, string[]> = {
  split_video: ["sources", "scenelog.csv", "scenelog.json", "jump_cuts.json", "runlog.txt", "stats.json"],
  compress_clips: ["compressed"],
  remove_captions: ["clean"],
};
/** Phải có cái này thì bước mới coi là có kết quả để lưu (bước giả trong test không ghi file: không lưu). */
const REQUIRED: Record<CacheableStep, string> = {
  split_video: "scenelog.json",
  compress_clips: "compressed",
  remove_captions: path.join("clean", "captions.json"),
};
/** Script (post_process/*.py) quyết định kết quả của bước: sửa script là ra biến thể mới, kết quả cũ không dùng nữa. */
const SCRIPTS: Record<CacheableStep, string[]> = {
  split_video: ["split_video", "scene_cuts", "jump_cuts", "job_stats", "encoding", "errors", "progress"],
  compress_clips: ["compress_clips", "encoding", "errors", "fonts"],
  remove_captions: ["remove_captions", "encoding", "errors", "progress"],
};
/** Bước dùng kết quả của bước trước nó: biến thể của bước trước nằm trong biến thể của bước này. */
const UPSTREAM: Partial<Record<CacheableStep, CacheableStep>> = { compress_clips: "split_video", remove_captions: "split_video" };
/** Tham số form có ảnh hưởng (ngoài cờ dòng lệnh của chính bước): biến môi trường mà script của bước đọc. */
const ENV_GROUPS: Partial<Record<CacheableStep, string>> = { split_video: "scenes" };
const TEMP = "{temp}";

/**
 * Kho kết quả các bước cố định (CACHEABLE_STEPS: cắt cảnh, nén cảnh, dò caption), dùng chung cho mọi người dùng, như kho
 * video gốc (library.service.ts): `<media>/library/steps/<awemeId>/<bước>/<biến thể>/`.
 *
 * Biến thể = hash của tham số ảnh hưởng tới bước + nội dung các script của bước (+ biến thể của bước trước nó). Cùng
 * video + cùng biến thể luôn cho cùng kết quả (chỉ ffmpeg / OpenCV, không gọi AI), nên lần chạy sau lấy kết quả từ kho,
 * không chạy lại, không phải chờ suất CPU. Bước phụ thuộc câu trả lời của Gemini không bao giờ vào kho.
 */
@Injectable()
export class StepCacheService {
  private readonly logger = new Logger(StepCacheService.name);
  readonly root: string;

  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly db: DbService,
  ) {
    this.root = path.join(config.mediaRoot, "library", "steps");
  }

  /** Biến thể kết quả của bước `step` với tham số `params`. */
  async variant(step: CacheableStep, params: ParamValues): Promise<string> {
    const hash = createHash("sha256");
    const up = UPSTREAM[step];
    if (up) hash.update(`up:${await this.variant(up, params)}\n`);
    for (const def of PARAMS) {
      const cli = "cli" in def.target && def.target.cli === step;
      const env = "env" in def.target && def.group === ENV_GROUPS[step];
      if (!cli && !env) continue;
      const v = params[def.key];
      hash.update(`p:${def.key}=${v === null || v === undefined ? "" : String(v)}\n`);
    }
    for (const name of SCRIPTS[step]) {
      const file = path.join(this.config.postProcessRoot, "post_process", `${name}.py`);
      const body = await readFile(file).catch(() => null);
      hash.update(`s:${name}:${body ? createHash("sha256").update(body).digest("hex") : "-"}\n`);
    }
    return hash.digest("hex").slice(0, 24);
  }

  private dir(awemeId: string, step: CacheableStep, variant: string): string {
    if (!SAFE_ID.test(awemeId)) throw new Error(`awemeId không hợp lệ: ${awemeId}`);
    return path.join(this.root, awemeId, step, variant);
  }

  /**
   * Chép kết quả có sẵn của bước vào thư mục temp của run. Trả về stdout của bước (đường dẫn đổi sang thư mục của run),
   * null: kho chưa có.
   */
  async restore(awemeId: string, step: CacheableStep, variant: string, temp: string): Promise<string | null> {
    const dir = this.dir(awemeId, step, variant);
    const meta = await readFile(path.join(dir, "meta.json"), "utf8").then((s) => JSON.parse(s) as { stdout: string; files: string[] }, () => null);
    if (!meta) return null;
    await mkdir(temp, { recursive: true });
    for (const name of meta.files) {
      const target = path.join(temp, name);
      await rm(target, { recursive: true, force: true });
      // FICLONE: ổ hỗ trợ copy-on-write thì không tốn thêm dung lượng
      await cp(path.join(dir, name), target, { recursive: true, mode: constants.COPYFILE_FICLONE });
    }
    await this.db.sql`
      update step_cache set hits = hits + 1, last_used_at = now()
      where aweme_id = ${awemeId} and step_key = ${step} and variant = ${variant}`;
    return meta.stdout.split(TEMP).join(temp);
  }

  /**
   * Lưu kết quả bước vừa chạy xong vào kho. Chép vào thư mục tạm rồi đổi tên: hai run cùng lưu một lúc không ghi đè dở
   * dang. "stored": kết quả của run này giờ là bản trong kho; "exists": kho đã có từ trước (không đổi); "skipped": bước
   * không có kết quả để lưu.
   */
  async store(
    runId: number,
    awemeId: string,
    step: CacheableStep,
    variant: string,
    temp: string,
    stdout: string | null,
  ): Promise<"stored" | "exists" | "skipped"> {
    if (!(await stat(path.join(temp, REQUIRED[step])).catch(() => null))) return "skipped";
    const dir = this.dir(awemeId, step, variant);
    if (await stat(path.join(dir, "meta.json")).catch(() => null)) return "exists";
    const part = `${dir}.${randomBytes(4).toString("hex")}.part`;
    try {
      await mkdir(part, { recursive: true });
      const files: string[] = [];
      let bytes = 0;
      for (const name of STEP_FILES[step]) {
        const src = path.join(temp, name);
        if (!(await stat(src).catch(() => null))) continue;
        await cp(src, path.join(part, name), { recursive: true, mode: constants.COPYFILE_FICLONE });
        bytes += await sizeOf(src);
        files.push(name);
      }
      await writeFile(path.join(part, "meta.json"), JSON.stringify({ stdout: (stdout ?? "").split(temp).join(TEMP), files, runId }));
      try {
        await rename(part, dir);
      } catch (err) {
        // run khác vừa lưu cùng biến thể
        if (await stat(path.join(dir, "meta.json")).catch(() => null)) {
          await rm(part, { recursive: true, force: true });
          return "exists";
        }
        throw err;
      }
      await this.db.sql`
        insert into step_cache (aweme_id, step_key, variant, bytes, source_run)
        values (${awemeId}, ${step}, ${variant}, ${bytes}, ${runId})
        on conflict do nothing`.catch((err: Error) => this.logger.warn(`Không ghi được step_cache ${awemeId}/${step}: ${err.message}`));
      this.logger.log(`Kho bước: đã lưu ${step} của ${awemeId} (${Math.round(bytes / 1024)} KB, run ${runId})`);
      return "stored";
    } catch (err) {
      await rm(part, { recursive: true, force: true });
      throw err;
    }
  }

  /** Xoá mọi kết quả bước đã lưu của một video (admin xoá video khỏi kho). */
  async evict(awemeId: string): Promise<void> {
    if (!SAFE_ID.test(awemeId)) return;
    await rm(path.join(this.root, awemeId), { recursive: true, force: true });
    await this.db.sql`delete from step_cache where aweme_id = ${awemeId}`;
  }
}

async function sizeOf(p: string): Promise<number> {
  const s = await stat(p).catch(() => null);
  if (!s) return 0;
  if (!s.isDirectory()) return s.size;
  let total = 0;
  for (const name of await readdir(p)) total += await sizeOf(path.join(p, name));
  return total;
}
