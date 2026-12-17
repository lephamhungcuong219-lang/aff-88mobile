/**
 * Tài khoản, ví credit, giao dịch, nạp tiền, dung lượng: bảng giá MVP (docs/ACME_BUSINESS_MODEL.md)
 * và dữ liệu API trả về. Server là nguồn chính thức; web chỉ dùng để hiển thị và ước tính.
 */

// ----- Bảng giá -----

export const PRICE_OWN_KEYS = 5_000;
export const PRICE_ACME_KEYS = 7_000;
/** Ước tính chi phí AI (Gemini + Apify) Acme trả cho mỗi video chạy bằng key của Acme. */
export const ACME_AI_COST_PER_VIDEO = 1_100;
/** Trần chi phí AI của key Acme mỗi tháng, mặc định (admin đổi được). */
export const ACME_MONTHLY_CAP_DEFAULT = 500_000;
export const FREE_VIDEOS_FIRST_WEEK = 10;
export const FIRST_WEEK_DAYS = 7;
export const WEEKLY_FREE_CREDIT = 50_000;
export const TOPUP_MIN = 20_000;
export const TOPUP_MAX = 50_000_000;
export const TOPUP_QUICK = [50_000, 100_000, 200_000, 500_000];
/** Thưởng 20% cho 100.000đ nạp đầu tiên (cộng dồn qua nhiều lần nạp), tối đa 20.000đ. */
export const BONUS_CAP_BASE = 100_000;
export const BONUS_RATE = 0.2;
export const STORAGE_FREE_BYTES = 200 * 1024 * 1024;
const GB = 1024 * 1024 * 1024;
export type StoragePlanId = "1gb" | "3gb" | "8gb";
export interface StoragePlan {
  id: StoragePlanId;
  bytes: number;
  days: number;
  price: number;
}
/** Các gói dung lượng bán ra. Mua nhiều gói thì dung lượng cộng dồn, mỗi gói hết hạn riêng. */
export const STORAGE_PLANS: readonly StoragePlan[] = [
  { id: "1gb", bytes: GB, days: 30, price: 15_000 },
  { id: "3gb", bytes: 3.5 * GB, days: 90, price: 39_000 },
  { id: "8gb", bytes: 8 * GB, days: 180, price: 79_000 },
];
export function storagePlan(id: unknown): StoragePlan | undefined {
  return STORAGE_PLANS.find((p) => p.id === id);
}
export const KEEP_DAYS_FREE = 7;
export const KEEP_DAYS_PACK = 30;
/** File thành phần (mọi thứ trừ video final và log) được giữ tối đa bấy nhiêu ngày sau khi run xong, mọi tài khoản. */
export const KEEP_DAYS_PARTS = 7;
/**
 * Phí huỷ (chỉ run dùng key của Acme): người dùng tự huỷ run sau khi một số bước Gemini của chính run đó đã chạy xong (bước dùng lại kết quả cũ
 * không tính) thì mất CANCEL_FEE_PER_GEMINI_STEP cho mỗi bước như vậy. Mỗi tuần (giờ VN, từ thứ Hai) có
 * FREE_CANCELS_PER_WEEK lần huỷ miễn phí; chỉ lần huỷ có phí mới dùng lượt miễn phí. Admin huỷ thì không tính.
 */
export const CANCEL_FEE_PER_GEMINI_STEP = 1_500;
export const FREE_CANCELS_PER_WEEK = 2;
export function cancelFee(geminiStepsDone: number): number {
  return Math.max(0, geminiStepsDone) * CANCEL_FEE_PER_GEMINI_STEP;
}

/** Số video tối đa của một run khi "Số video tối đa" = 0 (Gemini tự quyết), để giữ chỗ credit. */
export const MAX_VIDEOS_PER_RUN = 10;
/** Đơn nạp chưa trả hết hạn sau (phút). */
export const ORDER_TTL_MIN: Record<PayMethod, number> = { vietqr: 15, momo: 10 };

export type KeyMode = "acme" | "own";
export type PayMethod = "vietqr" | "momo";

export function priceFor(keys: KeyMode): number {
  return keys === "own" ? PRICE_OWN_KEYS : PRICE_ACME_KEYS;
}

/** Thưởng cho một lần nạp, khi đã nạp `toppedUpBefore` từ trước. */
export function topupBonus(amount: number, toppedUpBefore: number): number {
  const eligible = Math.max(0, Math.min(amount, BONUS_CAP_BASE - toppedUpBefore));
  return Math.round(eligible * BONUS_RATE);
}

/** Nội dung chuyển khoản của một đơn nạp: "ACME 8F3K2Q". */
export function transferContent(code: string): string {
  return `ACME ${code}`;
}

// ----- Dữ liệu API -----

export type AuthMethod = "google" | "phone" | "dev";

