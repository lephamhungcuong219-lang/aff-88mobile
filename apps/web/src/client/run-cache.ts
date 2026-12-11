"use client";

import type { FinalVideosDto, RunDetailDto, RunSummaryDto } from "@media/shared";
import { api } from "./api";

/**
 * Bộ nhớ tạm phía trình duyệt cho trang một run, để mở run có cảm giác tức thì:
 *
 * - Tóm tắt (RunSummaryDto) có sẵn từ trang Lịch sử: vẽ ngay đầu trang (Run #N, trạng thái, link) khi bấm vào.
 * - Tải trước chi tiết + danh sách video khi rê chuột / chạm vào một dòng (người dùng thường mất 100-300 ms
 *   từ lúc rê tới lúc bấm), nên lúc trang mở dữ liệu đã có hoặc đang về.
 *
 * Chỉ là dữ liệu ban đầu: SSE (useRunEvents) vẫn gửi trạng thái mới nhất ngay sau đó.
 */
interface Entry {
  summary?: RunSummaryDto;
  detail?: RunDetailDto;
  videos?: FinalVideosDto;
  loadingDetail?: Promise<RunDetailDto | null>;
  loadingVideos?: Promise<FinalVideosDto | null>;
  at: number;
}

const FRESH_MS = 60_000;
const entries = new Map<number, Entry>();

function entry(id: number): Entry {
  let e = entries.get(id);
  if (!e || Date.now() - e.at > FRESH_MS) {
    e = { summary: e?.summary, at: Date.now() };
    entries.set(id, e);
  }
  return e;
}

/** Ghi lại tóm tắt của các run đang hiện trong danh sách (trang Lịch sử). */
export function rememberRuns(runs: RunSummaryDto[]): void {
  for (const run of runs) entry(run.id).summary = run;
}

/** Ghi lại chi tiết run vừa có (ví dụ run vừa tạo). */
export function rememberRun(run: RunDetailDto): void {
  const e = entry(run.id);
  e.detail = run;
  e.summary = run;
}

/** Tải trước chi tiết + video của một run (rê chuột / chạm vào dòng). Gọi nhiều lần cũng chỉ tải một lần. */
export function prefetchRun(id: number): void {
  const e = entry(id);
  e.loadingDetail ??= api.run(id).then(
    (run) => ((e.detail = run), run),
    () => null,
  );
  e.loadingVideos ??= api.videos(id).then(
    (videos) => ((e.videos = videos), videos),
    () => null,
  );
}

export function cachedRun(id: number): { summary: RunSummaryDto | null; detail: RunDetailDto | null; videos: FinalVideosDto | null } {
  const e = entries.get(id);
  return { summary: e?.detail ?? e?.summary ?? null, detail: e?.detail ?? null, videos: e?.videos ?? null };
}

/** Video đang được tải trước (nếu có): trang dùng luôn kết quả này thay vì gọi lại API. */
export function pendingVideos(id: number): Promise<FinalVideosDto | null> | null {
  return entries.get(id)?.loadingVideos ?? null;
}

/** Chi tiết đang được tải trước (nếu có). */
export function pendingRun(id: number): Promise<RunDetailDto | null> | null {
  return entries.get(id)?.loadingDetail ?? null;
}

/** Rê chuột dừng trên dòng chừng này mới tải trước: lướt chuột qua danh sách không gửi hàng loạt request. */
const HOVER_INTENT_MS = 120;
const hoverTimers = new Map<number, ReturnType<typeof setTimeout>>();

/** Props cho link mở một run: tải trước khi dừng chuột ~120 ms, chạm, hoặc focus bằng bàn phím. */
export function prefetchOnIntent(id: number) {
  const cancel = () => {
    clearTimeout(hoverTimers.get(id));
    hoverTimers.delete(id);
  };
  return {
    onPointerEnter: (e: { pointerType: string }) => {
      if (e.pointerType !== "mouse") return;
      cancel();
      hoverTimers.set(id, setTimeout(() => prefetchRun(id), HOVER_INTENT_MS));
    },
    onPointerLeave: cancel,
    onTouchStart: () => prefetchRun(id),
    onFocus: () => prefetchRun(id),
  };
}
