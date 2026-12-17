/**
 * Lượt dùng Gemini đo thật: mỗi lần Gemini trả lời, post_process/gemini_usage.py in một dòng `gemini_usage:{...}`
 * (số token), apps/api lưu vào bảng gemini_usage. Chi phí = số token × giá của model **tại ngày gọi** (bảng giá
 * theo ngày hiệu lực dưới đây, admin sửa được). Google đổi giá: thêm một mốc giá mới có ngày hiệu lực, các lần gọi
 * trước ngày đó vẫn tính theo giá cũ.
 */

/** Giá một model, USD cho 1 triệu token. Token suy nghĩ (thinking) tính theo giá output. */
export interface GeminiPrice {
  input: number;
  output: number;
  /** Token đầu vào lấy từ context cache; không có thì tính như input. */
  cachedInput?: number;
}

/** Một mốc giá: áp dụng từ ngày `from` (YYYY-MM-DD, giờ VN) tới mốc kế tiếp. from = null: từ trước tới giờ. */
export interface GeminiPriceStep extends GeminiPrice {
  from: string | null;
}

/** Bảng giá: model → các mốc giá (thứ tự bất kỳ). */
export type GeminiPrices = Record<string, GeminiPriceStep[]>;

/**
 * Giá mặc định, tra trang giá Google (ai.google.dev/gemini-api/docs/pricing) ngày 17/12/2026: giá khuyến mãi tới
 * hết 31/12/2026, từ 1/1/2027 gấp đôi. Model dự phòng gemini-3.1-flash-tts-preview chưa có giá: admin nhập nếu dùng.
 */
export const DEFAULT_GEMINI_PRICES: GeminiPrices = {
  "gemini-3.8-flash": [
    { from: null, input: 0.75, output: 3.75, cachedInput: 0.075 },
    { from: "2027-01-01", input: 1.5, output: 7.5, cachedInput: 0.15 },
  ],
  "gemini-3.8-flash-tts": [
    { from: null, input: 0.5, output: 9 },
    { from: "2027-01-01", input: 1, output: 18 },
  ],
};

/** Tỉ giá quy USD ra đồng (admin sửa được). */
export const DEFAULT_USD_VND = 26_000;

/** Ước tính chi phí Apify mỗi run chạy bằng key của Acme (Apify không báo số dùng thật cho từng lần gọi). */
export const ACME_APIFY_COST_PER_RUN = 100;

/** Lãi trên mỗi video chạy bằng key Acme thấp hơn mức này (đồng): cảnh báo admin xem lại giá. */
export const ACME_MARGIN_WARN_PER_VIDEO = 1_000;

export interface GeminiTokens {
  input: number;
  cached: number;
  output: number;
  thoughts: number;
}

/** Mốc giá áp dụng cho ngày `day` (YYYY-MM-DD, giờ VN); undefined khi model chưa có giá cho ngày đó. */
export function priceOn(steps: GeminiPriceStep[] | undefined, day: string): GeminiPrice | undefined {
  let best: GeminiPriceStep | undefined;
  for (const s of steps ?? []) {
    if (s.from !== null && s.from > day) continue;
    if (!best || (best.from ?? "") <= (s.from ?? "")) best = s;
  }
  return best;
}

/** Chi phí (USD) của một nhóm token theo giá của model; null khi model chưa có giá. */
export function geminiCostUsd(tokens: GeminiTokens, price: GeminiPrice | undefined): number | null {
  if (!price) return null;
  const cached = Math.min(tokens.cached, tokens.input);
  return ((tokens.input - cached) * price.input + cached * (price.cachedInput ?? price.input) + (tokens.output + tokens.thoughts) * price.output) / 1e6;
}

/** Số token của một model trong một ngày (YYYY-MM-DD, giờ VN): đơn vị nhỏ nhất để tính tiền theo giá có ngày hiệu lực. */
export interface DayTokens extends GeminiTokens {
  model: string;
  day: string;
}

