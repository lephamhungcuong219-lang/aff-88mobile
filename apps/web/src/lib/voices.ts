/** Giọng Gemini TTS (tên + tính chất), theo thiết kế panel "Process settings". 3 giọng đầu hiện sẵn. */
export const VOICES: { name: string; en: string; vi: string }[] = [
  { name: "Puck", en: "Upbeat", vi: "Sôi nổi" },
  { name: "Zephyr", en: "Bright", vi: "Tươi sáng" },
  { name: "Charon", en: "Informative", vi: "Rõ ràng, thông tin" },
  { name: "Kore", en: "Firm", vi: "Chắc chắn" },
  { name: "Fenrir", en: "Excitable", vi: "Hào hứng" },
  { name: "Leda", en: "Youthful", vi: "Trẻ trung" },
  { name: "Orus", en: "Firm", vi: "Chắc chắn" },
  { name: "Aoede", en: "Breezy", vi: "Nhẹ nhàng" },
  { name: "Callirrhoe", en: "Easy-going", vi: "Thoải mái" },
  { name: "Autonoe", en: "Bright", vi: "Tươi sáng" },
  { name: "Enceladus", en: "Breathy", vi: "Hơi thở nhẹ" },
  { name: "Iapetus", en: "Clear", vi: "Trong trẻo" },
  { name: "Umbriel", en: "Easy-going", vi: "Thoải mái" },
  { name: "Algieba", en: "Smooth", vi: "Mượt mà" },
  { name: "Despina", en: "Smooth", vi: "Mượt mà" },
  { name: "Erinome", en: "Clear", vi: "Trong trẻo" },
  { name: "Algenib", en: "Gravelly", vi: "Khàn" },
  { name: "Rasalgethi", en: "Informative", vi: "Rõ ràng, thông tin" },
  { name: "Laomedeia", en: "Upbeat", vi: "Sôi nổi" },
  { name: "Achernar", en: "Soft", vi: "Mềm mại" },
  { name: "Alnilam", en: "Firm", vi: "Chắc chắn" },
  { name: "Schedar", en: "Even", vi: "Đều đặn" },
  { name: "Gacrux", en: "Mature", vi: "Trưởng thành" },
  { name: "Pulcherrima", en: "Forward", vi: "Mạnh dạn" },
  { name: "Achird", en: "Friendly", vi: "Thân thiện" },
  { name: "Zubenelgenubi", en: "Casual", vi: "Tự nhiên" },
  { name: "Vindemiatrix", en: "Gentle", vi: "Dịu dàng" },
  { name: "Sadachbia", en: "Lively", vi: "Sống động" },
  { name: "Sadaltager", en: "Knowledgeable", vi: "Hiểu biết" },
  { name: "Sulafat", en: "Warm", vi: "Ấm áp" },
];

export const FEATURED_VOICES = 3;

export function parseVoices(value: unknown): string[] {
  return String(value ?? "")
    .split(",")
    .map((v) => v.trim())
    .filter(Boolean);
}