/**
 * Hướng dẫn hiện một lần cho mỗi tài khoản, lần đầu gặp (mỗi khoá là một bước):
 * - overlap-source: đoạn trùng với video gốc vượt mức tối đa (số giây tô đỏ)
 * - overlap-videos: đoạn trùng với một video khác vượt mức tối đa (nút video tô đỏ)
 * - overlap-feedback: bước cuối của hướng dẫn cảnh báo trùng, chỉ tới chỗ gửi phản hồi
 * - run-failed: run lỗi do hệ thống, chỉ vào bước lỗi
 * - run-failed-feedback: chỉ tới nút báo lỗi của run lỗi
 * - missing-file: video thiếu file final, chỉ vào video đó
 * - missing-file-feedback: chỉ tới form phản hồi của video thiếu file
 */
/**
 * Hướng dẫn làm quen ở trang chủ cho người dùng mới (theo thứ tự hiện): link Douyin → cài đặt xử lý → số video &
 * thời lượng → giọng đọc → nâng cao → chọn key → cách tính phí → nút Chạy.
 */
export const WELCOME_GUIDES = [
  "welcome-url",
  "welcome-settings",
  "welcome-basic",
  "welcome-voice",
  "welcome-advanced",
  "welcome-keys",
  "welcome-cost",
  "welcome-run",
] as const;

export const GUIDE_KEYS = [
  ...WELCOME_GUIDES,
  "overlap-source",
  "overlap-videos",
  "overlap-feedback",
  "run-failed",
  "run-failed-feedback",
  "missing-file",
  "missing-file-feedback",
] as const;
export type GuideKey = (typeof GUIDE_KEYS)[number];

export type UserRole = "user" | "dev";

export interface UserDto {
  id: number;
  name: string;
  email: string | null;
  phone: string | null;
  authMethod: AuthMethod;
  preferredKeys: KeyMode;
  /** "dev": được tạo run đo chi phí (key Acme, không thu tiền, số liệu ở trang admin). */
  role: UserRole;
  /** Đã đồng ý điều khoản trước lần chạy đầu tiên. */
  termsAccepted: boolean;
  /** Hướng dẫn (guided popover) đã bấm xác nhận: không hiện lại. */
  guidesSeen: GuideKey[];
  createdAt: string;
  /** Phiên do admin mở để vào tài khoản này (backdoor). */
  impersonated: boolean;
}

/** Một gói dung lượng đã mua: +bytes trong khoảng [startsAt, expiresAt). Các thẻ cộng dồn, mỗi thẻ hết hạn riêng. */
export interface StoragePackDto {
  id: number;
  plan: StoragePlanId;
  bytes: number;
  startsAt: string;
  expiresAt: string;
  /** Admin cấp (không trừ credit). */
  granted: boolean;
}

export interface StorageDto {
  usedBytes: number;
  /** 200 MB miễn phí + dung lượng của mọi thẻ còn hạn. */
  quotaBytes: number;
  /** Các thẻ còn hạn, hết hạn sớm nhất trước. */
  packs: StoragePackDto[];
  /**
   * Số ngày giữ của video làm xong lúc này (30 khi có ít nhất một thẻ còn hạn, không thì 7). Hạn xoá của mỗi video
   * được chốt lúc video làm xong, mua hay hết thẻ sau đó không đổi.
   */
  keepDays: number;
}

export interface WalletDto {
  paid: number;
  free: number;
  balance: number;
  /** Credit đang giữ chỗ cho các run chưa xong. */
  held: number;
  /** balance - held: số dùng được cho run mới. */
  available: number;
  inFirstWeek: boolean;
  firstWeekEndsAt: string;
  freeVideosLeft: number;
  freeVideosTotal: number;
  nextWeeklyResetAt: string;
  toppedUp: number;
  bonusLeft: number;
  /** Tổng bonus credit đã nhận (đã cộng vào credit đã nạp), theo từng nguồn. */
  bonusTotal: number;
  bonuses: BonusDto[];
  storage: StorageDto;
  /** Key của Acme đang tạm dừng (chạm trần chi phí tháng hoặc admin tắt). */
  acmeKeysBusy: boolean;
  /** Lượt huỷ miễn phí còn lại tuần này (CANCEL_FEE_PER_GEMINI_STEP). */
  freeCancelsLeft: number;
  freeCancelsTotal: number;
}

/**
 * Nguồn bonus credit. Hiện chỉ có "topup" (thưởng nạp lần đầu); chiến dịch mới (vd. "form") thì thêm vào đây
 * và ghi `meta.bonus` + `meta.bonusSource` vào dòng ledger cộng credit.
 */
export type BonusSource = "topup";

export interface BonusDto {
  source: BonusSource;
  amount: number;
}

export interface MeDto {
  user: UserDto;
  wallet: WalletDto;
}

