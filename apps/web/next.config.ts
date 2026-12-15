import path from "node:path";
import type { NextConfig } from "next";

/** Backend NestJS (apps/api). Trình duyệt chỉ gọi /api/* của web, Next chuyển tiếp sang đây. */
const API_URL = process.env.API_URL ?? "http://localhost:4000";

const config: NextConfig = {
  reactStrictMode: true,
  // Build thử (vd. NEXT_DIST_DIR=.next-test) ra thư mục khác để không ghi đè bản đang chạy bằng `pnpm start`
  // (ghi đè .next dưới một server đang chạy làm trang lỗi ChunkLoadError).
  distDir: process.env.NEXT_DIST_DIR || ".next",
  // Bản standalone (node .next/standalone/server.js) chỉ để đóng image Docker: build với NEXT_STANDALONE=1.
  // Chạy thường thì dùng `pnpm start` (next start), không cần standalone.
  output: process.env.NEXT_STANDALONE === "1" ? "standalone" : undefined,
  // gốc để gom file cho bản standalone: thư mục chứa cả apps/web và packages/shared, server.js nằm ở apps/web/
  outputFileTracingRoot: process.env.NEXT_STANDALONE === "1" ? path.resolve(import.meta.dirname, "../..") : undefined,
  // SSE đi qua rewrite: không nén để sự kiện tới trình duyệt ngay
  compress: false,
  async rewrites() {
    return [{ source: "/api/:path*", destination: `${API_URL}/api/:path*` }];
  },
};

export default config;
