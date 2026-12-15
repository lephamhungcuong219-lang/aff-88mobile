import path from "node:path";
import { PARAMS, type ParamValues, type RunContext, type StepKey } from "@media/shared";

export interface StepPaths {
  /** <media>/jobs/<jobId> */
  jobDir: string;
  input: string;
  output: string;
  final: string;
  /** <job>/temp/<awemeId> */
  temp: string;
}

export function jobPaths(jobsRoot: string, jobId: string, awemeId?: string): StepPaths {
  const jobDir = path.join(jobsRoot, jobId);
  const output = path.join(jobDir, "output");
  return {
    jobDir,
    input: path.join(jobDir, "input"),
    output,
    final: path.join(output, "final"),
    temp: path.join(jobDir, "temp", awemeId ?? "_"),
  };
}

export interface ScriptCommand {
  /** Tên module trong post_process/ */
  script: string;
  args: string[];
}

function need<T>(value: T | undefined | null, what: string): T {
  if (value === undefined || value === null || value === "") {
    throw new Error(`Thiếu ${what} (bước "Lấy thông tin video" chưa chạy?)`);
  }
  return value;
}

/** Cờ dòng lệnh lấy từ tham số form cho bước `step`. */
function cliFlags(step: StepKey, params: ParamValues, paths: StepPaths, context: RunContext): string[] {
  const flags: string[] = [];
  for (const def of PARAMS) {
    if (!("cli" in def.target) || def.target.cli !== step) continue;
    const value = params[def.key];
    if (value === null || value === undefined || value === "") continue;
    if (def.key === "compose_music") {
      if (value === true) flags.push("--music", path.join(paths.input, `${need(context.awemeId, "awemeId")}.mp3`));
      continue;
    }
    if (def.key === "compose_music_volume" && params.compose_music !== true) continue;
    if (def.kind === "bool") {
      if (value === true) flags.push(def.target.flag);
    } else {
      flags.push(def.target.flag, String(value));
    }
  }
  return flags;
}

/**
 * Lệnh của từng bước chạy bằng script. Đường dẫn tính thẳng từ thư mục job + awemeId
 * (thay cho việc bóc stdout của node trước như trong n8n), theo docs/PIPELINE.md.
 * `fetch_info` không phải script (gọi Apify) nên không có ở đây.
 */
export function scriptCommand(step: StepKey, paths: StepPaths, context: RunContext, params: ParamValues): ScriptCommand {
  const t = paths.temp;
  const aweme = () => need(context.awemeId, "awemeId");
  const base = ((): ScriptCommand => {
    switch (step) {
      case "make_dir":
        return { script: "make_dir", args: [paths.jobDir] };
      case "download_media":
        return {
          script: "download_media",
          // HEVC được mã hoá lại ở bước split_video (bước CPU): bước tải chỉ chờ mạng, không giữ suất CPU
          args: [aweme(), need(context.videoUrl, "videoUrl"), need(context.musicUrl, "musicUrl"), paths.input, "--defer-reencode"],
        };
      case "split_video":
        return { script: "split_video", args: [path.join(paths.input, `${aweme()}.mp4`), path.join(t, "sources")] };
      case "compress_clips":
        return { script: "compress_clips", args: [path.join(t, "sources"), path.join(t, "compressed")] };
      case "gemini_reorder":
        return {
          script: "gemini_reorder",
          args: [path.join(t, "scenelog.json"), path.join(t, "compressed"), path.join(t, "reorder.json")],
        };
      case "remove_captions":
        return { script: "remove_captions", args: [path.join(t, "sources"), path.join(t, "clean")] };
      case "render_videos":
        return {
          script: "render_videos",
          args: [
            path.join(t, "reorder.json"), path.join(t, "sources"), paths.output,
            "--proxy-dir", path.join(t, "proxy"),
            "--proxy-clips", path.join(t, "sources"),
            "--prefix", `${aweme()}_`,
          ],
        };
      case "gemini_voiceover":
        return { script: "gemini_voiceover", args: [path.join(t, "reorder.json"), path.join(t, "proxy")] };
      case "gemini_tts":
        return { script: "gemini_tts", args: [path.join(t, "voiceover.json"), path.join(t, "voice")] };
      case "compose_videos":
        return {
          script: "compose_videos",
          args: [path.join(t, "tts.json"), paths.output, paths.final, "--prefix", `${aweme()}_`],
        };
      case "fetch_info":
        throw new Error("fetch_info không phải script");
    }
  })();
  return { ...base, args: [...base.args, ...cliFlags(step, params, paths, context)] };
}

/** Biến môi trường lấy từ tham số form (ghi đè .env cho riêng process của run này). */
export function paramEnv(params: ParamValues): Record<string, string> {
  const env: Record<string, string> = {};
  for (const def of PARAMS) {
    if (!("env" in def.target)) continue;
    const value = params[def.key];
    env[def.target.env] = value === null || value === undefined ? "" : typeof value === "boolean" ? (value ? "1" : "0") : String(value);
  }
  return env;
}
