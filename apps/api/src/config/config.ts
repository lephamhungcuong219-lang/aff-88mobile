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
  /** Số run chạy cùng lúc (ffmpeg/OpenCV rất nặng, mặc định 1). */
  concurrency: number;
  db: {
    /** Chuỗi kết nối Postgres (Supabase Session pooler). */
    url: string | null;
    schema: string;
    sslCaFile: string | null;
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
    concurrency: int(env.PIPELINE_CONCURRENCY, 1),
    db: {
      url: env.DATABASE_URL?.trim() || null,
      schema: env.DB_SCHEMA?.trim() || "media",
      sslCaFile: env.DB_SSL_CA?.trim() || (existsSync(defaultCa) ? defaultCa : null),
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
    },
    retentionSweep: flag(env.RETENTION_SWEEP),
    payments: {
      bank: bankInfo(env),
      sepayApiKey: env.SEPAY_WEBHOOK_APIKEY?.trim() || null,
    },
  };
}

export const APP_CONFIG = Symbol("APP_CONFIG");
