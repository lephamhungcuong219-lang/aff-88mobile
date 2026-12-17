import type { ParamValues } from "./params.js";
import type { StepKey } from "./steps.js";

/**
 * Giới hạn số lần gọi Gemini của các bước AI, để một link lỗi không làm usage Gemini tăng vọt (docs/ACME_DECISIONS.md).
 *
 * - Một lần chạy một bước Gemini = MỘT lần gọi Gemini (bước viết / đọc lời thoại: một lần cho mỗi video). Kết quả sai
 *   thì bước báo lỗi; lần chạy sau mang theo kết quả lần trước (gửi lại lỗi trong cùng cuộc trò chuyện, giữ các video
 *   đã đạt) chứ không làm lại từ đầu (post_process/continuation.py).
 * - maxStepRuns: một bước Gemini được chạy tối đa chừng này lần trong một "chuỗi chạy tiếp" (run gốc + các lần
 *   "Chạy tiếp" / "Chạy lại từ bước này" sau khi fail + các lần app tự chạy lại), tính cả lần đầu. Hết lượt mà bước vẫn
 *   fail thì chuỗi bị khoá: người dùng phải về trang chủ chạy lại link với cấu hình khác.
 * - Công tắc AI_AUTO_RETRY (form cài đặt): bật = câu trả lời của AI sai (AI_OUTPUT_ERRORS) thì app tự chạy lại bước đó
 *   ngay, tới khi hết lượt; tắt = bước báo lỗi, người dùng tự bấm "Chạy tiếp".
 * - Run THÀNH CÔNG rồi chạy lại từ một bước bất kỳ = chuỗi mới (đếm lại từ 0, làm lại từ đầu).
 *
 * TODO(VIP): tài khoản VIP (đã nạp đủ nhiều để không lỗ) sẽ được nới con số này. Chưa có cơ chế VIP:
 * khi có, đổi chỗ dùng RETRY_LIMITS thành retryLimitsFor(user).
 */
export const RETRY_LIMITS = {
  maxStepRuns: 3,
} as const;

/** Lỗi do câu trả lời của AI (không phải do mạng / key / hạn mức): chạy lại bước, mang theo kết quả cũ, có thể đạt. */
export const AI_OUTPUT_ERRORS: readonly string[] = ["E_INVALID_ANSWER", "E_NO_OUTPUT", "E_TOO_LONG"];

export function isAiOutputError(code: string | null | undefined): boolean {
  return !!code && AI_OUTPUT_ERRORS.includes(code);
}

/** Các bước tốn request Gemini: bị giới hạn số lần chạy lại. */
export const GEMINI_STEPS: readonly StepKey[] = ["gemini_reorder", "gemini_voiceover", "gemini_tts"];

export function isGeminiStep(key: StepKey | null | undefined): boolean {
  return !!key && GEMINI_STEPS.includes(key);
}

/** Số lần chạy của từng bước Gemini trong chuỗi chạy tiếp của một run (RunDetailDto.retry). */
export interface RetryInfoDto {
  /** = RETRY_LIMITS.maxStepRuns (sau này theo tài khoản). */
  limit: number;
  /** Số lần bước đã thực sự chạy trong chuỗi, kể cả các lần app tự chạy lại (không tính "reused" / "skipped"). */
  runs: Partial<Record<StepKey, number>>;
  /**
   * Như `runs` nhưng không tính run đang xem: các lần chạy của những run trước trong chuỗi. Không đổi trong lúc run
   * chạy, nên lần đang chạy của một bước = prior + attempts của bước (attempts cập nhật trực tiếp qua SSE).
   */
  prior: Partial<Record<StepKey, number>>;
  /**
   * Bước Gemini đã fail ở run này và đã hết lượt chạy lại: chuỗi bị khoá, không "Chạy tiếp" / "Chạy lại" cùng
   * cấu hình được nữa. null = còn được chạy tiếp.
   */
  blockedStep: StepKey | null;
}

/** Bước `key` còn được chạy thêm mấy lần trong chuỗi. */
export function runsLeft(retry: RetryInfoDto | null | undefined, key: StepKey): number {
  if (!retry || !isGeminiStep(key)) return Infinity;
  return Math.max(0, retry.limit - (retry.runs[key] ?? 0));
}

/**
 * Tham số ảnh hưởng tới các bước Gemini: đổi ít nhất một trong số này mới tính là "cấu hình khác"
 * khi chạy lại link của một chuỗi đã bị khoá. Nhóm "output" (nhạc, viền, phụ đề) không tính.
 */
export const GEMINI_PARAM_GROUPS = ["basic", "voice", "reuse", "source", "coherence", "scenes", "gemini"] as const;

/**
 * Cấu hình nhẹ và dễ thành công hơn để gợi ý sau khi một chuỗi bị khoá ở bước `failedStep`:
 * ít video hơn (ít request hơn ở mọi bước Gemini) và nới quy tắc của đúng bước lỗi.
 * Trả về tham số mới và danh sách khoá đã đổi (để giao diện liệt kê).
 */
export function lighterParams(params: ParamValues, failedStep: StepKey | null): { params: ParamValues; changed: string[] } {
  const next: ParamValues = { ...params };
  const num = (key: string) => (typeof next[key] === "number" ? (next[key] as number) : null);
  const set = (key: string, value: ParamValues[string]) => {
    if (next[key] !== value) next[key] = value;
  };

  // Ít video hơn: rẻ hơn ở cả ba bước Gemini và dễ tách đủ góc nội dung không trùng. Chỉ khi người dùng đã đặt số cụ
  // thể: 0 = Gemini tự quyết số video theo nội dung, vốn đã là cách thoáng nhất, ép một con số thì chặt hơn chứ không nhẹ hơn.
  const target = num("REORDER_TARGET_VIDEOS");
  if (target !== null && target > 1) {
    const lowerTarget = target - 1;
    set("REORDER_TARGET_VIDEOS", lowerTarget);
    // tối thiểu 0 = đúng bằng tối đa: đổi thành một khoảng (ít hơn 1 video cũng được) để Gemini có chỗ xoay xở
    const min = num("REORDER_MIN_VIDEOS");
    if (min !== null) set("REORDER_MIN_VIDEOS", Math.max(1, Math.min(min || lowerTarget, lowerTarget - 1)));
  }

  if (failedStep === "gemini_reorder") {
    set("REORDER_USE_ALL_SCENES", false);
    const switches = num("REORDER_MAX_SWITCH_PERCENT");
    if (switches !== null && switches < 60) set("REORDER_MAX_SWITCH_PERCENT", 60);
  }
  if (failedStep === "gemini_voiceover" || failedStep === "gemini_tts") {
    // lời thoại ngắn hơn thì dễ vừa video hơn; được tăng tốc thêm một chút
    const rate = num("voiceover_rate");
    if (rate !== null && rate > 3.6) set("voiceover_rate", Math.round((rate - 0.4) * 10) / 10);
    const speedup = num("tts_max_speedup");
    if (speedup !== null && speedup < 1.25) set("tts_max_speedup", 1.25);
  }
  const changed = Object.keys(next).filter((k) => next[k] !== params[k]);
  return { params: next, changed };
}
