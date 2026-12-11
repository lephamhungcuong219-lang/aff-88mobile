/** Mốc thời gian theo giờ Việt Nam (UTC+7, không đổi giờ): tuần bắt đầu thứ Hai 00:00. */
const VN_OFFSET_MS = 7 * 3_600_000;
export const DAY_MS = 86_400_000;

/** Thứ Hai 00:00 (giờ VN) của tuần chứa `now`, dạng Date (UTC) và "YYYY-MM-DD". */
export function vnWeekStart(now = new Date()): { at: Date; date: string } {
  const local = new Date(now.getTime() + VN_OFFSET_MS);
  const back = (local.getUTCDay() + 6) % 7;
  const monday = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate() - back);
  return { at: new Date(monday - VN_OFFSET_MS), date: new Date(monday).toISOString().slice(0, 10) };
}

export function vnNextWeekStart(now = new Date()): Date {
  return new Date(vnWeekStart(now).at.getTime() + 7 * DAY_MS);
}

/** Ngày 1 của tháng (giờ VN) chứa `now`. */
export function vnMonthStart(now = new Date()): Date {
  const local = new Date(now.getTime() + VN_OFFSET_MS);
  return new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), 1) - VN_OFFSET_MS);
}

export function addDays(d: Date, days: number): Date {
  return new Date(d.getTime() + days * DAY_MS);
}
