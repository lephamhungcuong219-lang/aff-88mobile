/** Lịch sử chạy: dữ liệu API trả về cho giao diện. */
import type { ParamValues } from "./params.js";
import type { RetryInfoDto } from "./retry.js";
import type { SlotResource, StepKey } from "./steps.js";
import type { KeyMode, RunBillingDto } from "./billing.js";

export type RunStatus = "queued" | "running" | "success" | "failed" | "cancelled" | "interrupted";

/**
 * - pending: chưa tới lượt
 * - running / success / failed: như tên
 * - reused: lần chạy tiếp từ bước lỗi dùng lại kết quả của lần trước, không chạy lại
 * - cancelled: bị huỷ khi đang chạy
 * - skipped: không chạy vì một bước trước đó lỗi hoặc bị huỷ
 */
export type StepStatus = "pending" | "running" | "success" | "failed" | "cancelled" | "reused" | "skipped";

export const FINISHED_RUN_STATUSES: RunStatus[] = ["success", "failed", "cancelled", "interrupted"];

/** Tiến độ trong một bước. `total` = 0: giai đoạn chưa đếm được, chỉ có ghi chú. */
export interface StepProgress {
  current: number;
  total: number;
  text: string | null;
}

export interface RunStepDto {
  key: StepKey;
  label: string;
  order: number;
  status: StepStatus;
  startedAt: string | null;
  finishedAt: string | null;
  durationMs: number | null;
  exitCode: number | null;
  /** stdout của script (kết quả: `dir:...`, `json:...`), hoặc tóm tắt cho bước không phải script. */
  stdout: string | null;
  errorCode: string | null;
  errorParams: ErrorParams | null;
  errorMessage: string | null;
  progress: StepProgress | null;
  /** Dòng log gần nhất. */
  lastLog: string | null;
  /** Số lần bước đã chạy trong run này (> 1: app đã tự chạy lại vì AI trả lời sai); null = 1. */
  attempts: number | null;
  /** Đang xếp hàng chờ suất tài nguyên (CPU, Gemini…) để chạy bước này; null = không chờ. */
  waitingFor: SlotResource | null;
  /**
   * Bước không chạy mà lấy kết quả có sẵn trong kho (video gốc đã tải, hoặc kết quả cắt cảnh / nén cảnh / dò caption
   * của cùng video mà một lần chạy trước đã làm): không phải chờ suất CPU.
   */
  fromCache: boolean;
}

/**
 * Tham số đi kèm mã lỗi (dòng stderr `error:E_CODE {...}` của post_process/errors.py), vd. { file: "tts.json" }.
 * Giao diện tra mã lỗi trong từ điển i18n (`errors`) rồi điền tham số: không dùng errorMessage (tiếng Anh, cho log).
 */
export type ErrorParams = Record<string, string | number | boolean>;

/** Thông tin video lấy được ở bước "Lấy thông tin video". */
export interface RunContext {
  awemeId?: string;
  videoUrl?: string;
  musicUrl?: string;
  /** Giây, nếu Apify trả về. */
  durationS?: number | null;
  title?: string | null;
  /** Video lấy từ kho (đã tải ở một run trước, kể cả của người khác): không gọi Apify, không tải lại. */
  fromLibrary?: boolean;
}

export interface RunResult {
  videos: string[];
  report: string | null;
  /**
   * Thời lượng thật (giây) của từng video, đọc từ báo cáo stats.txt khi run xong (cùng thứ tự `videos`). Gợi ý cộng
   * đồng dùng tổng số giây để ước tính số video với cấu hình thời lượng khác. Không có: run cũ / không đọc được báo cáo.
   */
  durationsS?: number[];
}

export interface RunSummaryDto {
  id: number;
  status: RunStatus;
  /** Run đo chi phí của tài khoản Dev: dùng key Acme, không thu tiền. */
  probe: boolean;
  sourceUrl: string;
  jobId: string;
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
  durationMs: number | null;
  /** Bước đang chạy hoặc bước lỗi. */
  currentStep: StepKey | null;
  failedStep: StepKey | null;
  errorCode: string | null;
  errorParams: ErrorParams | null;
  errorMessage: string | null;
  videoCount: number | null;
  resumedFrom: number | null;
  /** Run "tiếp tục với các video đạt": bước Gemini này chỉ giữ các video đạt của lần trước, không gọi Gemini. */
  salvageStep: StepKey | null;
  title: string | null;
  /** Profile (bộ key API) dùng cho run. */
  profileId: number | null;
  /** Lúc "Dọn dữ liệu": chỉ còn output/final và log, không chạy tiếp từ giữa được nữa. */
  cleanedAt: string | null;
  /** Chủ của run (null: run cũ trước khi có tài khoản, chỉ admin thấy). */
  userId: number | null;
  /** Tiền và hạn lưu; null với run cũ không gắn tài khoản. */
  billing: RunBillingDto | null;
}

