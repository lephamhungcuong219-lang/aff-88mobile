/**
 * Tham số người dùng chỉnh trên form trước khi chạy.
 *
 * - `env`: biến môi trường API đặt cho script Python ở mỗi run (giá trị lấy từ form, không đọc từ .env).
 * - `cli`: cờ dòng lệnh của một bước.
 * - `fallback`: giá trị mặc định của form.
 *
 * File này không import gì từ Node hay DOM: dùng được ở cả apps/api và apps/web.
 */
import { RETRY_LIMITS } from "./retry.js";
import type { StepKey } from "./steps.js";

export type ParamValue = string | number | boolean | null;
export type ParamValues = Record<string, ParamValue>;

export type ParamGroup = "basic" | "reuse" | "coherence" | "source" | "scenes" | "voice" | "output" | "gemini";

export const PARAM_GROUPS: { key: ParamGroup; label: string; advanced: boolean }[] = [
  { key: "basic", label: "Cơ bản", advanced: false },
  { key: "voice", label: "Giọng đọc", advanced: false },
  { key: "reuse", label: "Chống trùng giữa các video", advanced: true },
  { key: "source", label: "Chống trùng với video gốc", advanced: true },
  { key: "coherence", label: "Mạch lạc nội dung", advanced: true },
  { key: "scenes", label: "Cắt cảnh", advanced: true },
  { key: "output", label: "Video đầu ra", advanced: true },
  { key: "gemini", label: "Gemini", advanced: true },
];

interface BaseParam {
  key: string;
  label: string;
  help: string;
  group: ParamGroup;
  /** Cho phép để trống (script tự dùng mặc định / tự quyết). */
  optional?: boolean;
  /**
   * Chỉ tài khoản Dev thấy và chỉnh (để kiểm thử). Tài khoản thường: API luôn dùng `fallback`, giao diện không hiện.
   */
  devOnly?: boolean;
  target: { env: string } | { cli: StepKey; flag: string };
}

export interface NumberParam extends BaseParam {
  kind: "int" | "number";
  min: number;
  max: number;
  step?: number;
  unit?: string;
  /** Giá trị mặc định của form. */
  fallback: number | null;
}

export interface BoolParam extends BaseParam {
  kind: "bool";
  fallback: boolean;
}

export interface EnumParam extends BaseParam {
  kind: "enum";
  options: { value: string; label: string }[];
  fallback: string;
}

export interface TextParam extends BaseParam {
  kind: "text";
  maxLength: number;
  fallback: string;
}

export type ParamDef = NumberParam | BoolParam | EnumParam | TextParam;

const ACCENT_SOUTH = "Use a natural Southern Vietnamese accent (Saigon / Ho Chi Minh City).";
const ACCENT_NORTH = "Use a natural Northern Vietnamese accent (Hanoi).";
const ACCENT_CENTRAL = "Use a natural Central Vietnamese accent (Hue).";
const ACCENT_MEKONG = "Use a natural Mekong Delta (Southwestern Vietnamese) accent, as spoken in Can Tho.";

