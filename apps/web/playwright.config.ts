import { defineConfig, devices } from "@playwright/test";

/**
 * Test e2e của web. API được giả lập trong từng test (page.route), nên không cần apps/api hay DB.
 * Chạy trên một bản build riêng (.next-test, cổng 3011) để không đụng bản `pnpm start` đang chạy ở cổng 3001:
 *   pnpm e2e:build      (build một lần, build lại sau khi sửa code web)
 *   pnpm test:e2e       (pnpm e2e:ui để xem và chạy từng bước, pnpm e2e:report để xem video / trace)
 *
 * Mỗi lần chạy ghi lại video, ảnh chụp và trace của từng test (test-results/, playwright-report/).
 * Ghi một quy trình mới bằng tay để thành test: `pnpm e2e:record` (Playwright codegen) rồi dán vào e2e/*.spec.ts.
 */
const PORT = Number(process.env.E2E_PORT ?? 3011);

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: true,
  retries: 0,
  // html: báo cáo có video + trace của từng test (pnpm e2e:report để mở)
  reporter: [["list"], ["html", { open: "never" }]],
  use: {
    baseURL: `http://localhost:${PORT}`,
    locale: "vi-VN",
    viewport: { width: 1280, height: 900 },
    // Ghi lại toàn bộ thao tác của mọi test, kể cả test qua: video, ảnh chụp cuối và trace (từng bước, DOM, mạng)
    video: { mode: "on", size: { width: 1280, height: 900 } },
    screenshot: "on",
    trace: "on",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"], viewport: { width: 1280, height: 900 } } }],
  webServer: {
    command: `pnpm exec next start -p ${PORT}`,
    env: { NEXT_DIST_DIR: process.env.NEXT_DIST_DIR ?? ".next-test" },
    url: `http://localhost:${PORT}`,
    reuseExistingServer: true,
    timeout: 60_000,
  },
});
