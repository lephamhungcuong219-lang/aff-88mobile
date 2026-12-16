import { spawn } from "node:child_process";
import { createWriteStream, type WriteStream } from "node:fs";
import { createInterface } from "node:readline";
import type { ErrorParams, GeminiTokens, StepProgress } from "@media/shared";

export interface ProcessResult {
  exitCode: number | null;
  stdout: string;
  /** Mã lỗi `E_*` của post_process (post_process/errors.py: dòng `error:E_CODE {...}`, hoặc `[script] E_CODE: nội dung`). */
  errorCode: string | null;
  /** Tham số JSON của dòng `error:` (tên file, số video...) để giao diện điền vào mô tả lỗi. */
  errorParams: ErrorParams | null;
  /** Nội dung tiếng Anh cho log (không hiện làm mô tả lỗi). */
  errorMessage: string | null;
  /** Dòng `salvage:{"good":2,"total":4}` (post_process/continuation.py): số video đạt có thể giữ khi bước lỗi. */
  salvage: { good: number; total: number } | null;
  cancelled: boolean;
}

export interface RunProcessOptions {
  command: string;
  args: string[];
  cwd: string;
  env: NodeJS.ProcessEnv;
  logFile: string;
  signal: AbortSignal;
  onLine: (line: string, stream: "stdout" | "stderr") => void;
  onProgress: (progress: StepProgress) => void;
  /** Mỗi lần gọi Gemini có câu trả lời (dòng `gemini_usage:` của post_process/gemini_usage.py). */
  onUsage?: (usage: GeminiUsageLine) => void;
}

export interface GeminiUsageLine extends GeminiTokens {
  model: string;
}

/**
 * Tiến độ trong stderr (post_process/progress.py): `progress:12/47 Che caption cảnh 12`,
 * hoặc `progress:- Đang dò cảnh` cho giai đoạn chưa đếm được (chỉ có ghi chú).
 */
const PROGRESS_LINE = /^progress:(?:(\d+)\/(\d+)|-)(?:\s+(.*))?$/;
const ERROR_LINE = /\] (E_[A-Z_]+):\s*(.*)$/;
/** post_process/errors.py: `error:E_MISSING_FILE {"file": "tts.json"}` (tham số JSON có thể không có). */
const ERROR_DATA = /^error:(E_[A-Z_]+)(?:\s+(\{.*\}))?$/;
/** post_process/continuation.py: `salvage:{"good": 2, "total": 4}`. */
const SALVAGE_LINE = /^salvage:(\{.*\})$/;
/** post_process/gemini_usage.py: `gemini_usage:{"model": "...", "input": 1, "cached": 0, "output": 2, "thoughts": 0}`. */
const USAGE_LINE = /^gemini_usage:(\{.*\})$/;
const TAIL_LINES = 20;

/**
 * Chạy một script post_process và theo dõi output theo từng dòng.
 * stdout là kết quả (`dir:`, `json:`...), stderr là nhật ký + lý do lỗi; mọi dòng được ghi vào logFile.
 */
