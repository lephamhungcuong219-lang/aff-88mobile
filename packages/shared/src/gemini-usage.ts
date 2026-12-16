/**
 * Lượt dùng Gemini đo thật: mỗi lần gọi Gemini, post_process/gemini_usage.py in một dòng `gemini_usage:{...}`
 * (số token), apps/api lưu vào bảng gemini_usage. Chi phí = số token × bảng giá dưới đây (admin sửa được),
 * tính lúc xem nên sửa giá thì cả lịch sử tính lại theo giá mới.
 */

/** Giá một model, USD cho 1 triệu token. Token suy nghĩ (thinking) tính theo giá output. */
export interface GeminiPrice {
  input: number;
  output: number;
  /** Token đầu vào lấy từ context cache; không có thì tính như input. */
  cachedInput?: number;
}

export type GeminiPrices = Record<string, GeminiPrice>;

/**
 * Giá mặc định (tra 12/2026 trên các trang tổng hợp, chưa đối chiếu trang giá của Google; kiểm tra lại ở trang admin).
 * Model TTS chưa có giá mặc định: admin nhập ở trang admin, tới lúc đó lượt dùng của model đó chưa tính được tiền.
 */
export const DEFAULT_GEMINI_PRICES: GeminiPrices = {
  "gemini-3.8-flash": { input: 0.75, output: 3.75, cachedInput: 0.075 },
};

/** Tỉ giá quy USD ra đồng (admin sửa được). */
export const DEFAULT_USD_VND = 26_000;

/** Ước tính chi phí Apify mỗi run chạy bằng key của Acme (Apify không báo số dùng thật cho từng lần gọi). */
export const ACME_APIFY_COST_PER_RUN = 100;

export interface GeminiTokens {
  input: number;
  cached: number;
  output: number;
  thoughts: number;
}

/** Chi phí (USD) của một nhóm token theo giá của model; null khi model chưa có giá. */
export function geminiCostUsd(tokens: GeminiTokens, price: GeminiPrice | undefined): number | null {
  if (!price) return null;
  const cached = Math.min(tokens.cached, tokens.input);
  return ((tokens.input - cached) * price.input + cached * (price.cachedInput ?? price.input) + (tokens.output + tokens.thoughts) * price.output) / 1e6;
}

/** Giá hợp lệ (số không âm), dùng khi đọc từ DB hoặc từ admin. */
export function isGeminiPrice(value: unknown): value is GeminiPrice {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const p = value as Record<string, unknown>;
  const ok = (v: unknown) => typeof v === "number" && Number.isFinite(v) && v >= 0;
  return ok(p.input) && ok(p.output) && (p.cachedInput === undefined || ok(p.cachedInput));
}

/** Một dòng của báo cáo lượt dùng Gemini (trang admin). */
export interface GeminiUsageRow extends GeminiTokens {
  calls: number;
  /** null: có model chưa có giá trong nhóm này. */
  costUsd: number | null;
}

export interface GeminiUsageReport {
  from: string;
  days: number;
  usdVnd: number;
  prices: GeminiPrices;
  /** Model đã dùng mà chưa có giá: chi phí của chúng chưa được tính. */
  unpriced: string[];
  total: { acme: GeminiUsageRow; own: GeminiUsageRow };
  byModel: (GeminiUsageRow & { model: string; keyMode: "acme" | "own" })[];
  byStep: (GeminiUsageRow & { step: string; keyMode: "acme" | "own" })[];
  /** Theo từng key trong kho key của Acme. */
  byAcmeKey: (GeminiUsageRow & { acmeKeyId: number | null; hint: string | null; label: string | null })[];
  byDay: { day: string; acme: GeminiUsageRow; own: GeminiUsageRow }[];
  /** Run tốn nhiều nhất trong khoảng xem. */
  topRuns: (GeminiUsageRow & { runId: number; keyMode: "acme" | "own"; status: string | null; videos: number | null })[];
}

/** Chi phí AI của key Acme từ đầu tháng (đồng): Gemini đo thật + Apify ước tính + run cũ chưa có số đo. */
export interface AcmeCostBreakdown {
  total: number;
  gemini: number;
  apify: number;
  /** Run kết thúc trong tháng nhưng chạy trước khi app đo Gemini: dùng số ước tính cũ (1.100đ / video). */
  legacy: number;
  unpriced: string[];
}