/** Tổng chi phí (USD) của các nhóm token, mỗi nhóm theo giá của model tại ngày đó. unpriced: model chưa có giá. */
export function sumCostUsd(rows: DayTokens[], prices: GeminiPrices): { usd: number; unpriced: string[] } {
  let usd = 0;
  const unpriced = new Set<string>();
  for (const r of rows) {
    const cost = geminiCostUsd(r, priceOn(prices[r.model], r.day));
    if (cost === null) unpriced.add(r.model);
    else usd += cost;
  }
  return { usd, unpriced: [...unpriced].sort() };
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** Mốc giá hợp lệ (số không âm, ngày YYYY-MM-DD hoặc null), dùng khi đọc từ DB hoặc từ admin. */
export function isGeminiPriceStep(value: unknown): value is GeminiPriceStep {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const p = value as Record<string, unknown>;
  const ok = (v: unknown) => typeof v === "number" && Number.isFinite(v) && v >= 0;
  const from = p.from === null || p.from === undefined || (typeof p.from === "string" && DAY.test(p.from));
  return from && ok(p.input) && ok(p.output) && (p.cachedInput === undefined || ok(p.cachedInput));
}

/** Một dòng của báo cáo lượt dùng Gemini (trang admin). */
export interface GeminiUsageRow extends GeminiTokens {
  calls: number;
  /** null: có model chưa có giá trong nhóm này. */
  costUsd: number | null;
}

export type UsageKeyMode = "acme" | "own" | "probe";

export interface GeminiUsageReport {
  from: string;
  days: number;
  usdVnd: number;
  prices: GeminiPrices;
  /** Model đã dùng mà chưa có giá: chi phí của chúng chưa được tính. */
  unpriced: string[];
  /** probe: run đo chi phí của tài khoản Dev (dùng key Acme, không thu tiền). */
  total: Record<UsageKeyMode, GeminiUsageRow>;
  byModel: (GeminiUsageRow & { model: string; keyMode: UsageKeyMode })[];
  byStep: (GeminiUsageRow & { step: string; keyMode: UsageKeyMode })[];
  /** Theo từng key trong kho key của Acme. */
  byAcmeKey: (GeminiUsageRow & { acmeKeyId: number | null; hint: string | null; label: string | null })[];
  byDay: { day: string; acme: GeminiUsageRow; own: GeminiUsageRow; probe: GeminiUsageRow }[];
  /** Run tốn nhiều nhất trong khoảng xem. */
  topRuns: (GeminiUsageRow & { runId: number; keyMode: UsageKeyMode; status: string | null; videos: number | null })[];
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

// ----- Thống kê thu chi (tab "Thu chi AI" của trang admin) -----

/** Chi phí Gemini của một bước Gemini, theo lần chạy thứ mấy trong chuỗi chạy tiếp (1, 2, 3…). */
export interface AttemptCost {
  step: string;
  attempt: number;
  calls: number;
  /** Lần chạy đó của bước kết thúc thế nào (ok: bước thành công ngay lần này). */
  ok: number;
  failed: number;
  costVnd: number;
  /** Trung bình mỗi lần chạy bước. */
  avgVnd: number;
}

/** Một chuỗi chạy tiếp (run gốc + các lần "Chạy tiếp" khi run trước chưa xong), tính tổng thu và tổng chi. */
export interface ChainEconomics {
  rootId: number;
  runIds: number[];
  keyMode: UsageKeyMode;
  /** Run cuối của chuỗi kết thúc ra sao. */
  status: string;
  videos: number;
  revenueVnd: number;
  costVnd: number;
  marginVnd: number;
  /** Số lần gọi Gemini (kể cả lần trả lời sai luật). */
  calls: number;
}

export interface EconomicsGroup {
  chains: number;
  succeeded: number;
  videos: number;
  revenueVnd: number;
  costVnd: number;
  marginVnd: number;
  /** Chi phí Gemini trung bình mỗi video giao được (null: chưa giao video nào). */
  costPerVideo: number | null;
  marginPerVideo: number | null;
  /** Tiền Gemini đốt ở các chuỗi kết thúc mà không giao video nào. */
  lostVnd: number;
}

export interface EconomicsReport {
  from: string;
  days: number;
  usdVnd: number;
  unpriced: string[];
  /** Giá mỗi video hiện tại (để so lãi). */
  price: { acme: number; own: number };
  groups: Record<UsageKeyMode, EconomicsGroup>;
  attempts: AttemptCost[];
  /** Chuỗi lỗ nhiều nhất (thu − chi thấp nhất). */
  worstChains: ChainEconomics[];
  /**
   * Ước tính sau ngày đổi giá sắp tới (mốc giá có ngày hiệu lực trong tương lai): chi phí mỗi video nếu các lần gọi
   * trong khoảng xem tính theo giá mới. null: không có mốc giá nào sắp tới.
   */
  upcoming: { from: string; costPerVideo: number | null; marginPerVideo: number | null } | null;
}
