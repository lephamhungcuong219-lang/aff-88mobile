/**
 * Các bước của quy trình, theo đúng thứ tự chạy.
 * Tên hiển thị giữ như các node trong workflow n8n cũ (flows/88mobile_core.json).
 */
export const STEPS = [
  { key: "make_dir", label: "Tạo thư mục lưu trữ" },
  { key: "fetch_info", label: "Lấy thông tin video" },
  { key: "download_media", label: "Tải video" },
  { key: "split_video", label: "Cắt cảnh trong video" },
  { key: "compress_clips", label: "Nén cảnh và chuẩn bị thông tin" },
  { key: "gemini_reorder", label: "Nấu các cảnh" },
  { key: "remove_captions", label: "Dò caption của clips" },
  { key: "render_videos", label: "Ghép các clips đã nấu thành video" },
  { key: "gemini_voiceover", label: "Chuẩn bị nội dung thoại" },
  { key: "gemini_tts", label: "Tạo thoại đè" },
  { key: "compose_videos", label: "Ghép thoại vào video và hoàn tất" },
] as const;

export type StepKey = (typeof STEPS)[number]["key"];

export const STEP_KEYS: readonly StepKey[] = STEPS.map((s) => s.key);

export function stepLabel(key: string): string {
  return STEPS.find((s) => s.key === key)?.label ?? key;
}

export function isStepKey(value: unknown): value is StepKey {
  return typeof value === "string" && (STEP_KEYS as readonly string[]).includes(value);
}
