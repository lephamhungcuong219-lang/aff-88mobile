"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { FINISHED_RUN_STATUSES, type RunDetailDto, type RunEvent, type StepKey } from "@media/shared";
import { api } from "./api";

export interface LogLine {
  line: string;
  stream: "stdout" | "stderr";
}

const MAX_LIVE_LINES = 1000;

/**
 * Trạng thái realtime của một run qua SSE (`/api/runs/:id/events`).
 * Sự kiện đầu tiên (và sau mỗi lần kết nối lại) là snapshot toàn bộ run.
 */
export function useRunEvents(id: number, initial: RunDetailDto | null = null) {
  // `initial`: chi tiết đã tải trước (client/run-cache.ts), hiện ngay trong lúc chờ snapshot đầu tiên của SSE
  const [run, setRun] = useState<RunDetailDto | null>(initial);
  const [error, setError] = useState<string | null>(null);
  const [connected, setConnected] = useState(false);
  const [logs, setLogs] = useState<Partial<Record<StepKey, LogLine[]>>>({});

  useEffect(() => {
    const source = new EventSource(`/api/runs/${id}/events`);
    source.onopen = () => setConnected(true);
    source.onerror = () => setConnected(false);
    // Nest gửi lỗi (ví dụ run không tồn tại) dưới dạng sự kiện "error" có data
    source.addEventListener("error", (e) => {
      const data = (e as MessageEvent).data;
      if (typeof data === "string" && data) {
        setError(data);
        source.close();
      }
    });
    source.onmessage = (message) => {
      if (!message.data) return;
      const event = JSON.parse(message.data) as RunEvent;
      switch (event.type) {
        case "snapshot":
          setRun(event.run);
          setError(null);
          break;
        case "run":
          setRun((r) => {
            // vừa kết thúc: tải lại chi tiết để có số lần chạy bước Gemini (retry) mới nhất
            if (r && !FINISHED_RUN_STATUSES.includes(r.status) && FINISHED_RUN_STATUSES.includes(event.run.status)) {
              void api.run(id).then(setRun, () => {});
            }
            return r ? { ...r, ...event.run } : r;
          });
          break;
        case "step":
          setRun((r) => (r ? { ...r, steps: r.steps.map((s) => (s.key === event.step.key ? event.step : s)) } : r));
          break;
        case "log":
          setLogs((all) => {
            const lines = [...(all[event.step] ?? []), { line: event.line, stream: event.stream }];
            return { ...all, [event.step]: lines.length > MAX_LIVE_LINES ? lines.slice(-MAX_LIVE_LINES) : lines };
          });
          break;
      }
    };
    return () => source.close();
  }, [id]);

  /** Sau khi gọi API (huỷ, ...) mà muốn có ngay dữ liệu mới, không đợi SSE. */
  const replace = useCallback((next: RunDetailDto) => setRun(next), []);
  /** Chi tiết tải trước về sớm hơn snapshot SSE: dùng tạm, không ghi đè dữ liệu SSE đã có. */
  const setInitial = useCallback((next: RunDetailDto) => setRun((cur) => cur ?? next), []);
  return { run, error, connected, logs, replace, setInitial };
}

/** Thời điểm hiện tại, cập nhật mỗi giây khi `active` (đồng hồ của bước đang chạy). */
export function useNow(active: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);
  useEffect(() => {
    if (!active) return;
    setNow(Date.now());
    timer.current = setInterval(() => setNow(Date.now()), 1000);
    return () => {
      if (timer.current) clearInterval(timer.current);
    };
  }, [active]);
  return now;
}