export const PARAMS: ParamDef[] = [
  // ----- Cơ bản -----
  {
    key: "REORDER_TARGET_VIDEOS", kind: "int", group: "basic", target: { env: "REORDER_TARGET_VIDEOS" },
    label: "Số video tối đa", min: 0, max: 10, fallback: 4,
    help: "Số video đầu ra tối đa từ video gốc. 0 = Gemini tự quyết theo nội dung. Video gốc ngắn thì nên để ít hơn để các video không trùng nhau.",
  },
  {
    key: "REORDER_MIN_VIDEOS", kind: "int", group: "basic", target: { env: "REORDER_MIN_VIDEOS" },
    label: "Số video tối thiểu", min: 0, max: 10, fallback: 3,
    help: "Thiếu góc nội dung thì Gemini được làm ít hơn số tối đa, nhưng không dưới số này. 0 = đúng bằng số tối đa.",
  },
  {
    key: "TARGET_VIDEO_S", kind: "number", group: "basic", target: { env: "TARGET_VIDEO_S" },
    label: "Thời lượng mục tiêu", unit: "giây", min: 0, max: 600, step: 1, fallback: 20,
    help: "Độ dài Gemini nhắm tới cho mỗi video. 0 = dài bằng video gốc (khi đó không dùng tối thiểu / tối đa bên dưới).",
  },
  {
    key: "TARGET_VIDEO_MIN_S", kind: "number", group: "basic", target: { env: "TARGET_VIDEO_MIN_S" },
    label: "Thời lượng tối thiểu", unit: "giây", min: 1, max: 600, step: 1, fallback: 15,
    help: "Video ngắn hơn mức này thì kế hoạch bị trả lại cho Gemini sửa.",
  },
  {
    key: "TARGET_VIDEO_MAX_S", kind: "number", group: "basic", target: { env: "TARGET_VIDEO_MAX_S" },
    label: "Thời lượng tối đa", unit: "giây", min: 1, max: 600, step: 1, fallback: 25,
    help: "Video dài hơn mức này thì kế hoạch bị trả lại cho Gemini sửa.",
  },
  {
    key: "REORDER_USE_ALL_SCENES", kind: "bool", group: "basic", target: { env: "REORDER_USE_ALL_SCENES" },
    label: "Dùng hết mọi cảnh", fallback: true,
    help: "Bật: AI cố gắng đưa mọi cảnh vào ít nhất một video, nhưng được bỏ vài cảnh nếu cần để giữ các quy tắc khác. Tắt: chỉ chọn cảnh hay và hợp góc nội dung.",
  },

  // ----- Giọng đọc -----
  {
    key: "GEMINI_TTS_VOICES", kind: "text", group: "voice", target: { env: "GEMINI_TTS_VOICES" },
    label: "Giọng đọc", maxLength: 200, fallback: "Puck",
    help: "Tên giọng Gemini, nhiều giọng thì cách nhau bằng dấu phẩy (mỗi video một giọng, xoay vòng). Ví dụ: Puck,Laomedeia,Sadachbia,Fenrir.",
  },
  {
    key: "GEMINI_TTS_ACCENT", kind: "enum", group: "voice", target: { env: "GEMINI_TTS_ACCENT" },
    label: "Giọng vùng miền", fallback: ACCENT_SOUTH,
    options: [
      { value: ACCENT_SOUTH, label: "Miền Nam (Sài Gòn)" },
      { value: ACCENT_NORTH, label: "Miền Bắc (Hà Nội)" },
      { value: ACCENT_CENTRAL, label: "Miền Trung (Huế)" },
      { value: ACCENT_MEKONG, label: "Miền Tây (Cần Thơ)" },
      { value: "", label: "Không yêu cầu" },
    ],
    help: "Câu hướng dẫn giọng vùng miền thêm vào phong cách đọc.",
  },
  {
    key: "voiceover_rate", kind: "number", group: "voice", target: { cli: "gemini_voiceover", flag: "--rate" },
    label: "Tốc độ đọc (âm tiết/giây)", min: 3, max: 6, step: 0.1, fallback: 4.4,
    help: "Dùng để ước lượng lời thoại dài bao nhiêu cho vừa video. Cao hơn = lời thoại dài hơn.",
  },
  {
    key: "tts_max_speedup", kind: "number", group: "voice", target: { cli: "gemini_tts", flag: "--max-speedup" },
    label: "Tăng tốc tối đa", min: 1, max: 1.5, step: 0.01, fallback: 1.15,
    help: "Giọng đọc dài hơn video thì được tăng tốc tới mức này để vừa.",
  },

  // ----- Chống trùng giữa các video -----
  {
    key: "REORDER_MAX_SCENE_USES", kind: "int", group: "reuse", target: { env: "REORDER_MAX_SCENE_USES" },
    label: "Một cảnh dùng tối đa trong", unit: "video", min: 0, max: 10, fallback: 0,
    help: "Một cảnh được xuất hiện trong tối đa bao nhiêu video. 0 = mọi video đầu ra. Không áp dụng khi thời lượng = 0.",
  },
  {
    key: "REORDER_MAX_SHARED_PERCENT", kind: "number", group: "reuse", target: { env: "REORDER_MAX_SHARED_PERCENT" },
    label: "Hai video dùng chung tối đa", unit: "%", min: 0, max: 100, step: 1, fallback: 100,
    help: "Tính trên số cảnh của video ngắn hơn. 100 = không giới hạn.",
  },
  {
    key: "REORDER_MAX_SHARED_RUN_S", kind: "number", group: "reuse", target: { env: "REORDER_MAX_SHARED_RUN_S" },
    label: "Đoạn trùng dài tối đa", unit: "giây", min: 0, max: 60, step: 0.1, fallback: 3,
    help: "Các cảnh liên tiếp giống nhau, cùng thứ tự giữa hai video. 0 = không giới hạn.",
  },

  // ----- Chống trùng với video gốc -----
  {
    key: "REORDER_SOURCE_RUN_TARGET_S", kind: "number", group: "source", target: { env: "REORDER_SOURCE_RUN_TARGET_S" },
    label: "Đoạn giống video gốc: mục tiêu", unit: "giây", min: 0, max: 60, step: 0.1, fallback: 2.7,
    help: "Các cảnh có số liền nhau (1, 2, 3...) đặt cạnh nhau: mức Gemini được yêu cầu nhắm tới.",
  },
  {
    key: "REORDER_SOURCE_RUN_MAX_S", kind: "number", group: "source", target: { env: "REORDER_SOURCE_RUN_MAX_S" },
    label: "Đoạn giống video gốc: tối đa", unit: "giây", min: 0, max: 60, step: 0.1, fallback: 3,
    help: "Quá mức này thì kế hoạch bị trả lại cho Gemini sửa. 0 = không giới hạn.",
  },
  {
    key: "REORDER_AVOID_JUMP_CUTS", kind: "bool", group: "source", target: { env: "REORDER_AVOID_JUMP_CUTS" },
    label: "Tránh nối hai cảnh gây giật hình", fallback: true,
    help: "Không nối thẳng hai cảnh cùng góc quay, hình gần như giống nhau.",
  },
  {
    key: "REORDER_ONE_BLOCK_PER_SHOT", kind: "bool", group: "source", target: { env: "REORDER_ONE_BLOCK_PER_SHOT" },
    label: "Mỗi cảnh quay dài chỉ dùng một khối trong một video", fallback: true,
    help: "Các phần của một cảnh quay dài bị chia nhỏ phải đứng liền nhau, đúng thứ tự, không rải khắp video.",
  },

  // ----- Mạch lạc -----
  {
    key: "REORDER_MAX_SWITCH_PERCENT", kind: "number", group: "coherence", target: { env: "REORDER_MAX_SWITCH_PERCENT" },
    label: "Số chỗ đổi chủ đề tối đa", unit: "%", min: 0, max: 100, step: 1, fallback: 45,
    help: "Trong một video, bao nhiêu % chỗ nối được đổi chủ đề. 100 = không giới hạn.",
  },
  {
    key: "REORDER_KEEP_TOPICS_TOGETHER", kind: "bool", group: "coherence", target: { env: "REORDER_KEEP_TOPICS_TOGETHER" },
    label: "Giữ các chủ đề liền nhau", fallback: true,
    help: "Đã rời một chủ đề thì không quay lại trong cùng video (trừ cụm mở đầu/kết ngắn).",
  },

  // ----- Cắt cảnh -----
  {
    key: "SCENE_MAX_S", kind: "number", group: "scenes", target: { env: "SCENE_MAX_S" },
    label: "Cảnh dài hơn thì chia", unit: "giây", min: 0, max: 60, step: 0.05, fallback: 3,
    help: "Một cảnh quay liền dài hơn mức này được chia đều thành nhiều phần. 0 = không chia.",
  },
  {
    key: "SCENE_PART_S", kind: "number", group: "scenes", target: { env: "SCENE_PART_S" },
    label: "Mỗi phần dài tối đa", unit: "giây", min: 0.5, max: 30, step: 0.05, fallback: 1.5,
    help: "Nên giữ 2 × số này ≤ mức tối đa của đoạn giống video gốc để Gemini còn ghép liền hai phần.",
  },
  {
    key: "SCENE_TRIM_S", kind: "number", group: "scenes", target: { env: "SCENE_TRIM_S" },
    label: "Được bỏ cuối cảnh tối đa", unit: "giây", min: 0, max: 5, step: 0.05, fallback: 0.3,
    help: "Bỏ bớt vài phần giây cuối cảnh nếu nhờ vậy khỏi phải chia thêm một phần.",
  },

  // ----- Video đầu ra -----
  {
    key: "compose_music", kind: "bool", group: "output", target: { cli: "compose_videos", flag: "--music" },
    label: "Thêm nhạc nền", fallback: false,
    help: "Dùng nhạc tải kèm video gốc, lặp lại và nhỏ dần ở cuối.",
  },
  {
    key: "compose_music_volume", kind: "number", group: "output", target: { cli: "compose_videos", flag: "--music-volume" },
    label: "Âm lượng nhạc nền", min: 0, max: 1, step: 0.01, fallback: 0.12,
    help: "Chỉ dùng khi bật nhạc nền.",
  },
  {
    key: "compose_original_volume", kind: "number", group: "output", target: { cli: "compose_videos", flag: "--original-volume" },
    label: "Giữ âm thanh gốc", min: 0, max: 1, step: 0.01, fallback: 0,
    help: "Âm lượng âm thanh gốc của video. 0 = tắt.",
  },
  {
    key: "compose_tint", kind: "enum", group: "output", target: { cli: "compose_videos", flag: "--tint" },
    label: "Màu tấm kính phụ đề", fallback: "dark",
    options: [
      { value: "dark", label: "Tối (chữ trắng dễ đọc nhất)" },
      { value: "light", label: "Sáng" },
    ],
    help: "Tấm kính che caption tiếng Trung và làm nền cho phụ đề tiếng Việt.",
  },
  {
    key: "compose_no_subtitles", kind: "bool", group: "output", target: { cli: "compose_videos", flag: "--no-subtitles" },
    label: "Không có phụ đề", fallback: false,
    help: "Chỉ thay âm thanh, không vẽ phụ đề.",
  },

  // ----- Gemini -----
  {
    key: "AI_AUTO_RETRY", kind: "bool", group: "gemini", target: { env: "AI_AUTO_RETRY" },
    // app đọc công tắc này (pipeline.service.ts), script bỏ qua; giới hạn ở retry.ts (VIP sau này được nới)
    label: "Tự chạy lại khi AI trả lời sai", fallback: true,
    help: `Mỗi lần chạy một bước AI (lên kế hoạch video, viết lời thoại, đọc lời thoại) chỉ gọi Gemini 1 lần. Kết quả sai quy tắc thì bật: app tự chạy lại bước đó, gửi lại lỗi để Gemini sửa tiếp trên kết quả trước; tắt: bước dừng lại, bạn xem lỗi rồi tự bấm "Chạy tiếp". Mỗi bước AI chạy tối đa ${RETRY_LIMITS.maxStepRuns} lần cho một link (tính cả lần đầu và các lần tự chạy lại), sau đó phải chạy lại link với cấu hình khác.`,
  },
  {
    key: "REORDER_THINKING_LEVEL", kind: "enum", group: "gemini", target: { env: "REORDER_THINKING_LEVEL" }, devOnly: true,
    label: "Mức suy nghĩ của Gemini (bước Nấu các cảnh)", fallback: "medium",
    options: [
      { value: "low", label: "Thấp (low)" },
      { value: "medium", label: "Vừa (medium, mặc định)" },
      { value: "high", label: "Cao (high)" },
    ],
    help: "Chỉ tài khoản Dev. Mức cao cho Gemini nghĩ sâu hơn trước khi lên kế hoạch: tốn token suy nghĩ hơn, mong là ít phải chạy lại hơn.",
  },
];