/** run_cancel: người dùng huỷ run sau khi đã có bước Gemini chạy xong (phí huỷ, có thể 0 nếu dùng lượt miễn phí). */
export type TxKind = "weekly" | "topup" | "run" | "run_failed" | "run_cancel" | "storage" | "adjust" | "refund";

export interface TxDto {
  id: number;
  kind: TxKind;
  at: string;
  paidDelta: number;
  freeDelta: number;
  /** paidDelta + freeDelta */
  amount: number;
  runId: number | null;
  orderCode: string | null;
  actor: "system" | "user" | "admin";
  note: string | null;
  meta: {
    videos?: number;
    freeVideos?: number;
    keys?: KeyMode;
    method?: PayMethod;
    bonus?: number;
    until?: string;
    [k: string]: unknown;
  };
}

export interface TxListDto {
  items: TxDto[];
  /** Số giao dịch khớp bộ lọc (để phân trang). */
  total: number;
}

/** Nhóm giao dịch để lọc ("run" gồm cả run lỗi không trừ phí). */
export type TxGroup = "topup" | "run" | "storage" | "weekly" | "refund" | "adjust";
export const TX_GROUPS: readonly TxGroup[] = ["topup", "run", "storage", "weekly", "refund", "adjust"];

export interface TxQuery {
  limit?: number;
  offset?: number;
  group?: TxGroup;
  /** Mã run, mã đơn nạp, số tiền hoặc ghi chú. */
  q?: string;
  /** "YYYY-MM-DD" theo giờ Việt Nam, tính cả hai đầu: from = to là đúng ngày đó. */
  from?: string;
  to?: string;
}

export type OrderStatus = "pending" | "paid" | "expired" | "cancelled";

export interface BankInfo {
  /** Tên hiển thị ("MB Bank"). */
  name: string;
  /** Mã ngân hàng cho ảnh VietQR ("MBBank"). */
  code: string;
  account: string;
  holder: string;
}

export interface TopupOrderDto {
  code: string;
  amount: number;
  /** Thưởng dự kiến lúc tạo đơn; khi đã trả là thưởng thực nhận. */
  bonus: number;
  method: PayMethod;
  status: OrderStatus;
  createdAt: string;
  expiresAt: string;
  paidAt: string | null;
  transferContent: string;
  bank: BankInfo | null;
  /** Số dư sau khi cộng (khi đã trả). */
  balanceAfter: number | null;
  /** Server cho phép bấm "Mô phỏng đã nhận tiền" (staging). */
  simulate: boolean;
}

export interface CreateTopupRequest {
  amount: number;
  method: PayMethod;
}

/** Tiền và dung lượng của một run (gắn vào RunSummaryDto). */
export interface RunBillingDto {
  keyMode: KeyMode;
  /** Credit đang giữ chỗ (run chưa xong). */
  held: number;
  /** null: chưa tính (run chưa xong). 0: miễn phí / không tính phí. */
  charged: number | null;
  chargedVideos: number | null;
  /** Số video dùng lượt miễn phí tuần đầu. */
  freeVideos: number;
  /** Lượt miễn phí tuần đầu đang giữ chỗ (run chưa xong). */
  freeVideosHeld: number;
  /**
   * Số video Gemini đã lên kế hoạch (sau bước "Nấu các cảnh"; giảm nếu bước lời thoại / đọc thoại bỏ bớt video).
   * null: chưa có kế hoạch. Phí cuối vẫn tính theo số video làm xong thật, nên đây là mức tối đa sát thực tế.
   */
  plannedVideos: number | null;
  refunded: number;
  /** Run bị người dùng huỷ: số bước Gemini đã xong lúc bấm huỷ (null: không phải người dùng huỷ). */
  cancelGeminiSteps: number | null;
  /** Lần huỷ này dùng lượt huỷ miễn phí của tuần (không trừ phí huỷ). */
  cancelFree: boolean;
  /** Video final được giữ tới lúc này (null: run chưa xong hoặc chưa thành công). */
  keptUntil: string | null;
  /** File thành phần được giữ tới lúc này rồi tự dọn (null: run chưa xong hoặc đã dọn). */
  partsKeptUntil: string | null;
  /** Đã xoá file khi hết hạn lưu (hoặc admin xoá). */
  filesDeletedAt: string | null;
}

export interface AuthConfigDto {
  /** Staging: đăng nhập dev bằng email (thử khi chưa cấu hình Google). */
  devLogin: boolean;
  /** Đăng nhập Google đã cấu hình (GOOGLE_CLIENT_ID / SECRET): nút Google đi thẳng /api/auth/google/start. */
  google: boolean;
  /** OTP không gửi SMS thật: server trả mã trong phản hồi. */
  otpDev: boolean;
}

export interface OtpStartDto {
  phone: string;
  resendAfterS: number;
  /** Chỉ có ở staging (không gửi SMS thật). */
  devCode?: string;
}
