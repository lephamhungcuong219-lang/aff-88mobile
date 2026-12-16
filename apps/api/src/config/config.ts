import { existsSync } from "node:fs";
import path from "node:path";

/** Thư mục gốc của repo (chứa post_process/, media/, certs/): apps/api/{src,dist}/config -> ../../../.. */
const DEFAULT_REPO_ROOT = path.resolve(import.meta.dirname, "../../../..");

export interface AppConfig {
  port: number;
  host: string;
  /** Origin của giao diện web khi chạy dev ở cổng khác (CORS). Rỗng = không bật CORS. */
  corsOrigins: string[];
  /** Thư mục chứa post_process/ (cwd + PYTHONPATH khi chạy script). */
  postProcessRoot: string;
  /** Python để chạy `python -m post_process.<script>`. */
  pythonBin: string;
  /** /data/media trong container, ./media khi chạy local. */
  mediaRoot: string;
  jobsRoot: string;
  /**
   * Số task CPU (bước ffmpeg / OpenCV) chạy cùng lúc (mặc định 1; 0 = tạm dừng hàng đợi). Bước chờ AI / mạng không
   * tính vào đây. Admin đổi được lúc đang chạy (app_settings
   * `pipelineConcurrency`), giá trị này chỉ là mặc định khi admin chưa đặt.
   */
  concurrency: number;
  /** Server này có chạy hàng đợi không (PIPELINE_WORKER=0: chỉ phục vụ API, ví dụ khi chạy test hay bản thứ hai). */
  pipelineWorker: boolean;
  /** Số lần chạy chưa xong (đang chờ + đang chạy) tối đa của một tài khoản, khi tài khoản chưa có mức riêng. */
  maxActiveRunsPerUser: number;
  /** Số lần tự chạy tiếp một run sau khi server khởi động lại giữa chừng; quá số này thì đánh dấu gián đoạn. */
  maxAutoResume: number;
  /** Số luồng ffmpeg mỗi task CPU (0 = tự chia: số lõi CPU / số task CPU cùng lúc). */
  ffmpegThreads: number;
  /** Số run được nhận chạy cùng lúc tối đa (PIPELINE_MAX_RUNS). Giới hạn thật nằm ở suất CPU / dịch vụ. */
  maxRuns: number;
  /** Số lần gọi cùng lúc của mỗi dịch vụ chờ mạng (không tính vào suất CPU). */
  slotLimits: { gemini: number; apify: number; download: number };
  /** Giới hạn số request theo IP (RATE_LIMIT=0 để tắt, ví dụ khi chạy e2e). */
  rateLimit: boolean;
  alerts: {
    /** Nhãn môi trường trong tin cảnh báo (production / staging...). */
    env: string;
    telegram: { token: string; chatId: string } | null;
    /** Webhook nhận JSON { text, content } (Slack / Discord / Google Chat đều đọc được). */
    webhookUrl: string | null;
    /** Cảnh báo khi ổ chứa media còn ít hơn chừng này GB. */
    diskFreeMinGb: number;
    /** Cảnh báo khi run đầu hàng đợi đã chờ quá chừng này phút. */
    queueWaitMin: number;
  };
  db: {
    /** Chuỗi kết nối Postgres (Supabase Session pooler). */
    url: string | null;
    schema: string;
    /** null = không dùng SSL (DB_SSL=0, ví dụ Postgres trong Docker khi chạy test). */
    sslCaFile: string | null;
    ssl: boolean;
    poolSize: number;
  };
  /** Khoá mã hoá token trong profile (APP_SECRET). Đổi khoá = phải nhập lại token. */
  appSecret: string | null;
  apify: {
    actorId: string;
    memoryMb: number;
    timeoutS: number;
  };
  /** Backdoor cho dev (/api/acmeemca/kratos): rỗng = tắt hẳn. */
  adminToken: string | null;
  /**
   * Công cụ staging: đăng nhập dev bằng email (thay Google), OTP trả mã trong phản hồi (chưa gửi SMS),
   * nút "Mô phỏng đã nhận tiền". TUYỆT ĐỐI không bật ở production.
   */
  stagingTools: boolean;
  auth: {
    cookieSecure: boolean;
    sessionDays: number;
    /** Đăng nhập Google (OAuth code + PKCE). null: chưa cấu hình GOOGLE_CLIENT_ID / SECRET hoặc địa chỉ công khai. */
    google: GoogleOAuthConfig | null;
  };
  /** Tự xoá video hết hạn lưu và đóng đơn nạp quá hạn (mỗi giờ). */
  retentionSweep: boolean;
  payments: {
    bank: { name: string; code: string; account: string; holder: string } | null;
    /** SePay webhook xác thực bằng header `Authorization: Apikey <key>`. */
    sepayApiKey: string | null;
  };
}

