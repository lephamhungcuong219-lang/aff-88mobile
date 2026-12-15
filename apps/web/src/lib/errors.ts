import type { ErrorParams } from "@media/shared";
import { ApiError } from "@/client/api";
import type { Dict } from "@/i18n/en";

export interface ErrorInfo {
  code: string;
  /** Mô tả lỗi theo ngôn ngữ đang dùng. */
  title: string;
  /** Cách xử lý. */
  help: string;
}

/**
 * Mã lỗi + tham số (từ post_process/errors.py hoặc API) → mô tả và cách xử lý theo ngôn ngữ đang dùng.
 * Không dùng errorMessage của server làm mô tả: đó là nội dung cho log (tiếng Anh / tiếng Việt lẫn lộn).
 */
export function describeError(t: Dict, code: string | null | undefined, params?: ErrorParams | null): ErrorInfo | null {
  if (!code) return null;
  const p = params ?? {};
  const entry = t.errors[code];
  if (!entry) return { code, title: t.errorUnknown(code), help: t.errorUnknownHelp };
  const text = (part: string | ((p: ErrorParams) => string) | undefined) => (typeof part === "function" ? part(p) : (part ?? ""));
  return { code, title: text(entry.title), help: text(entry.help) };
}

/**
 * Lỗi của một lời gọi API để hiện cho người dùng: mã lỗi có trong từ điển (E_RETRY_LIMIT...) thì dùng mô tả
 * theo ngôn ngữ, không thì dùng nội dung server trả về.
 */
export function apiErrorText(t: Dict, e: unknown): string {
  if (!(e instanceof ApiError)) return e instanceof Error ? e.message : String(e);
  if (e.status === 0) return t.common.serverDown;
  if (e.code && t.errors[e.code]) {
    // tham số đi kèm lỗi (giới hạn, số giây cần đợi...) nằm ngay trong body của phản hồi
    const params = Object.fromEntries(
      Object.entries(e.body).filter((entry): entry is [string, string | number | boolean] => ["string", "number", "boolean"].includes(typeof entry[1])),
    );
    const info = describeError(t, e.code, params)!;
    return `${info.title} ${info.help}`.trim();
  }
  return e.issues.map((i) => i.message).join(" ") || e.message;
}
