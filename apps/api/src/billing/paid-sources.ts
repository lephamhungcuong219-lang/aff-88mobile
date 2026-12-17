/**
 * Số dư ngăn "đã nạp" còn lại, tách theo nguồn tiền.
 *
 * Ví chỉ giữ một con số chung (paid_balance), nên phần còn lại của từng nguồn được suy ra bằng cách duyệt lại
 * sổ giao dịch (ledger) theo thứ tự thời gian với quy ước:
 * - tiêu (run, dung lượng, admin thu hồi): trừ credit admin cấp trước, rồi tới thưởng nạp, cuối cùng mới là tiền tự nạp;
 * - hoàn lại (run lỗi/huỷ, admin hoàn tiền): trả theo thứ tự ngược lại, mỗi nguồn không vượt số đã bị tiêu.
 * Nhờ vậy phần "tự nạp" còn lại không bao giờ bị báo thiếu (đó là tiền thật Acme còn nợ khách).
 */
export interface PaidSources {
  /** Tiền người dùng tự chuyển khoản. */
  user: number;
  /** Thưởng khi nạp (khuyến mãi tự động). */
  bonus: number;
  /** Admin cấp tay. */
  admin: number;
}

export interface PaidLedgerRow {
  kind: string;
  paid_delta: number;
  actor: string;
  meta: Record<string, unknown> | null;
}

const SPEND_ORDER = ["admin", "bonus", "user"] as const;

export function paidSources(rows: Iterable<PaidLedgerRow>, balance?: number): PaidSources {
  const left: PaidSources = { user: 0, bonus: 0, admin: 0 };
  const spent: PaidSources = { user: 0, bonus: 0, admin: 0 };
  for (const r of rows) {
    const delta = Number(r.paid_delta);
    if (!delta) continue;
    if (r.kind === "topup" && delta > 0) {
      const bonus = Math.min(delta, Math.max(0, Number(r.meta?.bonus ?? 0) || 0));
      left.bonus += bonus;
      left.user += delta - bonus;
    } else if (r.kind === "adjust" && r.actor === "admin" && delta > 0) {
      left.admin += delta;
    } else if (delta < 0) {
      let need = -delta;
      for (const k of SPEND_ORDER) {
        const take = Math.min(need, left[k]);
        left[k] -= take;
        spent[k] += take;
        need -= take;
      }
      // tiêu quá số đã ghi nhận (dữ liệu trước khi có sổ): coi như trừ vào tiền tự nạp
      left.user -= need;
    } else {
      // hoàn lại: trả cho tiền tự nạp trước
      let give = delta;
      for (const k of [...SPEND_ORDER].reverse()) {
        const back = Math.min(give, spent[k]);
        left[k] += back;
        spent[k] -= back;
        give -= back;
      }
      left.user += give;
    }
  }
  // số dư thật lệch với sổ (dữ liệu cũ): phần chênh tính vào tiền tự nạp, không để nguồn nào âm
  if (balance !== undefined) left.user += balance - (left.user + left.bonus + left.admin);
  if (left.user < 0) {
    const deficit = -left.user;
    left.user = 0;
    let need = deficit;
    for (const k of ["bonus", "admin"] as const) {
      const take = Math.min(need, left[k]);
      left[k] -= take;
      need -= take;
    }
  }
  return left;
}
