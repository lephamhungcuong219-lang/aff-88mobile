/**
 * API giả chạy thật (cổng 4012) để xem hướng dẫn bắt buộc trên trình duyệt thật, kể cả khi đóng / mở lại trình
 * duyệt: trạng thái nằm trong process này. Không đụng apps/api hay DB.
 *
 *   node e2e/fake-api-server.ts
 *   API_URL=http://localhost:4012 NEXT_DIST_DIR=.next-e2e pnpm exec next build
 *   NEXT_DIST_DIR=.next-e2e pnpm exec next start -p 3012     → mở http://localhost:3012/runs/101/videos
 *
 * GET /__fake/state xem trạng thái; POST /__fake/reset về như mới (chưa xác nhận hướng dẫn nào).
 */
import { createServer } from "node:http";
import { FakeApi } from "./fake-api.ts";

const PORT = Number(process.env.FAKE_API_PORT ?? 4012);
// demo như tài khoản mới: có cả hướng dẫn làm quen ở trang chủ
let api = new FakeApi({ seedFeedback: true, welcome: true });

createServer(async (req, res) => {
  const { pathname, search } = new URL(req.url ?? "/", "http://localhost");
  let raw = "";
  for await (const chunk of req) raw += chunk;
  let body: unknown;
  try {
    body = raw ? JSON.parse(raw) : undefined;
  } catch {
    body = undefined;
  }
  if (pathname === "/__fake/reset" && req.method === "POST") api = new FakeApi({ seedFeedback: true, welcome: true });
  if (pathname.startsWith("/__fake/")) {
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ seen: api.seen, posts: api.posts }));
    return;
  }
  const out = api.handle({ method: req.method ?? "GET", pathname, search, body });
  res.writeHead(out.status, { "content-type": out.contentType });
  res.end(out.body);
  if (req.method === "POST") console.log(`${req.method} ${pathname} → seen=${JSON.stringify(api.seen)}`);
}).listen(PORT, () => console.log(`fake API: http://localhost:${PORT}`));