export interface RunDetailDto extends RunSummaryDto {
  params: ParamValues;
  context: RunContext;
  result: RunResult | null;
  steps: RunStepDto[];
  /** Số lần chạy các bước Gemini trong chuỗi chạy tiếp (retry.ts). */
  retry: RetryInfoDto;
  /**
   * Chi phí Gemini đo thật của run (gemini-usage.ts). Chỉ có khi người xem là tài khoản Dev hoặc admin; người dùng
   * thường không nhận trường này, họ chỉ thấy số tiền bị trừ (billing).
   */
  aiCost?: RunAiCostDto;
}

export interface RunAiCostDto {
  vnd: number;
  calls: number;
  /** Model chưa có giá: phần của chúng chưa tính vào vnd. */
  unpriced: string[];
  /** Theo bước và lần chạy thứ mấy trong chuỗi. */
  steps: { step: StepKey; attempt: number; calls: number; vnd: number }[];
}

export interface RunListDto {
  items: RunSummaryDto[];
  total: number;
}

export interface CreateRunRequest {
  sourceUrl: string;
  params?: Record<string, unknown>;
  /** Mặc định: lựa chọn đã lưu của tài khoản. */
  keyMode?: KeyMode;
}

/** Sự kiện SSE của một run (`GET /api/runs/:id/events`). */
export type RunEvent =
  | { type: "snapshot"; run: RunDetailDto }
  | { type: "run"; run: RunSummaryDto }
  | { type: "step"; step: RunStepDto }
  | { type: "log"; step: StepKey; line: string; stream: "stdout" | "stderr" };

/**
 * Gợi ý số video tối đa theo thời lượng video gốc (chỉ để tham khảo).
 * Mỗi cảnh dùng tối đa `maxUses` lần, nhưng hai video chỉ được chung `sharedPercent`% cảnh,
 * nên phần video gốc "dùng được" xấp xỉ duration × (1 + shared × (uses - 1)).
 * Ví dụ: 30 giây, mỗi video 15 giây, dùng chung 50%, mỗi cảnh 2 lần → 30 × 1,5 / 15 = 3 video.
 */
export function suggestVideoCount(durationS: number, targetS: number, maxUses: number, sharedPercent: number): number | null {
  if (!(durationS > 0) || !(targetS > 0)) return null;
  const uses = maxUses > 0 ? maxUses : 10; // 0 = mọi video đầu ra (tối đa 10 video)
  const usable = durationS * (1 + (Math.min(Math.max(sharedPercent, 0), 100) / 100) * Math.max(uses - 1, 0));
  return Math.max(1, Math.min(10, Math.floor(usable / targetS)));
}

/** Báo cáo cho người đăng video, do post_process/final_report.py ghi cạnh các video final. */
export const REPORT_FILE_NAME = "stats.txt";

/** Một video thành phẩm trong output/final, kèm thông tin trong báo cáo stats.txt (nếu có). */
export interface FinalVideoDto {
  name: string;
  sizeBytes: number;
  index: number | null;
  title: string | null;
  /** "Nội dung" (góc nội dung của video). */
  angle: string | null;
  /** "12,3 giây, 14 cảnh" */
  durationText: string | null;
  /** Lời thoại / phụ đề. */
  transcript: string | null;
  /** Giọng đọc lời thoại (tên giọng Gemini TTS, vd. "Charon"); null khi không biết (run cũ đã dọn file thành phần). */
  voice: string | null;
  /** Các điểm "CẦN XEM LẠI" trong báo cáo. */
  warnings: string[];
  /** Đoạn trùng dài nhất với video gốc (giây); null khi báo cáo không có. */
  sourceOverlapS: number | null;
  /** Đoạn trùng dài nhất với từng video khác của run (giây). */
  videoOverlaps: { index: number; seconds: number }[];
  /** Có trong báo cáo (kế hoạch của run) nhưng không có file trong output/final: không xem, không tải được. */
  missing: boolean;
}

export interface FinalVideosDto {
  videos: FinalVideoDto[];
  report: string | null;
}

// ----- Phản hồi của người dùng về một lần chạy / một video -----

/** Vấn đề người dùng gặp, chọn nhiều. */
export const FEEDBACK_ISSUES = [
  "missing_video",
  "other_videos",
  "should_have_worked",
  "overlap_disagree",
  "slow",
  "voiceover",
  "quality",
  "charge",
  "other",
] as const;
export type FeedbackIssue = (typeof FEEDBACK_ISSUES)[number];

/** Ba mục chấm 1–5 sao. */
export const FEEDBACK_RATINGS = ["experience", "process", "result"] as const;
export type FeedbackRatingKey = (typeof FEEDBACK_RATINGS)[number];

export const FEEDBACK_MESSAGE_MAX = 2000;

