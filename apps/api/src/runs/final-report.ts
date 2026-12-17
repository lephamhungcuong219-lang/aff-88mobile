/**
 * Đọc lại báo cáo stats.txt (post_process/final_report.py) để hiện cạnh từng video thành phẩm.
 * Báo cáo nằm trong output/final nên vẫn còn sau khi "Dọn dữ liệu".
 */
export interface ReportVideo {
  index: number;
  file: string | null;
  title: string | null;
  angle: string | null;
  durationText: string | null;
  transcript: string | null;
  /** "Giọng đọc:" (báo cáo cũ không có dòng này). */
  voice: string | null;
  warnings: string[];
  /** "Đoạn trùng dài nhất với video gốc", giây. */
  sourceOverlapS: number | null;
  /** "Đoạn trùng dài nhất với các video khác": từng video, giây. */
  videoOverlaps: { index: number; seconds: number }[];
}

/** Số giây kiểu Việt ("2,83 giây") → 2.83; null nếu không đọc được. */
function seconds(text: string | null | undefined): number | null {
  const m = /(\d+(?:[.,]\d+)?)/.exec(text ?? "");
  const n = m ? Number(m[1]!.replace(",", ".")) : NaN;
  return Number.isFinite(n) ? n : null;
}

const SECTION = /^={20,}\s*\nVIDEO (\d+)\s*\n={20,}\s*$/m;

/** Thời lượng (giây) của từng video trong báo cáo, theo thứ tự video; null nếu thiếu video nào. */
export function reportDurations(text: string): number[] | null {
  const durations = parseReport(text).map((v) => seconds(v.durationText));
  return durations.length && durations.every((d): d is number => d !== null && d > 0) ? durations : null;
}

export function parseReport(text: string): ReportVideo[] {
  const body = text.replace(/^﻿/, "").replace(/\r\n/g, "\n");
  const videos: ReportVideo[] = [];
  // tách theo khối "=====\nVIDEO N\n=====", mỗi khối kéo tới khối kế tiếp
  const parts = body.split(new RegExp(SECTION.source, "m"));
  for (let i = 1; i + 1 < parts.length; i += 2) {
    const index = Number(parts[i]);
    const lines = parts[i + 1]!.split("\n");
    const value = (prefix: string) => {
      const line = lines.find((l) => l.startsWith(prefix));
      return line ? line.slice(prefix.length).trim() || null : null;
    };
    const indented = (heading: string) => {
      const start = lines.findIndex((l) => l.startsWith(heading));
      if (start < 0) return [];
      const out: string[] = [];
      for (const line of lines.slice(start + 1)) {
        if (!line.startsWith("  ")) break;
        out.push(line.trim());
      }
      return out;
    };
    const file = value("File:");
    videos.push({
      index,
      file: file && !file.startsWith("(") ? file : null,
      title: value("Tiêu đề gợi ý (do AI viết):"),
      angle: value("Nội dung:"),
      durationText: value("Thời lượng:"),
      transcript: indented("Lời thoại").join(" ") || null,
      voice: value("Giọng đọc:"),
      warnings: indented("CẦN XEM LẠI:").map((w) => w.replace(/^-\s*/, "")),
      sourceOverlapS: seconds(value("Đoạn trùng dài nhất với video gốc:")),
      videoOverlaps: indented("Đoạn trùng dài nhất với các video khác:").flatMap((line) => {
        const m = /^Video (\d+):\s*(.+)$/.exec(line);
        const s = m ? seconds(m[2]) : null;
        return m && s !== null ? [{ index: Number(m[1]), seconds: s }] : [];
      }),
    });
  }
  return videos;
}
