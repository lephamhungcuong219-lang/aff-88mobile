/**
 * Profile: bộ key API (Apify, Gemini) dùng khi chạy. Hiện chỉ có một profile, mọi run dùng chung;
 * key được mã hoá trong DB và không bao giờ trả về nguyên văn cho giao diện.
 */

/** Các token lưu trong profile. `env` là biến môi trường script Python đọc (nếu có). */
export const PROFILE_SECRETS = [
  {
    key: "apifyToken",
    label: "Apify token",
    help: "Dùng ở bước “Lấy thông tin video”. Lấy ở console.apify.com → Settings → API & Integrations.",
    env: null,
  },
  {
    key: "geminiApiKey",
    label: "Gemini API key",
    help: "Dùng ở các bước “Nấu các cảnh”, “Chuẩn bị nội dung thoại”, “Tạo thoại đè”. Lấy ở aistudio.google.com/apikey.",
    env: "GEMINI_API_KEY",
  },
] as const;

export type ProfileSecretKey = (typeof PROFILE_SECRETS)[number]["key"];

export interface SecretState {
  set: boolean;
  /** 4 ký tự cuối để nhận ra token, ví dụ "…a1b2". */
  hint: string | null;
}

export interface ProfileDto {
  id: number;
  name: string;
  note: string | null;
  secrets: Record<ProfileSecretKey, SecretState>;
  createdAt: string;
  updatedAt: string;
}

/** Thêm / sửa một key: `PUT /api/profile/keys/:key`. */
export interface SetProfileKeyRequest {
  value: string;
}

export function isProfileSecretKey(key: unknown): key is ProfileSecretKey {
  return PROFILE_SECRETS.some((s) => s.key === key);
}

/** Bước cần token nào (để báo lỗi sớm, rõ ràng thay vì để script tự báo). */
export const STEP_SECRETS: Partial<Record<string, ProfileSecretKey>> = {
  fetch_info: "apifyToken",
  gemini_reorder: "geminiApiKey",
  gemini_voiceover: "geminiApiKey",
  gemini_tts: "geminiApiKey",
};

export function secretLabel(key: ProfileSecretKey): string {
  return PROFILE_SECRETS.find((s) => s.key === key)?.label ?? key;
}

// ----- Kho key của Acme (chỉ admin) -----

/**
 * Trạng thái một key trong kho của Acme:
 * - active: đang dùng được
 * - cooldown: hết hạn mức (quota / rate limit), tự dùng lại sau `cooldownUntil`
 * - invalid: key bị từ chối (hết hạn, bị thu hồi, sai) — admin sửa xong thì bấm "Dùng lại"
 * - disabled: admin tắt
 */
export type AcmeKeyState = "active" | "cooldown" | "invalid" | "disabled";

export interface AcmeKeyDto {
  id: number;
  kind: ProfileSecretKey;
  label: string | null;
  hint: string;
  state: AcmeKeyState;
  enabled: boolean;
  cooldownUntil: string | null;
  invalidAt: string | null;
  lastError: { code: string | null; message: string | null; at: string } | null;
  lastUsedAt: string | null;
  uses: number;
  failures: number;
  createdAt: string;
}

/** Lỗi của một bước mà đổi sang key khác của Acme có thể chạy được. */
export const KEY_ROTATE_CODES = ["E_AUTH", "E_QUOTA_DAILY", "E_RATE_LIMIT", "E_QUOTA"] as const;
