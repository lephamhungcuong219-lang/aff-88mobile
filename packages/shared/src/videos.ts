/**
 * Video gốc (theo awemeId của Douyin) và gợi ý cấu hình từ cộng đồng.
 *
 * - Video tải về được lưu lâu dài trong kho (media/library/<awemeId>.mp4|.mp3): lần sau cùng video thì chép từ kho vào
 *   thư mục input của run, không gọi Apify / không tải lại.
 * - Mỗi run gắn với một video (runs.aweme_id). Cùng một video, các người dùng chạy với nhiều bộ tham số khác nhau; sao
 *   người dùng chấm cho run (phản hồi sẵn có, ratings.result) là điểm của bộ tham số đó. Bộ được chấm cao nhất được gợi ý
 *   cho người sau (hộp thoại Cài đặt xử lý, run bị lỗi vì tham số không hợp video).
 *
 * File này không import gì từ Node hay DOM: dùng được ở cả apps/api và apps/web.
 */
import { PARAMS, type ParamValues } from "./params.js";

/**
 * awemeId đọc thẳng từ link Douyin, không cần gọi Apify: `douyin.com/video/<id>`, `iesdouyin.com/share/video/<id>`,
 * hoặc `douyin.com/...?modal_id=<id>`. Link rút gọn (v.douyin.com/xxxx) thì null: phải chờ Apify trả awemeId.
 */
export function parseAwemeId(url: string): string | null {
  // không dùng URL (file này không phụ thuộc DOM / Node): tách host và phần sau host bằng regex
  const m = /^https?:\/\/([^/?#\s]+)([^\s]*)$/i.exec(url.trim());
  if (!m) return null;
  const host = m[1]!.replace(/^[^@]*@/, "").replace(/:\d+$/, "").toLowerCase();
  if (!/(^|\.)(douyin|iesdouyin)\.com$/.test(host)) return null;
  const rest = m[2]!;
  const pathPart = rest.split(/[?#]/)[0]!;
  const path = /\/(?:share\/)?video\/(\d{8,25})(?:\/|$)/.exec(pathPart);
  if (path) return path[1]!;
  const modal = /[?&]modal_id=(\d{8,25})(?:[&#]|$)/.exec(rest);
  return modal ? modal[1]! : null;
}

/**
 * Tham số quyết định video gốc "vừa" với cấu hình hay không (số video, thời lượng, chống trùng, cắt cảnh, tốc độ đọc).
 * Hai run cùng các giá trị này là cùng một "bộ tham số". Không tính giọng đọc, vùng miền, nhạc nền, phụ đề: đó là sở
 * thích riêng, không gợi ý cho người khác.
 */
export const SUGGEST_PARAM_KEYS: readonly string[] = PARAMS.filter(
  (p) => ["basic", "reuse", "source", "coherence", "scenes"].includes(p.group) || p.key === "voiceover_rate" || p.key === "tts_max_speedup",
).map((p) => p.key);

/** Chỉ giữ các tham số tính vào bộ tham số (SUGGEST_PARAM_KEYS). */
export function suggestParams(params: ParamValues): ParamValues {
  const out: ParamValues = {};
  for (const key of SUGGEST_PARAM_KEYS) if (key in params) out[key] = params[key] ?? null;
  return out;
}

/** Khoá so sánh hai bộ tham số (giá trị thiếu = null). */
export function paramSignature(params: ParamValues): string {
  return JSON.stringify(SUGGEST_PARAM_KEYS.map((k) => params[k] ?? null));
}

/**
 * Tham số của người dùng, thay các tham số trong gợi ý của cộng đồng (giữ giọng đọc, nhạc nền… của người dùng).
 * Trả về tham số mới và các khoá đã đổi (để giao diện liệt kê).
 */
export function applySuggestion(params: ParamValues, suggestion: { params: ParamValues }): { params: ParamValues; changed: string[] } {
  const next: ParamValues = { ...params };
  for (const key of SUGGEST_PARAM_KEYS) if (key in suggestion.params) next[key] = suggestion.params[key] ?? null;
  return { params: next, changed: Object.keys(next).filter((k) => next[k] !== params[k]) };
}

/** Một bộ tham số đã được dùng cho video, kèm điểm từ các run của nó. */
export interface ParamComboDto {
  /** Chỉ các tham số trong SUGGEST_PARAM_KEYS. */
  params: ParamValues;
  /** Điểm 1–5 (trung bình có làm mượt, xem apps/api videos/suggestions.ts). */
  score: number;
  /** Trung bình sao người dùng chấm (null: chưa ai chấm). */
  avgRating: number | null;
  ratings: number;
  runs: number;
  successes: number;
  /** Run lỗi ở bước AI vì kế hoạch / lời thoại không đạt (dấu hiệu tham số không hợp video). */
  fitFailures: number;
  /** Số người dùng khác nhau đã chạy bộ này. */
  users: number;
  /** Số video thành phẩm trung bình của các run thành công. */
  avgVideos: number | null;
  /** Tổng thời lượng thật (giây) các video của một run thành công, trung bình (null: chưa biết thời lượng). */
  avgOutputS: number | null;
  lastAt: string;
}

/** Gợi ý cấu hình cho một video (không lộ ai đã chạy: chỉ số đếm). */
export interface ParamSuggestionDto {
  params: ParamValues;
  score: number;
  avgRating: number | null;
  ratings: number;
  successes: number;
  users: number;
  /** Số video thành phẩm thường gặp với bộ này (gợi ý cho "Số video ước tính"). */
  videos: number | null;
  /**
   * Tổng thời lượng thật (giây) các video một run làm ra với bộ này: lượng nội dung video gốc cho ra theo các quy tắc
   * dùng lại cảnh của bộ. Ước tính số video khi người dùng đổi thời lượng mỗi video. null: chưa biết.
   */
  outputS: number | null;
}

/** `GET /api/videos/lookup?url=`: video đã biết của một link, để gợi ý ở hộp thoại Cài đặt xử lý. */
export interface VideoLookupDto {
  /** null: link chưa đọc được awemeId (link rút gọn chưa từng chạy). */
  awemeId: string | null;
  /** Đã có trong bảng videos (từng có người chạy). */
  known: boolean;
  title: string | null;
  durationS: number | null;
  /** Đã có trong kho: lần chạy này không phải tải lại. */
  stored: boolean;
  /** Số lần chạy video này (mọi người dùng). */
  runs: number;
  suggestion: ParamSuggestionDto | null;
}

/** Admin: một video trong kho và các bộ tham số người dùng đã thử. */
export interface AdminVideoDto {
  awemeId: string;
  title: string | null;
  sourceUrl: string | null;
  durationS: number | null;
  storedAt: string | null;
  fileBytes: number | null;
  firstSeenAt: string;
  lastUsedAt: string | null;
  runs: number;
  users: number;
  combos: number;
  /** Điểm của bộ tốt nhất (null: chưa đủ dữ liệu). */
  bestScore: number | null;
}

export interface AdminVideoDetailDto extends AdminVideoDto {
  items: ParamComboDto[];
}