/**
 * Chạy local: đọc .env ở thư mục gốc repo (cùng file với docker compose).
 * Trong container, biến môi trường đã có sẵn nên bỏ qua.
 */
export function loadDotEnv(repoRoot = process.env.REPO_ROOT ?? DEFAULT_REPO_ROOT): void {
  const file = path.join(repoRoot, ".env");
  if (existsSync(file)) process.loadEnvFile(file);
}

function list(raw: string | undefined): string[] {
  return (raw ?? "").split(",").map((s) => s.trim()).filter(Boolean);
}

function int(raw: string | undefined, fallback: number): number {
  const n = Number(raw);
  return Number.isInteger(n) && n > 0 ? n : fallback;
}

/** Số nguyên >= 0 (0 có nghĩa), không thì fallback. */
function count(raw: string | undefined, fallback: number): number {
  const n = Number(raw);
  return raw?.trim() && Number.isInteger(n) && n >= 0 ? n : fallback;
}

/** Bật mặc định; chỉ tắt khi đặt rõ 0 / false / off. */
function onByDefault(raw: string | undefined): boolean {
  return !/^(0|false|no|off)$/i.test(raw?.trim() ?? "");
}

function flag(raw: string | undefined): boolean {
  return /^(1|true|yes|on)$/i.test(raw?.trim() ?? "");
}

/** Tài khoản nhận tiền VietQR (staging: tài khoản test tạo trong SePay Test mode). */
function bankInfo(env: NodeJS.ProcessEnv): AppConfig["payments"]["bank"] {
  const account = env.VIETQR_ACCOUNT?.trim() || env.SEPAY_TEST_ACCOUNT?.trim();
  if (!account) return null;
  const code = env.VIETQR_BANK_CODE?.trim() || env.SEPAY_TEST_BANK?.trim() || "MBBank";
  return {
    code,
    name: env.VIETQR_BANK_NAME?.trim() || code,
    account,
    holder: env.VIETQR_HOLDER?.trim() || "ACME",
  };
}

function defaultPython(root: string): string {
  // uv venv ở thư mục gốc khi chạy local (Windows / Linux)
  for (const candidate of [".venv/Scripts/python.exe", ".venv/bin/python"]) {
    const full = path.join(root, candidate);
    if (existsSync(full)) return full;
  }
  return "python";
}

export interface GoogleOAuthConfig {
  clientId: string;
  clientSecret: string;
  /** <PUBLIC_URL>/api/auth/google/callback: phải khai báo đúng chuỗi này trong Google Cloud Console. */
  redirectUri: string;
  authUrl: string;
  tokenUrl: string;
}

/** Địa chỉ công khai của web: PUBLIC_URL, không thì https://APP_HOST. */
function publicUrl(env: NodeJS.ProcessEnv): string | null {
  const raw = env.PUBLIC_URL?.trim() || (env.APP_HOST?.trim() ? `https://${env.APP_HOST.trim()}` : "");
  return raw ? raw.replace(/\/+$/, "") : null;
}

