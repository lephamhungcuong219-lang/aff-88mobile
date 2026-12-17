/**
 * Các bước của quy trình, theo đúng thứ tự chạy.
 * Tên hiển thị giữ như các node trong workflow n8n cũ (flows/88mobile_core.json).
 */
export const STEPS = [
  { key: "make_dir", label: "Tạo thư mục lưu trữ", resource: "light" },
  { key: "fetch_info", label: "Lấy thông tin video", resource: "apify" },
  { key: "download_media", label: "Tải video", resource: "download" },
  { key: "split_video", label: "Cắt cảnh trong video", resource: "cpu" },
  { key: "compress_clips", label: "Nén cảnh và chuẩn bị thông tin", resource: "cpu" },
  { key: "gemini_reorder", label: "Nấu các cảnh", resource: "gemini" },
  { key: "remove_captions", label: "Dò caption của clips", resource: "cpu" },
  { key: "render_videos", label: "Ghép các clips đã nấu thành video", resource: "cpu" },
  { key: "gemini_voiceover", label: "Chuẩn bị nội dung thoại", resource: "gemini" },
  { key: "gemini_tts", label: "Tạo thoại đè", resource: "gemini" },
  { key: "compose_videos", label: "Ghép thoại vào video và hoàn tất", resource: "cpu" },
] as const;

/**
 * Tài nguyên mỗi bước cần (xếp lịch theo task, không theo run):
 * - cpu: ffmpeg / OpenCV, chiếm một suất CPU (số suất = "số task CPU cùng lúc" ở admin → Hệ thống).
 * - gemini / apify / download: chủ yếu chờ mạng, không tính vào suất CPU; giới hạn số lần gọi cùng lúc theo dịch vụ.
 *   gemini_reorder / gemini_tts có gọi ffmpeg nhưng chỉ vài giây (tách âm thanh, đổi tốc độ một đoạn thoại).
 * - light: việc nhỏ (tạo thư mục), chạy ngay.
 */
export type StepResource = (typeof STEPS)[number]["resource"];
/** Tài nguyên có giới hạn số task cùng lúc. */
export type SlotResource = Exclude<StepResource, "light">;
export const SLOT_RESOURCES: readonly SlotResource[] = ["cpu", "gemini", "apify", "download"];

export function stepResource(key: string): StepResource {
  return STEPS.find((s) => s.key === key)?.resource ?? "light";
}

export type StepKey = (typeof STEPS)[number]["key"];

export const STEP_KEYS: readonly StepKey[] = STEPS.map((s) => s.key);

export function stepLabel(key: string): string {
  return STEPS.find((s) => s.key === key)?.label ?? key;
}

export function isStepKey(value: unknown): value is StepKey {
  return typeof value === "string" && (STEP_KEYS as readonly string[]).includes(value);
}

/**
 * Bước có kết quả cố định, dùng lại được giữa các lần chạy (của mọi người dùng) trên cùng video gốc
 * (apps/api videos/step-cache.service.ts): cùng video + cùng tham số cắt cảnh luôn ra đúng một kết quả, vì chỉ dùng
 * ffmpeg / OpenCV, không gọi AI, không có yếu tố ngẫu nhiên.
 *
 * KHÔNG thêm bước nào phụ thuộc câu trả lời của Gemini (lên kế hoạch, dựng video theo kế hoạch, lời thoại, đọc thoại,
 * ghép cuối): AI trả lời khác nhau mỗi lần, và chính sự khác nhau đó làm video của mỗi người không trùng nhau.
 */
export const CACHEABLE_STEPS = ["split_video", "compress_clips", "remove_captions"] as const satisfies readonly StepKey[];
export type CacheableStep = (typeof CACHEABLE_STEPS)[number];

export function isCacheableStep(key: string): key is CacheableStep {
  return (CACHEABLE_STEPS as readonly string[]).includes(key);
}
