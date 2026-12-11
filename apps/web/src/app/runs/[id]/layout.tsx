import type { ReactNode } from "react";
import { RunDataProvider } from "@/client/run-data";

/** Giữ dữ liệu run (SSE + video) khi đổi giữa tab Tiến độ và tab Video / Cài đặt đã dùng. */
export default async function RunLayout({ children, params }: { children: ReactNode; params: Promise<{ id: string }> }) {
  const { id } = await params;
  const runId = Number(id);
  // id sai: để page.tsx trả 404
  if (!Number.isSafeInteger(runId) || runId <= 0) return children;
  return (
    <RunDataProvider key={runId} id={runId}>
      {children}
    </RunDataProvider>
  );
}