export function runProcess(options: RunProcessOptions): Promise<ProcessResult> {
  return new Promise((resolve) => {
    const log: WriteStream = createWriteStream(options.logFile, { flags: "a" });
    log.write(`$ ${options.command} ${options.args.map(quote).join(" ")}\n`);

    const stdout: string[] = [];
    const tail: string[] = [];
    let errorCode: string | null = null;
    let errorParams: ErrorParams | null = null;
    let errorMessage: string | null = null;
    let salvage: ProcessResult["salvage"] = null;
    let cancelled = false;
    let settled = false;

    const child = spawn(options.command, options.args, {
      cwd: options.cwd,
      env: options.env,
      windowsHide: true,
      stdio: ["ignore", "pipe", "pipe"],
    });

    const onAbort = () => {
      cancelled = true;
      child.kill("SIGTERM");
      setTimeout(() => child.exitCode === null && child.kill("SIGKILL"), 5000).unref();
    };
    if (options.signal.aborted) onAbort();
    else options.signal.addEventListener("abort", onAbort, { once: true });

    const watch = (stream: NodeJS.ReadableStream, name: "stdout" | "stderr") => {
      const rl = createInterface({ input: stream, crlfDelay: Infinity });
      rl.on("line", (raw) => {
        const line = raw.replace(/\s+$/, "");
        log.write(name === "stdout" ? `[out] ${line}\n` : `${line}\n`);
        if (name === "stdout") {
          stdout.push(line);
        } else {
          const progress = PROGRESS_LINE.exec(line);
          if (progress) {
            options.onProgress({
              current: Number(progress[1] ?? 0),
              total: Number(progress[2] ?? 0),
              text: progress[3]?.trim() || null,
            });
            return;
          }
          const usage = USAGE_LINE.exec(line);
          if (usage) {
            const u = parseUsage(usage[1]!);
            if (u) options.onUsage?.(u);
            return;
          }
          const kept = SALVAGE_LINE.exec(line);
          if (kept) {
            const p = parseParams(kept[1]);
            if (p && typeof p.good === "number" && typeof p.total === "number") salvage = { good: p.good, total: p.total };
            return;
          }
          const data = ERROR_DATA.exec(line);
          if (data) {
            // lỗi đầu tiên là lỗi chính (vd. gemini_tts báo từng video hỏng rồi mới dừng)
            if (!errorCode) {
              errorCode = data[1]!;
              errorParams = parseParams(data[2]);
            }
            return;
          }
          const error = ERROR_LINE.exec(line);
          if (error && !errorMessage && (!errorCode || errorCode === error[1])) {
            errorCode ??= error[1]!;
            errorMessage = error[2] || null;
          }
          if (line) {
            tail.push(line);
            if (tail.length > TAIL_LINES) tail.shift();
          }
        }
        if (line) options.onLine(line, name);
      });
      return new Promise<void>((done) => rl.once("close", done));
    };
    const streams = Promise.all([watch(child.stdout!, "stdout"), watch(child.stderr!, "stderr")]);

    const finish = (exitCode: number | null, spawnError?: Error) => {
      if (settled) return;
      settled = true;
      options.signal.removeEventListener("abort", onAbort);
      if (spawnError) {
        errorCode = "E_SPAWN";
        errorMessage = `Không chạy được ${options.command}: ${spawnError.message}`;
        log.write(`${errorMessage}\n`);
      }
      log.write(`# exit ${exitCode ?? "-"}${cancelled ? " (đã huỷ)" : ""}\n`);
      log.end();
      if (exitCode !== 0 && !errorMessage) errorMessage = tail.at(-1) ?? null;
      resolve({ exitCode, stdout: stdout.join("\n").trim(), errorCode, errorParams, errorMessage, salvage, cancelled });
    };

    child.once("error", (err) => finish(null, err));
    child.once("close", (code) => {
      // đợi đọc hết các dòng cuối rồi mới kết thúc
      void streams.then(() => finish(code));
    });
  });
}

function quote(arg: string): string {
  return /^[\w@%+=:,./\\-]+$/.test(arg) ? arg : `"${arg.replace(/"/g, '\\"')}"`;
}

/** Tham số của dòng `error:`: chỉ giữ giá trị đơn giản (chuỗi ngắn, số, bool). */
function parseParams(raw: string | undefined): ErrorParams | null {
  if (!raw) return null;
  try {
    const value: unknown = JSON.parse(raw);
    if (!value || typeof value !== "object" || Array.isArray(value)) return null;
    const out: ErrorParams = {};
    for (const [k, v] of Object.entries(value)) {
      if (typeof v === "number" || typeof v === "boolean") out[k] = v;
      else if (typeof v === "string") out[k] = v.slice(0, 200);
    }
    return Object.keys(out).length ? out : null;
  } catch {
    return null;
  }
}

/** Dòng `gemini_usage:`: model (chuỗi) và số token (số nguyên không âm; thiếu thì 0). */
export function parseUsage(raw: string): GeminiUsageLine | null {
  try {
    const v: unknown = JSON.parse(raw);
    if (!v || typeof v !== "object" || Array.isArray(v)) return null;
    const o = v as Record<string, unknown>;
    if (typeof o.model !== "string" || !o.model.trim()) return null;
    const n = (x: unknown) => (typeof x === "number" && Number.isInteger(x) && x > 0 ? x : 0);
    return { model: o.model.trim().slice(0, 100), input: n(o.input), cached: n(o.cached), output: n(o.output), thoughts: n(o.thoughts) };
  } catch {
    return null;
  }
}
