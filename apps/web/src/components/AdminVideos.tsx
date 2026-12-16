"use client";

/**
 * Admin → Kho video: video gốc theo awemeId (đã lưu trong kho chưa, bao nhiêu người chạy), và với từng video, các bộ tham
 * số người dùng đã thử kèm điểm (sao người dùng chấm, run thành công / lỗi vì tham số). Bộ điểm cao nhất là bộ được gợi ý
 * cho người sau (apps/api videos/suggestions.ts).
 */
import { useCallback, useEffect, useState } from "react";
import type { AdminVideoDetailDto, AdminVideoDto, ParamValues } from "@media/shared";
import { request } from "@/client/api";
import { fileSize } from "@/lib/format";

type Runner = <T>(fn: () => Promise<T>, ok?: string) => Promise<T | undefined>;

const adm = <T,>(path: string, init?: RequestInit) => request<T>(`/api/acmeemca/kratos${path}`, init);
const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString("vi-VN", { hour12: false }) : "—");
const short = (params: ParamValues) =>
  Object.entries(params)
    .map(([k, v]) => `${k}=${v === null ? "—" : String(v)}`)
    .join(" · ");

export function VideosTab({ run }: { run: Runner }) {
  const [query, setQuery] = useState("");
  const [data, setData] = useState<{ items: AdminVideoDto[]; total: number } | null>(null);
  const [open, setOpen] = useState<AdminVideoDetailDto | null>(null);
  const load = useCallback(() => {
    const sp = new URLSearchParams({ limit: "100" });
    if (query.trim()) sp.set("q", query.trim());
    void run(() => adm<{ items: AdminVideoDto[]; total: number }>(`/videos?${sp}`)).then((d) => d && setData(d));
  }, [run, query]);
  useEffect(load, [load]);
  const show = (id: string) => void run(() => adm<AdminVideoDetailDto>(`/videos/${encodeURIComponent(id)}`)).then((d) => d && setOpen(d));
  const evict = (id: string) => {
    if (!window.confirm(`Xoá file của video ${id} khỏi kho? Lần sau có người chạy video này sẽ phải tải lại.`)) return;
    void run(() => adm(`/videos/${encodeURIComponent(id)}/file`, { method: "DELETE" }), "Đã xoá file khỏi kho").then(() => {
      load();
      if (open?.awemeId === id) show(id);
    });
  };

  return (
    <section className="adm__card">
      <p className="adm__muted">
        Video tải về được giữ lâu dài trong kho (đặt tên theo awemeId): lần sau cùng video thì không gọi Apify, không tải lại. Điểm của mỗi
        bộ tham số lấy từ sao người dùng chấm sau run (phản hồi), run thành công chưa chấm và run lỗi ở bước AI vì tham số không hợp video.
      </p>
      <div className="adm__row">
        <input placeholder="awemeId hoặc tiêu đề" value={query} onChange={(e) => setQuery(e.target.value)} style={{ flex: 1 }} />
        <button type="button" className="btn btn--sm" onClick={load}>
          Tải lại
        </button>
      </div>
      {!data ? (
        <p className="adm__muted">Đang tải…</p>
      ) : (
        <table className="adm__table">
          <thead>
            <tr>
              <th>awemeId</th>
              <th>Tiêu đề</th>
              <th>Thời lượng</th>
              <th>Trong kho</th>
              <th>Run</th>
              <th>Người dùng</th>
              <th>Bộ tham số</th>
              <th>Điểm tốt nhất</th>
              <th>Dùng lần cuối</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {data.items.map((v) => (
              <tr key={v.awemeId}>
                <td>
                  <button type="button" className="link" onClick={() => show(v.awemeId)}>
                    {v.awemeId}
                  </button>
                </td>
                <td>{v.title ?? "—"}</td>
                <td>{v.durationS === null ? "—" : `${v.durationS} giây`}</td>
                <td>{v.storedAt ? `${fileSize(v.fileBytes ?? 0)}` : "chưa"}</td>
                <td>{v.runs}</td>
                <td>{v.users}</td>
                <td>{v.combos}</td>
                <td>{v.bestScore === null ? "—" : `${v.bestScore}★`}</td>
                <td>{when(v.lastUsedAt)}</td>
                <td className="adm__actions">
                  {v.storedAt && (
                    <button type="button" className="btn btn--sm btn--danger" onClick={() => evict(v.awemeId)}>
                      Xoá file
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {data && <p className="adm__muted">{data.total} video</p>}

      {open && (
        <div className="adm__card" style={{ marginTop: 16 }}>
          <div className="adm__row">
            <b style={{ flex: 1 }}>
              {open.awemeId} {open.title ? `· ${open.title}` : ""}
            </b>
            <button type="button" className="btn btn--sm" onClick={() => setOpen(null)}>
              Đóng
            </button>
          </div>
          <p className="adm__muted">
            {open.runs} run · {open.users} người dùng · {open.items.length} bộ tham số. Bộ đầu tiên (đã có run thành công, điểm từ 3) là bộ được gợi ý.
          </p>
          <table className="adm__table">
            <thead>
              <tr>
                <th>Điểm</th>
                <th>Sao TB</th>
                <th>Lượt chấm</th>
                <th>Run</th>
                <th>Thành công</th>
                <th>Lỗi vì tham số</th>
                <th>Người dùng</th>
                <th>Video TB</th>
                <th>Tham số</th>
                <th>Lần cuối</th>
              </tr>
            </thead>
            <tbody>
              {open.items.map((c, i) => (
                <tr key={i}>
                  <td>{c.score}</td>
                  <td>{c.avgRating ?? "—"}</td>
                  <td>{c.ratings}</td>
                  <td>{c.runs}</td>
                  <td>{c.successes}</td>
                  <td>{c.fitFailures}</td>
                  <td>{c.users}</td>
                  <td>{c.avgVideos ?? "—"}</td>
                  <td style={{ fontSize: 12, wordBreak: "break-word" }}>{short(c.params)}</td>
                  <td>{when(c.lastAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
