import { execFile } from "node:child_process";
import { randomBytes } from "node:crypto";
import { constants } from "node:fs";
import { copyFile, mkdir, rename, rm, stat } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { Inject, Injectable, Logger } from "@nestjs/common";
import { parseAwemeId, type RunContext } from "@media/shared";
import { APP_CONFIG, type AppConfig } from "../config/config.js";
import { DbService } from "../db/db.service.js";

const run = promisify(execFile);
const SAFE_ID = /^[A-Za-z0-9_-]+$/;
/** Chỉ mở link của Douyin (không để link bất kỳ khiến server gọi tới đâu đó). */
const DOUYIN_HOST = /^https:\/\/([a-z0-9-]+\.)*(douyin\.com|iesdouyin\.com)(\/|$)/i;
const RESOLVE_TIMEOUT_MS = 5000;
const RESOLVE_MAX_HOPS = 3;
const RESOLVE_CACHE_MAX = 2000;

export interface VideoRow {
  aweme_id: string;
  source_url: string | null;
  title: string | null;
  duration_s: string | null;
  file_bytes: string | null;
  stored_at: Date | null;
  first_seen_at: Date;
  last_used_at: Date | null;
}

/**
 * Kho video gốc lâu dài: `<media>/library/<awemeId>.mp4` và `.mp3`, đặt tên theo awemeId.
 *
 * - Biết awemeId của link mà video đã có trong kho: bỏ qua Apify (fetchFromLibrary). awemeId đọc thẳng từ link
 *   (douyin.com/video/<awemeId>), từ run trước cùng link, hoặc từ địa chỉ chuyển hướng của link rút gọn v.douyin.com.
 * - Không biết được: Apify trả awemeId xong mới biết; có trong kho thì bước tải chỉ chép file từ kho (copyToInput).
 * - Chưa có: tải như cũ rồi chép vào kho (store) cho các lần sau, của mọi người dùng.
 *
 * Bảng `videos` giữ thông tin của từng video (tiêu đề, thời lượng) và run nào đã dùng nó (runs.aweme_id).
 * Kho không bị dọn theo hạn lưu của run (retention chỉ xoá thư mục job).
 */
@Injectable()
export class VideoLibraryService {
  private readonly logger = new Logger(VideoLibraryService.name);
  readonly root: string;

  constructor(
    @Inject(APP_CONFIG) config: AppConfig,
    private readonly db: DbService,
  ) {
    this.root = path.join(config.mediaRoot, "library");
  }

  private get sql() {
    return this.db.sql;
  }

  files(awemeId: string): { video: string; music: string } {
    if (!SAFE_ID.test(awemeId)) throw new Error(`awemeId không hợp lệ: ${awemeId}`);
    return { video: path.join(this.root, `${awemeId}.mp4`), music: path.join(this.root, `${awemeId}.mp3`) };
  }

  /** Cả video và nhạc đều có trong kho (không tin cột stored_at: file có thể đã bị xoá tay). */
  async hasFiles(awemeId: string): Promise<boolean> {
    if (!SAFE_ID.test(awemeId)) return false;
    const { video, music } = this.files(awemeId);
    const [v, m] = await Promise.all([stat(video).catch(() => null), stat(music).catch(() => null)]);
    return !!v?.isFile() && v.size > 0 && !!m?.isFile() && m.size > 0;
  }

  async row(awemeId: string): Promise<VideoRow | null> {
    const [row] = await this.sql<VideoRow[]>`select * from videos where aweme_id = ${awemeId}`;
    return row ?? null;
  }

  /**
   * Video của một link: awemeId đọc thẳng từ link, hoặc từ một run trước có đúng link này, hoặc (link rút gọn
   * v.douyin.com/...) đọc từ địa chỉ chuyển hướng của link (resolveShortLink). null: không biết, phải hỏi Apify.
   */
  async awemeIdFor(url: string): Promise<string | null> {
    const direct = parseAwemeId(url);
    if (direct) return direct;
    const [row] = await this.sql<{ aweme_id: string }[]>`
      select aweme_id from runs where source_url = ${url.trim()} and aweme_id is not null order by id desc limit 1`;
    if (row?.aweme_id) return row.aweme_id;
    return this.resolveShortLink(url);
  }

  /** link → awemeId đã đọc được (link rút gọn không đổi đích). */
  private readonly resolved = new Map<string, string>();

  /**
   * Link rút gọn của Douyin chuyển hướng (302) sang `iesdouyin.com/share/video/<awemeId>`: chỉ đọc header Location,
   * không tải trang, không gọi Apify. Lỗi mạng, bị chặn, quá RESOLVE_TIMEOUT_MS: null (bước sau gọi Apify như cũ).
   */
  async resolveShortLink(url: string): Promise<string | null> {
    let current = url.trim();
    if (!DOUYIN_HOST.test(current)) return null;
    const cached = this.resolved.get(current);
    if (cached) return cached;
    try {
      for (let hop = 0; hop < RESOLVE_MAX_HOPS; hop++) {
        const res = await fetch(current, {
          redirect: "manual",
          signal: AbortSignal.timeout(RESOLVE_TIMEOUT_MS),
          headers: { "user-agent": "Mozilla/5.0" },
        });
        await res.body?.cancel().catch(() => undefined);
        const location = res.headers.get("location");
        if (res.status < 300 || res.status >= 400 || !location) return null;
        const next = new URL(location, current).toString();
        const id = parseAwemeId(next);
        if (id) {
          if (this.resolved.size >= RESOLVE_CACHE_MAX) this.resolved.clear();
          this.resolved.set(url.trim(), id);
          return id;
        }
        if (!DOUYIN_HOST.test(next)) return null;
        current = next;
      }
    } catch (err) {
      this.logger.warn(`Không đọc được link rút gọn ${url}: ${(err as Error).message}`);
    }
    return null;
  }

