/**
 * Chỉ số đo độ hiệu quả của giai đoạn MVP (admin → Chỉ số MVP). Định nghĩa đầy đủ: docs/ACME_DECISIONS.md.
 *
 * - Kích hoạt: có ít nhất 1 video làm xong trong 7 ngày đầu sau khi đăng ký. Chỉ tính người đã đăng ký đủ 7 ngày.
 * - Quay lại: trong số người đã chạy ở tuần 1, bao nhiêu người tạo run trong tuần 2 (ngày 8–14). Chỉ tính người đủ 14 ngày.
 * - Trả tiền: trong số người đã hết miễn phí (lần đầu không đủ credit miễn phí cho thêm một video), bao nhiêu người
 *   nạp tiền thành công (đơn nạp đã thanh toán; credit admin cấp tay không tính).
 * - Kết quả thật: ghi chép phỏng vấn trực tiếp (gọi điện / Zalo) với người dùng tích cực.
 *
 * Tài khoản nội bộ (người của Acme, tài khoản thử) không tính vào mọi chỉ số.
 */

export const METRIC_TARGETS = {
  activation: 0.5,
  retention: 0.3,
  /** Trên 10% là có thị trường, 15% là tốt. */
  payment: 0.1,
  paymentGood: 0.15,
} as const;

/** Ngày đầu tính kích hoạt, và độ dài mỗi "tuần" của chỉ số quay lại. */
export const ACTIVATION_DAYS = 7;
/** Số người nên phỏng vấn trực tiếp. */
export const INTERVIEW_TARGET = { min: 5, max: 10 } as const;

export type MetricPeriod = "30" | "90" | "all";
export const METRIC_PERIODS: readonly MetricPeriod[] = ["30", "90", "all"];

export interface RateDto {
  /** Số người đạt. */
  hit: number;
  /** Số người được tính (mẫu số). */
  of: number;
  /** hit / of, null khi chưa có ai đủ điều kiện. */
  rate: number | null;
}

export interface MvpMetricsDto {
  period: MetricPeriod;
  /** Người đăng ký trong khoảng (không tính tài khoản nội bộ). */
  signups: number;
  internalUsers: number;
  activation: RateDto & {
    /** Người chưa đủ 7 ngày (chưa tính), và bao nhiêu người trong số đó đã kích hoạt. */
    pending: number;
    pendingActivated: number;
    /** Trung vị số giờ từ lúc đăng ký tới video xong đầu tiên. */
    medianHoursToFirstVideo: number | null;
  };
  retention: RateDto & { pending: number };
  payment: RateDto & {
    /** Người nạp tiền trước khi hết miễn phí (không nằm trong mẫu số). */
    paidBeforeLimit: number;
    /** Trung vị số ngày từ lúc hết miễn phí tới lần nạp đầu. */
    medianDaysToPay: number | null;
    /** Người đã nạp / mọi người đăng ký. */
    ofSignups: RateDto;
  };
  /** Theo tuần đăng ký (thứ Hai, giờ Việt Nam), mới nhất trước. */
  cohorts: CohortDto[];
  interviews: InterviewSummaryDto;
}

export interface CohortDto {
  /** Ngày thứ Hai đầu tuần, YYYY-MM-DD. */
  week: string;
  signups: number;
  activation: RateDto;
  retention: RateDto;
  payment: RateDto;
  /** Tuần còn mới: kích hoạt / quay lại chưa đủ ngày để kết luận. */
  immature: boolean;
}

export type InterviewChannel = "phone" | "zalo" | "other";
export const INTERVIEW_CHANNELS: readonly InterviewChannel[] = ["phone", "zalo", "other"];

export interface InterviewDto {
  id: number;
  userId: number;
  userName: string;
  channel: InterviewChannel;
  /** Lượt xem cao nhất của một video làm bằng app (người dùng tự báo). */
  views: number | null;
  /** Số đơn ra được nhờ video làm bằng app; null = không rõ. */
  orders: number | null;
  /** Kênh có bị phạt (bóp tương tác, cảnh cáo, khoá) vì video làm bằng app không; null = không rõ. */
  penalized: boolean | null;
  note: string;
  createdAt: string;
}

export interface InterviewSummaryDto {
  /** Số người đã phỏng vấn (khác nhau). */
  people: number;
  medianViews: number | null;
  /** Có ít nhất 1 đơn / số người có trả lời về đơn. */
  withOrders: RateDto;
  /** Bị phạt / số người có trả lời về việc bị phạt. */
  penalized: RateDto;
}

/** Người nên hỏi trực tiếp: người dùng tích cực nhất, kèm cách liên hệ. */
export interface InterviewCandidateDto {
  userId: number;
  name: string;
  email: string | null;
  phone: string | null;
  videos: number;
  lastRunAt: string | null;
  paid: boolean;
  /** Đã đồng ý cho liên hệ trong form phản hồi. */
  contactOk: boolean;
  /** Điểm "kết quả" trung bình trong form phản hồi (1–5). */
  avgResult: number | null;
  interviews: number;
  lastInterviewAt: string | null;
}

export function rateOf(hit: number, of: number): RateDto {
  return { hit, of, rate: of > 0 ? hit / of : null };
}
