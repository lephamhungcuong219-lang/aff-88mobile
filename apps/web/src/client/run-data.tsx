"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { FINISHED_RUN_STATUSES, type FinalVideosDto, type RunSummaryDto } from "@media/shared";
import { api } from "./api";
import { useRunEvents } from "./hooks";
import { cachedRun, pendingRun, pendingVideos } from "./run-cache";

type RunData = ReturnType<typeof useRunEvents> & {
  /** Tóm tắt có ngay (từ trang Lịch sử hoặc chi tiết): đủ để vẽ đầu trang trong lúc chờ chi tiết. */
  summary: RunSummaryDto | null;
  /** Video thành phẩm; null = chưa tải xong. */
  videos: FinalVideosDto | null;
  videosError: string | null;
  /** Tải lại chi tiết run và danh sách video (sau khi dọn / xoá file...). */
  reload: () => void;
};

const RunDataContext = createContext<RunData | null>(null);

/**
 * Dữ liệu của một run, dùng chung cho các tab Tiến độ / Video / Cài đặt đã dùng (app/runs/[id]/layout.tsx).
 * Layout không bị dựng lại khi đổi tab, nên đổi tab không tải lại run.
 *
 * Để mở run có cảm giác tức thì: dùng dữ liệu đã có trong client/run-cache.ts (tóm tắt từ trang Lịch sử, chi tiết
 * và video tải trước khi rê chuột), và tải chi tiết (SSE) cùng lúc với danh sách video thay vì lần lượt.
 */
export function RunDataProvider({ id, children }: { id: number; children: ReactNode }) {
  const [cached] = useState(() => cachedRun(id));
  const events = useRunEvents(id, cached.detail);
  const { replace } = events;
  const [videos, setVideos] = useState<FinalVideosDto | null>(cached.videos);
  const [videosError, setVideosError] = useState<string | null>(null);
  const status = events.run?.status;
  const finished = !!status && FINISHED_RUN_STATUSES.includes(status);
  const cleanedAt = events.run?.cleanedAt ?? null;

  const loadVideos = useCallback(() => {
    api.videos(id).then(
      (data) => {
        setVideos(data);
        setVideosError(null);
      },
      (e: Error) => setVideosError(e.message),
    );
  }, [id]);

  // Ngay khi mở: chi tiết đang tải trước về sớm hơn SSE thì dùng luôn; video tải song song, không đợi chi tiết
  useEffect(() => {
    let live = true;
    void pendingRun(id)?.then((run) => {
      if (live && run) events.setInitial(run);
    });
    const prefetched = pendingVideos(id);
    if (prefetched) {
      void prefetched.then((data) => {
        if (!live) return;
        if (data) setVideos(data);
        else loadVideos();
      });
    } else if (!cached.videos) loadVideos();
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  // Run vừa kết thúc trong lúc đang xem, hoặc vừa dọn dữ liệu: tải lại danh sách video
  // (chỉ khi đã biết trạng thái trước đó, để lần nhận snapshot đầu tiên không tải trùng)
  const prev = useRef<{ status: string | undefined; cleanedAt: string | null }>({ status, cleanedAt });
  useEffect(() => {
    const p = prev.current;
    prev.current = { status, cleanedAt };
    if (!p.status || !status) return;
    const justFinished = !FINISHED_RUN_STATUSES.includes(p.status as never) && finished;
    if (justFinished || p.cleanedAt !== cleanedAt) loadVideos();
  }, [status, finished, cleanedAt, loadVideos]);

  const reload = useCallback(() => {
    api.run(id).then(replace, () => {});
    loadVideos();
  }, [id, replace, loadVideos]);

  const summary = events.run ?? cached.summary;
  return <RunDataContext.Provider value={{ ...events, summary, videos, videosError, reload }}>{children}</RunDataContext.Provider>;
}

export function useRunData(): RunData {
  const data = useContext(RunDataContext);
  if (!data) throw new Error("useRunData must be used inside RunDataProvider");
  return data;
}