  /**
   * Bước "Lấy thông tin video" không cần Apify: biết được awemeId của link (kể cả link rút gọn) và video đã nằm trong
   * kho. null: phải gọi Apify.
   * Thông tin (tiêu đề, thời lượng) lấy từ bảng videos.
   */
  async fetchFromLibrary(sourceUrl: string): Promise<RunContext | null> {
    // link rút gọn cũng được: tra run trước cùng link, không thì đọc địa chỉ chuyển hướng
    const awemeId = await this.awemeIdFor(sourceUrl);
    if (!awemeId || !(await this.hasFiles(awemeId))) return null;
    const row = await this.row(awemeId);
    return {
      awemeId,
      title: row?.title ?? null,
      durationS: row?.duration_s === null || row?.duration_s === undefined ? null : Number(row.duration_s),
      fromLibrary: true,
    };
  }

  /** Ghi nhận video của run (sau bước "Lấy thông tin video"): thêm / cập nhật bảng videos và gắn run với video. */
  async remember(runId: number, context: RunContext, sourceUrl: string): Promise<void> {
    const id = context.awemeId;
    if (!id || !SAFE_ID.test(id)) return;
    await this.sql`
      insert into videos (aweme_id, source_url, title, duration_s, last_used_at)
      values (${id}, ${sourceUrl}, ${context.title ?? null}, ${context.durationS ?? null}, now())
      on conflict (aweme_id) do update set
        title = coalesce(excluded.title, videos.title),
        duration_s = coalesce(excluded.duration_s, videos.duration_s),
        source_url = coalesce(videos.source_url, excluded.source_url),
        last_used_at = now()`;
    await this.sql`update runs set aweme_id = ${id} where id = ${runId}`;
  }

  /** Chép video + nhạc từ kho vào thư mục input của run (tên `<awemeId>.mp4|.mp3` như bước tải). */
  async copyToInput(awemeId: string, inputDir: string): Promise<string> {
    const { video, music } = this.files(awemeId);
    await mkdir(inputDir, { recursive: true });
    const target = path.join(inputDir, `${awemeId}.mp4`);
    // FICLONE: ổ hỗ trợ copy-on-write thì không tốn thêm dung lượng, không thì chép thường
    await copyFile(video, target, constants.COPYFILE_FICLONE);
    await copyFile(music, path.join(inputDir, `${awemeId}.mp3`), constants.COPYFILE_FICLONE);
    await this.sql`update videos set last_used_at = now() where aweme_id = ${awemeId}`;
    return target;
  }

  /**
   * Đưa file vừa tải (thư mục input của run) vào kho. Chép qua file tạm rồi đổi tên: hai run cùng video tải xong cùng lúc
   * không ghi đè dở dang lên nhau. Đo thời lượng bằng ffprobe nếu Apify không trả về.
   */
  async store(awemeId: string, inputDir: string): Promise<void> {
    const { video, music } = this.files(awemeId);
    const srcVideo = path.join(inputDir, `${awemeId}.mp4`);
    const srcMusic = path.join(inputDir, `${awemeId}.mp3`);
    await mkdir(this.root, { recursive: true });
    for (const [src, dest] of [[srcVideo, video], [srcMusic, music]] as const) {
      const tmp = `${dest}.${randomBytes(4).toString("hex")}.part`;
      try {
        await copyFile(src, tmp, constants.COPYFILE_FICLONE);
        await rename(tmp, dest);
      } catch (err) {
        await rm(tmp, { force: true });
        throw err;
      }
    }
    const bytes = (await stat(video)).size + (await stat(music)).size;
    const duration = await probeDuration(video);
    // run cũ (trước khi có bảng videos) chạy tiếp tới bước tải: chưa có dòng nào, thêm luôn
    await this.sql`
      insert into videos (aweme_id, duration_s, file_bytes, stored_at, last_used_at)
      values (${awemeId}, ${duration}, ${bytes}, now(), now())
      on conflict (aweme_id) do update set stored_at = now(), file_bytes = excluded.file_bytes, last_used_at = now(),
        duration_s = coalesce(excluded.duration_s, videos.duration_s)`;
    this.logger.log(`Kho video: đã lưu ${awemeId} (${Math.round(bytes / 1024)} KB)`);
  }

  /** Admin xoá video khỏi kho (lần sau phải tải lại); thông tin và lịch sử run vẫn giữ. */
  async evict(awemeId: string): Promise<boolean> {
    if (!SAFE_ID.test(awemeId)) return false;
    const { video, music } = this.files(awemeId);
    await rm(video, { force: true });
    await rm(music, { force: true });
    const rows = await this.sql`update videos set stored_at = null, file_bytes = null where aweme_id = ${awemeId} returning aweme_id`;
    return rows.length > 0;
  }
}

/** Thời lượng (giây, 1 chữ số thập phân) theo ffprobe; null nếu không đo được. */
async function probeDuration(file: string): Promise<number | null> {
  try {
    const { stdout } = await run("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", file], { timeout: 15_000 });
    const n = Number(stdout.trim());
    return Number.isFinite(n) && n > 0 ? Math.round(n * 10) / 10 : null;
  } catch {
    return null;
  }
}
