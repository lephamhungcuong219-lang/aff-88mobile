import { test as base, expect, type Browser, type BrowserContext, type Page } from "@playwright/test";
import { FakeApi, type FakeOptions } from "./fake-api.ts";

export { expect };

/** Nối mọi request /api/** của context vào backend giả. */
export async function connect(context: BrowserContext, api: FakeApi): Promise<void> {
  await context.addCookies([{ name: "acme_locale", value: "vi", url: base.info().project.use.baseURL! }]);
  await context.route("**/api/**", (route) => {
    const req = route.request();
    const url = new URL(req.url());
    let body: unknown;
    try {
      body = req.postDataJSON();
    } catch {
      body = undefined;
    }
    return route.fulfill(api.handle({ method: req.method(), pathname: url.pathname, search: url.search, body }));
  });
}

/**
 * Một "lần mở trình duyệt": context mới (không còn gì trong trang hay sessionStorage), cùng backend giả.
 * Ghi video và trace như context mặc định của test (xem playwright.config.ts).
 */
export async function openBrowser(browser: Browser, api: FakeApi): Promise<{ context: BrowserContext; page: Page }> {
  const info = base.info();
  const context = await browser.newContext({
    ...info.project.use,
    recordVideo: { dir: info.outputPath("videos"), size: { width: 1280, height: 900 } },
  });
  await connect(context, api);
  return { context, page: await context.newPage() };
}

/** Test có sẵn `api` (backend giả mới mỗi test) và `page` đã nối vào nó. Đổi trạng thái đầu bằng `test.use({ fake })`. */
export const test = base.extend<{ fake: FakeOptions; api: FakeApi }>({
  fake: [{}, { option: true }],
  api: async ({ fake }, use) => {
    await use(new FakeApi(fake));
  },
  page: async ({ page, api }, use) => {
    await connect(page.context(), api);
    await use(page);
  },
});
