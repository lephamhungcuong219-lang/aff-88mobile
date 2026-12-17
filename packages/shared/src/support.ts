/**
 * Hộp thư hỗ trợ: chủ đề chat giữa người dùng và Acme (nút chuông ở góc phải dưới; admin → tab Tin nhắn).
 * Một chủ đề có thể gắn với một phản hồi (feedback): admin trả lời phản hồi thì lời trả lời thành tin nhắn trong chủ đề
 * đó, để người dùng biết Acme đang trả lời phản hồi nào của mình. Người dùng cũng tự mở chủ đề mới để liên hệ gấp.
 */
import type { FeedbackRatingKey, FeedbackTrigger } from "./runs.js";

export const SUPPORT_MESSAGE_MAX = 2000;
/** Tiêu đề tự đặt từ tin nhắn đầu tiên (cắt bớt) khi người dùng không đặt. */
export const SUPPORT_SUBJECT_MAX = 120;
export const SUPPORT_STATUSES = ["open", "closed"] as const;
export type SupportStatus = (typeof SUPPORT_STATUSES)[number];
export type SupportAuthor = "user" | "admin";

export interface SupportMessageDto {
  id: number;
  author: SupportAuthor;
  body: string;
  createdAt: string;
}

/** Phản hồi mà chủ đề đang trả lời (trích lại cho người dùng nhớ mình đã gửi gì). */
export interface SupportFeedbackRef {
  id: number;
  runId: number | null;
  videoIndex: number | null;
  trigger: FeedbackTrigger;
  ratings: Partial<Record<FeedbackRatingKey, number>>;
  message: string;
  createdAt: string;
}

export interface SupportThreadDto {
  id: number;
  subject: string;
  status: SupportStatus;
  feedback: SupportFeedbackRef | null;
  createdAt: string;
  lastMessageAt: string;
  lastMessage: { author: SupportAuthor; body: string } | null;
  /** Số tin của phía bên kia mà người xem (người dùng hoặc admin) chưa đọc. */
  unread: number;
}

export interface SupportThreadDetailDto extends SupportThreadDto {
  messages: SupportMessageDto[];
}

export interface SupportListDto {
  threads: SupportThreadDto[];
  /** Tổng tin chưa đọc (số trên nút chuông). */
  unread: number;
}

export interface CreateSupportThreadRequest {
  subject?: string;
  body: string;
}

/** Tiêu đề từ tin nhắn đầu tiên: một dòng, cắt ở SUPPORT_SUBJECT_MAX ký tự. */
export function supportSubject(subject: string | undefined, body: string): string {
  const raw = (subject?.trim() || body.trim()).replace(/\s+/g, " ");
  return raw.length > SUPPORT_SUBJECT_MAX ? `${raw.slice(0, SUPPORT_SUBJECT_MAX - 1)}…` : raw;
}
