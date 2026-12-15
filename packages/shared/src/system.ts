/**
 * Vận hành: hàng đợi xử lý, sự kiện hệ thống (lỗi, cảnh báo), tình trạng máy chủ. Dùng cho trang admin → Hệ thống.
 */

import type { SlotResource } from "./steps.js";

export interface SystemEventDto {
  id: number;
  level: "error" | "warn";
  /** Loại sự cố, ví dụ http.5xx, run.failed, disk.low, queue.wait, acme.cap. */
  kind: string;
  message: string;
  detail: Record<string, unknown>;
  /** Số lần lặp lại (gộp theo cùng sự cố khi chưa xử lý). */
  count: number;
  firstAt: string;
  lastAt: string;
  /** Lần gửi cảnh báo gần nhất (null: chưa gửi, ví dụ chưa cấu hình kênh). */
  alertedAt: string | null;
  resolvedAt: string | null;
}

export interface SystemEventListDto {
  items: SystemEventDto[];
  total: number;
  open: number;
  /** Kênh cảnh báo đang bật: telegram, webhook. Rỗng = chỉ lưu ở trang admin. */
  channels: string[];
}

export interface QueueRunDto {
  id: number;
  userId: number | null;
  status: "queued" | "running";
  createdAt: string;
  startedAt: string | null;
  currentStep: string | null;
  /** Số lần server khởi động lại giữa chừng và run được chạy tiếp. */
  restarts: number;
}

/** Một task (một bước của một run) đang giữ hoặc đang chờ suất tài nguyên. */
export interface QueueTaskDto {
  runId: number;
  userId: number | null;
  step: string;
  resource: SlotResource;
  /** Lúc bắt đầu chờ (task đang chờ) hoặc lúc nhận suất (task đang chạy). */
  since: string;
  /** Vị trí trong hàng chờ của tài nguyên này (1 = chạy tiếp theo); null với task đang chạy. */
  position: number | null;
}

export interface SlotPoolDto {
  resource: SlotResource;
  /** Số task cùng lúc tối đa. */
  capacity: number;
  running: QueueTaskDto[];
  waiting: QueueTaskDto[];
}

/** Vị trí chờ của một run (GET /api/runs/:id/queue). */
export type RunQueueDto =
  /** Run chưa được nhận (đang chờ trong hàng đợi run). */
  | { kind: "run"; position: number }
  /** Run đang chạy, bước hiện tại đang chờ suất tài nguyên. */
  | { kind: "step"; step: string; resource: SlotResource; position: number };

export interface SystemStatusDto {
  queue: {
    /** Server này đang giữ hàng đợi (chỉ một server chạy run một lúc). */
    leader: boolean;
    worker: boolean;
    /** Số task CPU (ffmpeg / OpenCV) chạy cùng lúc đang áp dụng (0 = tạm dừng). */
    concurrency: number;
    /** Mặc định từ biến môi trường PIPELINE_CONCURRENCY (khi admin chưa đặt). */
    concurrencyDefault: number;
    running: QueueRunDto[];
    queued: QueueRunDto[];
    /** Số lần chạy chưa xong tối đa mỗi tài khoản (mặc định, tài khoản có thể có mức riêng). */
    maxActiveRunsPerUser: number;
    /** Số luồng ffmpeg mỗi task CPU đang dùng. */
    ffmpegThreads: number;
    /** Số run được nhận chạy cùng lúc tối đa (PIPELINE_MAX_RUNS); suất CPU mới là giới hạn thật. */
    maxRuns: number;
    /** Suất tài nguyên: CPU (capacity = concurrency) và giới hạn gọi Gemini / Apify / tải video. */
    pools: SlotPoolDto[];
  };
  host: {
    cpus: number;
    loadAvg: number[];
    memTotalBytes: number;
    memFreeBytes: number;
    diskFreeBytes: number | null;
    diskTotalBytes: number | null;
    uptimeS: number;
  };
  /** Gợi ý số task CPU chạy cùng lúc theo phần cứng (RAM và số lõi). */
  recommendedConcurrency: number;
}

/** RAM cao nhất một run cần (ghép video 4K ~1,5–2,4 GB, cộng Python / OpenCV). */
export const RUN_PEAK_RAM_BYTES = 2.5 * 1024 ** 3;
/** Số lõi CPU nên dành cho mỗi run để ffmpeg không tranh nhau quá mức. */
export const RUN_CORES = 4;

/** Số run chạy cùng lúc nên đặt cho máy này: giới hạn bởi RAM (chừa 1,5 GB cho hệ thống) và số lõi. */
export function recommendedConcurrency(cpus: number, memTotalBytes: number): number {
  const byRam = Math.floor((memTotalBytes - 1.5 * 1024 ** 3) / RUN_PEAK_RAM_BYTES);
  const byCpu = Math.floor(cpus / RUN_CORES);
  return Math.max(1, Math.min(byRam, Math.max(1, byCpu)));
}