export function findParam(key: string): ParamDef | undefined {
  return PARAMS.find((p) => p.key === key);
}

export interface ParamIssue {
  key: string;
  message: string;
}

/**
 * Kiểm tra và chuẩn hoá giá trị từ form. Tham số không gửi lên thì lấy theo `defaults`.
 * Trả về giá trị đã chuẩn hoá và danh sách lỗi (rỗng = hợp lệ).
 */
export function validateParams(
  input: unknown,
  defaults: ParamValues,
  opts: { dev?: boolean } = {},
): { values: ParamValues; issues: ParamIssue[] } {
  const source = { ...((input && typeof input === "object" ? input : {}) as Record<string, unknown>) };
  // tham số chỉ cho Dev: tài khoản thường gửi lên (hoặc chạy lại run cũ của lúc còn là Dev) đều về mặc định
  if (!opts.dev) for (const def of PARAMS) if (def.devOnly) delete source[def.key];
  const values: ParamValues = {};
  const issues: ParamIssue[] = [];

  for (const def of PARAMS) {
    let raw = def.key in source ? source[def.key] : defaults[def.key];
    // run cũ: số video để trống (null) = nay là 0
    if (raw === null && (def.key === "REORDER_TARGET_VIDEOS" || def.key === "REORDER_MIN_VIDEOS")) raw = 0;
    // run cũ chưa có tối thiểu / tối đa: tính như script cũ, mục tiêu ± 5 giây
    if ((def.key === "TARGET_VIDEO_MIN_S" || def.key === "TARGET_VIDEO_MAX_S") && !(def.key in source) && "TARGET_VIDEO_S" in source) {
      const derived = lengthRange(source.TARGET_VIDEO_S);
      if (derived) raw = def.key === "TARGET_VIDEO_MIN_S" ? derived.min : derived.max;
    }
    const result = normalize(def, raw);
    if (typeof result === "string" && result.startsWith("!")) {
      issues.push({ key: def.key, message: result.slice(1) });
      values[def.key] = defaults[def.key] ?? def.fallback;
    } else {
      values[def.key] = result;
    }
  }

  const num = (k: string) => (typeof values[k] === "number" ? (values[k] as number) : null);
  const target = num("REORDER_TARGET_VIDEOS");
  const min = num("REORDER_MIN_VIDEOS");
  // giống gemini_reorder.min_video_count: tối thiểu lớn hơn tối đa thì lấy bằng tối đa
  if (target !== null && min !== null && min > target) values.REORDER_MIN_VIDEOS = target;
  // giống gemini_reorder.video_length: tối thiểu <= mục tiêu <= tối đa (mục tiêu 0 = bằng video gốc, bỏ qua)
  const tv = num("TARGET_VIDEO_S");
  const tvMin = num("TARGET_VIDEO_MIN_S");
  const tvMax = num("TARGET_VIDEO_MAX_S");
  if (tv !== null && tv !== 0) {
    if (tvMin !== null && tvMin > tv) {
      issues.push({ key: "TARGET_VIDEO_MIN_S", message: "Thời lượng tối thiểu không được lớn hơn thời lượng mục tiêu." });
    }
    if (tvMax !== null && tvMax < tv) {
      issues.push({ key: "TARGET_VIDEO_MAX_S", message: "Thời lượng tối đa không được nhỏ hơn thời lượng mục tiêu." });
    }
  }
  const runTarget = num("REORDER_SOURCE_RUN_TARGET_S");
  const runMax = num("REORDER_SOURCE_RUN_MAX_S");
  if (runTarget !== null && runMax !== null && runMax > 0 && runTarget > runMax) {
    issues.push({ key: "REORDER_SOURCE_RUN_TARGET_S", message: "Mục tiêu không được lớn hơn mức tối đa." });
  }
  const part = num("SCENE_PART_S");
  if (part !== null && runMax !== null && runMax > 0 && 2 * part > runMax + 1e-9) {
    issues.push({
      key: "SCENE_PART_S",
      message: `2 × ${part} = ${+(2 * part).toFixed(2)} giây lớn hơn mức tối đa của đoạn giống video gốc (${runMax} giây): Gemini sẽ không ghép liền được hai phần của một cảnh.`,
    });
  }
  return { values, issues };
}

