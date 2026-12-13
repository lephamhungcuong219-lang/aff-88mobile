/** Bảng giá MVP: lấy từ @media/shared (cùng nguồn với server). Thêm các hàm định dạng tiền. */
export {
  BONUS_CAP_BASE,
  BONUS_RATE,
  FREE_VIDEOS_FIRST_WEEK,
  KEEP_DAYS_FREE,
  KEEP_DAYS_PACK,
  KEEP_DAYS_PARTS,
  MAX_VIDEOS_PER_RUN,
  PRICE_ACME_KEYS,
  PRICE_OWN_KEYS,
  STORAGE_FREE_BYTES,
  STORAGE_PLANS,
  storagePlan,
  TOPUP_MIN,
  TOPUP_QUICK,
  WEEKLY_FREE_CREDIT,
  topupBonus,
} from "@media/shared";

/** 70000 -> "70,000đ" (cùng định dạng ở cả hai ngôn ngữ, theo thiết kế). */
export function money(v: number): string {
  const sign = v < 0 ? "−" : "";
  return `${sign}${Math.abs(Math.round(v)).toLocaleString("en-US")}đ`;
}

export function signedMoney(v: number): string {
  return v > 0 ? `+${money(v)}` : money(v);
}