/**
 * Phản hồi được gửi từ đâu (CTA nào). Admin lọc theo đây; trang "Trải nghiệm người dùng" của admin mô tả từng loại.
 * - manual: dòng "Bạn thấy video này bị lỗi?" người dùng tự mở
 * - success_prompt: thẻ chấm sao sau run thành công, không cảnh báo
 * - run_failed: CTA ở banner / ô lỗi của run lỗi
 * - overlap: bước cuối hướng dẫn cảnh báo trùng (hoặc form mở từ video vượt mức)
 * - missing: video thiếu file final
 */
export const FEEDBACK_TRIGGERS = ["manual", "success_prompt", "run_failed", "overlap", "missing"] as const;
export type FeedbackTrigger = (typeof FEEDBACK_TRIGGERS)[number];

/** Trạng thái xử lý phía Acme: mới → đã xem → đã xử lý (người dùng thấy "đã xử lý" và lời nhắn của Acme). */
export const FEEDBACK_STATUSES = ["new", "seen", "resolved"] as const;
export type FeedbackStatus = (typeof FEEDBACK_STATUSES)[number];

/** Ảnh chụp ngữ cảnh lúc gửi, server tự điền từ run (người dùng không phải kể lại). */
export interface FeedbackContext {
  runStatus?: RunStatus;
  failedStep?: StepKey | null;
  errorCode?: string | null;
  errorKind?: ErrorKind | null;
  keyMode?: "acme" | "own" | null;
}

/**
 * Lỗi do người dùng tự sửa được (key của họ, link sai, đã chạy quá số lần) hay lỗi phía hệ thống. Lỗi hệ thống mới
 * hiện hướng dẫn mời báo lỗi; lỗi người dùng đã có cách xử lý trong thông báo, mời báo lỗi chỉ thêm nhiễu.
 */
export type ErrorKind = "user" | "system";

/** Lỗi luôn do người dùng tự sửa được. */
export const USER_FIXABLE_ERRORS = ["E_INPUT", "E_DOWNLOAD", "E_RETRY_LIMIT", "E_RETRY_SAME_CONFIG", "E_NO_GOOD_VIDEOS"] as const;
/** Lỗi về key / hạn mức: do người dùng khi chạy bằng key của họ, do Acme khi chạy bằng key của Acme. */
export const KEY_ERRORS = ["E_AUTH", "E_QUOTA_DAILY", "E_QUOTA", "E_RATE_LIMIT"] as const;

export function errorKind(code: string | null | undefined, keyMode: "acme" | "own" | null | undefined): ErrorKind {
  if (code && (USER_FIXABLE_ERRORS as readonly string[]).includes(code)) return "user";
  if (code && (KEY_ERRORS as readonly string[]).includes(code)) return keyMode === "own" ? "user" : "system";
  return "system";
}

/** `POST /api/runs/:id/feedback`. Cần ít nhất một mức sao, một vấn đề hoặc lời nhắn. */
export interface CreateFeedbackRequest {
  /** Video được phản hồi (null: cả lần chạy). */
  videoIndex: number | null;
  /** CTA đã mở form (mặc định manual). */
  trigger?: FeedbackTrigger;
  /** Bước người dùng đang báo lỗi (run lỗi). */
  stepKey?: StepKey | null;
  ratings: Partial<Record<FeedbackRatingKey, number>>;
  issues: FeedbackIssue[];
  message: string;
  /** Cho phép Acme liên hệ lại về phản hồi này. */
  contactOk: boolean;
}

export interface FeedbackDto extends CreateFeedbackRequest {
  id: number;
  /** null: lần chạy đã bị xoá (phản hồi vẫn được giữ). */
  runId: number | null;
  trigger: FeedbackTrigger;
  status: FeedbackStatus;
  /** Lời nhắn của Acme gửi lại người dùng (hiện ở form đã gửi). */
  reply: string | null;
  resolvedAt: string | null;
  createdAt: string;
}

/** Dung lượng thư mục job của run, cho hộp thoại xoá. */
export interface RunStorageDto {
  jobId: string;
  /** Các run khác dùng chung thư mục job (chạy tiếp / chạy lại từ một bước). */
  sharedWith: number[];
  /** Có run nào dùng chung thư mục đang chạy. */
  busy: boolean;
  totalBytes: number;
  finalBytes: number;
  /** Phần "Dọn dữ liệu" sẽ xoá (mọi thứ trừ output/final và logs). */
  cleanableBytes: number;
  cleanedAt: string | null;
}

export interface CleanResultDto {
  freedBytes: number;
  /** Các run được đánh dấu đã dọn (mọi run dùng chung thư mục). */
  runIds: number[];
}

export interface DeleteResultDto {
  /** "all": đã xoá cả thư mục job; "logs": thư mục còn run khác dùng, chỉ xoá log của run này. */
  files: "all" | "logs";
  freedBytes: number;
}