function googleConfig(env: NodeJS.ProcessEnv): GoogleOAuthConfig | null {
  const clientId = env.GOOGLE_CLIENT_ID?.trim();
  const clientSecret = env.GOOGLE_CLIENT_SECRET?.trim();
  const base = publicUrl(env);
  if (!clientId || !clientSecret || !base) return null;
  return {
    clientId,
    clientSecret,
    redirectUri: `${base}/api/auth/google/callback`,
    // đổi được chỉ để test dựng máy chủ Google giả
    authUrl: env.GOOGLE_AUTH_URL?.trim() || "https://accounts.google.com/o/oauth2/v2/auth",
    tokenUrl: env.GOOGLE_TOKEN_URL?.trim() || "https://oauth2.googleapis.com/token",
  };
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const repoRoot = path.resolve(env.REPO_ROOT ?? DEFAULT_REPO_ROOT);
  const postProcessRoot = path.resolve(env.POST_PROCESS_ROOT ?? repoRoot);
  const mediaRoot = path.resolve(env.MEDIA_ROOT ?? path.join(repoRoot, "media"));
  const defaultCa = path.join(repoRoot, "certs/prod-ca-2021.crt");

  return {
    port: int(env.API_PORT, 4000),
    host: env.API_HOST ?? "0.0.0.0",
    corsOrigins: list(env.CORS_ORIGINS),
    postProcessRoot,
    pythonBin: env.PYTHON_BIN?.trim() || defaultPython(repoRoot),
    mediaRoot,
    jobsRoot: path.join(mediaRoot, "jobs"),
    concurrency: count(env.PIPELINE_CONCURRENCY, 1),
    pipelineWorker: onByDefault(env.PIPELINE_WORKER),
    maxActiveRunsPerUser: int(env.MAX_ACTIVE_RUNS_PER_USER, 2),
    maxAutoResume: count(env.PIPELINE_MAX_AUTO_RESUME, 2),
    ffmpegThreads: count(env.FFMPEG_THREADS, 0),
    maxRuns: Math.max(1, int(env.PIPELINE_MAX_RUNS, 10)),
    slotLimits: {
      gemini: Math.max(1, int(env.GEMINI_CONCURRENCY, 10)),
      apify: Math.max(1, int(env.APIFY_CONCURRENCY, 4)),
      download: Math.max(1, int(env.DOWNLOAD_CONCURRENCY, 4)),
    },
    rateLimit: onByDefault(env.RATE_LIMIT),
    alerts: {
      env: env.ALERT_ENV?.trim() || (flag(env.STAGING_TOOLS) ? "staging" : "production"),
      telegram: env.TELEGRAM_BOT_TOKEN?.trim() && env.TELEGRAM_CHAT_ID?.trim()
        ? { token: env.TELEGRAM_BOT_TOKEN.trim(), chatId: env.TELEGRAM_CHAT_ID.trim() }
        : null,
      webhookUrl: env.ALERT_WEBHOOK_URL?.trim() || null,
      diskFreeMinGb: count(env.ALERT_DISK_FREE_GB, 10),
      queueWaitMin: count(env.ALERT_QUEUE_WAIT_MIN, 30),
    },
    db: {
      url: env.DATABASE_URL?.trim() || null,
      schema: env.DB_SCHEMA?.trim() || "media",
      sslCaFile: env.DB_SSL_CA?.trim() || (existsSync(defaultCa) ? defaultCa : null),
      ssl: onByDefault(env.DB_SSL),
      poolSize: int(env.DB_POOL_SIZE, 5),
    },
    appSecret: env.APP_SECRET?.trim() || null,
    apify: {
      // Douyin Video Downloader & Scraper - No Watermark (hgservices/douyin-scraper), như workflow n8n cũ
      actorId: env.APIFY_ACTOR_ID?.trim() || "NaJlT9yHmCzCyHHuC",
      memoryMb: int(env.APIFY_MEMORY_MB, 4096),
      timeoutS: int(env.APIFY_TIMEOUT_S, 300),
    },
    adminToken: env.ADMIN_TOKEN?.trim() || null,
    stagingTools: flag(env.STAGING_TOOLS),
    auth: {
      cookieSecure: flag(env.COOKIE_SECURE),
      sessionDays: int(env.SESSION_DAYS, 30),
      google: googleConfig(env),
    },
    retentionSweep: flag(env.RETENTION_SWEEP),
    payments: {
      bank: bankInfo(env),
      sepayApiKey: env.SEPAY_WEBHOOK_APIKEY?.trim() || null,
    },
  };
}

export const APP_CONFIG = Symbol("APP_CONFIG");