/**
 * Khoảng thời lượng mặc định quanh một mục tiêu (cách tính cũ của gemini_reorder): mục tiêu ± 5 giây,
 * tối thiểu ít nhất 1 giây. null nếu mục tiêu không phải số dương.
 */
export function lengthRange(target: unknown): { min: number; max: number } | null {
  const t = typeof target === "number" ? target : Number(target);
  if (!Number.isFinite(t) || t <= 0) return null;
  return { min: Math.max(1, t - 5), max: t + 5 };
}

/** Giá trị đã chuẩn hoá, hoặc chuỗi bắt đầu bằng "!" là thông báo lỗi. */
function normalize(def: ParamDef, raw: unknown): ParamValue {
  if (raw === undefined || raw === null || raw === "") {
    if (def.kind === "enum" || def.kind === "text") {
      if (raw === "" && def.kind === "enum" && !def.options.some((o) => o.value === "")) return `!${def.label}: chưa chọn.`;
      // text để trống = mặc định (ví dụ danh sách giọng không được rỗng); enum có thể có lựa chọn ""
      return raw === "" && def.kind === "enum" ? "" : def.fallback;
    }
    if (def.kind === "bool") return def.fallback;
    return def.optional ? null : `!${def.label}: không được để trống.`;
  }
  switch (def.kind) {
    case "bool":
      if (typeof raw === "boolean") return raw;
      if (raw === "1" || raw === "true" || raw === 1) return true;
      if (raw === "0" || raw === "false" || raw === 0) return false;
      return `!${def.label}: phải là bật/tắt.`;
    case "int":
    case "number": {
      const n = typeof raw === "number" ? raw : Number(String(raw).trim().replace(",", "."));
      if (!Number.isFinite(n)) return `!${def.label}: phải là số.`;
      if (def.kind === "int" && !Number.isInteger(n)) return `!${def.label}: phải là số nguyên.`;
      if (n < def.min || n > def.max) return `!${def.label}: phải từ ${def.min} đến ${def.max}.`;
      return n;
    }
    case "enum": {
      const v = String(raw);
      return def.options.some((o) => o.value === v) ? v : `!${def.label}: giá trị không hợp lệ.`;
    }
    case "text": {
      const v = String(raw).trim();
      if (v.length > def.maxLength) return `!${def.label}: dài quá ${def.maxLength} ký tự.`;
      if (/[\r\n\0]/.test(v)) return `!${def.label}: không được xuống dòng.`;
      return v;
    }
  }
}
