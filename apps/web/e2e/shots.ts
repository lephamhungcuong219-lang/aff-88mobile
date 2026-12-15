/**
 * Chụp ảnh minh hoạ (có đánh dấu số + khung đỏ) cho trang Miễn trừ trách nhiệm và tài liệu nội bộ.
 * Dùng backend giả (FakeApi, chặn /api/** trong trình duyệt) trên bản web đang chạy:
 *
 *   node e2e/fake-api-server.ts & pnpm e2e:demo && NEXT_DIST_DIR=.next-e2e pnpm exec next start -p 3012
 *   node e2e/shots.ts [baseURL=http://localhost:3012]
 *
 * Ảnh ghi vào public/guide-shots/*.png (trang Docs dùng /guide-shots/<tên>.png).
 */
import { mkdirSync } from "node:fs";
import path from "node:path";
import { chromium, type Page } from "@playwright/test";
import { GUIDE_KEYS, type GuideKey } from "@media/shared";
import { FakeApi, type FakeOptions } from "./fake-api.ts";

const BASE = process.argv[2] ?? "http://localhost:3012";
const OUT = path.resolve(import.meta.dirname, "../public/guide-shots");
mkdirSync(OUT, { recursive: true });

type Mark = { sel: string; n: number; label: string; side?: "left" | "right" | "top" | "bottom"; nth?: number };

/** Vẽ khung + số + nhãn lên trang (lớp trên cùng, không bắt chuột). */
async function annotate(page: Page, marks: Mark[]) {
  await page.evaluate((marks) => {
    document.querySelectorAll(".shot-mark").forEach((e) => e.remove());
    for (const m of marks) {
      const el = document.querySelectorAll<HTMLElement>(m.sel)[m.nth ?? 0];
      if (!el) throw new Error(`không thấy ${m.sel}`);
      const r = el.getBoundingClientRect();
      const box = document.createElement("div");
      box.className = "shot-mark";
      Object.assign(box.style, {
        position: "fixed",
        left: `${r.left - 6}px`,
        top: `${r.top - 6}px`,
        width: `${r.width + 12}px`,
        height: `${r.height + 12}px`,
        border: "3px solid #e11d48",
        borderRadius: "10px",
        boxShadow: "0 0 0 4px rgba(225,29,72,.18)",
        zIndex: "9999",
        pointerEvents: "none",
      });
      const tag = document.createElement("div");
      tag.className = "shot-mark";
      const side = m.side ?? "right";
      tag.innerHTML = `<b style="display:inline-flex;align-items:center;justify-content:center;width:24px;height:24px;border-radius:999px;background:#e11d48;color:#fff;font:700 13px system-ui;flex-shrink:0">${m.n}</b><span>${m.label}</span>`;
      Object.assign(tag.style, {
        position: "fixed",
        display: "flex",
        alignItems: "center",
        gap: "8px",
        maxWidth: "260px",
        padding: "6px 10px 6px 6px",
        borderRadius: "999px",
        background: "#fff",
        border: "2px solid #e11d48",
        color: "#9f1239",
        font: "600 13px/1.3 system-ui, sans-serif",
        boxShadow: "0 6px 16px rgba(0,0,0,.18)",
        zIndex: "10000",
        pointerEvents: "none",
      });
      document.body.appendChild(box);
      document.body.appendChild(tag);
      const t = tag.getBoundingClientRect();
      const clampX = (x: number) => Math.max(8, Math.min(x, innerWidth - t.width - 8));
      const clampY = (y: number) => Math.max(8, Math.min(y, innerHeight - t.height - 8));
      const pos =
        side === "right"
          ? { x: r.right + 14, y: r.top + r.height / 2 - t.height / 2 }
          : side === "left"
            ? { x: r.left - t.width - 14, y: r.top + r.height / 2 - t.height / 2 }
            : side === "top"
              ? { x: r.left, y: r.top - t.height - 14 }
              : { x: r.left, y: r.bottom + 14 };
      tag.style.left = `${clampX(pos.x)}px`;
      tag.style.top = `${clampY(pos.y)}px`;
    }
  }, marks);
}

async function open(seen: GuideKey[], setup?: (api: FakeApi) => void, opts?: FakeOptions) {
  const api = new FakeApi(opts);
  api.seen = [...seen];
  setup?.(api);
  const context = await browser.newContext({ viewport: { width: 1280, height: 860 }, deviceScaleFactor: 1, locale: "vi-VN" });
  await context.addCookies([{ name: "acme_locale", value: "vi", url: BASE }]);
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
  const page = await context.newPage();
  return { api, page, close: () => context.close() };
}

async function shot(page: Page, name: string) {
  await page.waitForTimeout(250);
  await page.screenshot({ path: path.join(OUT, `${name}.png`) });
  console.log(`✓ ${name}.png`);
}

const pop = (page: Page) => page.locator(".guide__pop");
const ALL = [...GUIDE_KEYS];
const browser = await chromium.launch();

try {
  // 1. Lần đầu: hướng dẫn cảnh báo trùng video gốc (bước 1/3)
  {
    const { page, close } = await open([]);
    await page.goto(`${BASE}/runs/101/videos`);
    await pop(page).waitFor();
    await annotate(page, [
      { sel: ".guide__pop", n: 1, label: "Hướng dẫn bắt buộc: khoá cả trang", side: "left" },
      { sel: '[data-guide="overlap-source"]', n: 2, label: "Số giây vượt mức (màu đỏ)", side: "left" },
      { sel: ".guide__pop .btn", n: 3, label: "Bấm = xác nhận đã đọc, đã hiểu", side: "left" },
    ]);
    await shot(page, "overlap-first");
    // bước 3/3: chỉ tới chỗ gửi phản hồi
    await pop(page).getByRole("button", { name: "Tiếp" }).click();
    await pop(page).getByRole("button", { name: "Tiếp" }).click();
    await pop(page).getByText("Bạn nghĩ sao về cảnh báo này?").waitFor();
    await annotate(page, [
      { sel: '[data-guide="video-feedback"]', n: 1, label: "Chỗ gửi phản hồi về cảnh báo", side: "left" },
      { sel: ".guide__pop .btn", n: 2, label: "“Để sau” cũng là đã xác nhận", nth: 0, side: "left" },
      { sel: ".guide__pop .btn--primary", n: 3, label: "Mở form phản hồi", side: "top" },
    ]);
    await shot(page, "overlap-feedback-step");
    await close();
  }

  // 2. Các lần sau: chỉ còn màu đỏ
  {
    const { page, close } = await open(ALL);
    await page.goto(`${BASE}/runs/101/videos`);
    await page.locator(".overlap__value.is-over").waitFor();
    await annotate(page, [
      { sel: ".vthumb__over", n: 1, label: "Chấm đỏ: video vượt mức trùng", side: "right" },
      { sel: ".overlap__value.is-over", n: 2, label: "Trùng video gốc quá mức", side: "bottom" },
      { sel: ".overlap__chip.is-over", n: 3, label: "Trùng video khác quá mức", side: "bottom" },
      { sel: ".stat__over", n: 4, label: "Số video vượt mức", side: "bottom" },
    ]);
    await shot(page, "overlap-later");
    await close();
  }

  // 3. Thiếu file final: banner + hướng dẫn
  {
    const { page, close } = await open([]);
    await page.goto(`${BASE}/runs/107/videos`);
    await pop(page).waitFor();
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForTimeout(200);
    await annotate(page, [
      { sel: ".guide__pop", n: 1, label: "Hướng dẫn: video này chưa có file", side: "right" },
      { sel: ".vitem.is-active", n: 2, label: "Dấu “?” thay cho video", side: "right" },
    ]);
    await shot(page, "missing-guide");
    await pop(page).getByRole("button", { name: "Tiếp" }).click();
    await pop(page).getByRole("button", { name: "Để sau" }).click();
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForTimeout(400);
    await annotate(page, [
      { sel: ".missing-banner", n: 1, label: "Báo trước: số video thiếu file", side: "bottom" },
      { sel: ".missing-banner .btn", n: 2, label: "Tới video thiếu & form", side: "left" },
      { sel: ".pager .btn[disabled]", n: 3, label: "Không tải được video thiếu", side: "bottom", nth: 1 },
    ]);
    await shot(page, "missing-banner");
    await close();
  }

  // 4. Run lỗi do hệ thống: hướng dẫn 2 bước
  {
    const { page, close } = await open([]);
    await page.goto(`${BASE}/runs/105`);
    await pop(page).waitFor();
    await annotate(page, [
      { sel: '[data-guide="run-failed"]', n: 1, label: "Bước bị lỗi", side: "bottom" },
      { sel: ".guide__pop", n: 2, label: "Hướng dẫn một lần", side: "left" },
    ]);
    await shot(page, "run-failed-guide");
    await pop(page).getByRole("button", { name: "Tiếp" }).click();
    await pop(page).getByText("Cho chúng tôi biết tại đây nha").waitFor();
    await annotate(page, [
      { sel: '[data-guide="run-failed-feedback"]', n: 1, label: "Nút báo lỗi (luôn ở banner)", side: "bottom" },
      { sel: ".guide__pop .btn--primary", n: 2, label: "Gửi phản hồi ngay", side: "right" },
    ]);
    await shot(page, "run-failed-cta");
    await pop(page).getByRole("button", { name: "Gửi phản hồi" }).click();
    await page.locator('form.feedback[data-trigger="run_failed"]').waitFor();
    await page.locator("form.feedback").scrollIntoViewIfNeeded();
    await annotate(page, [
      { sel: "form.feedback .feedback__intro", n: 1, label: "Bước & mã lỗi gửi kèm tự động", side: "bottom" },
      { sel: 'form.feedback [aria-checked="true"]', n: 2, label: "Chọn sẵn, bỏ chọn được", side: "top" },
      { sel: "form.feedback .feedback__contact", n: 3, label: "Cho phép Acme liên hệ (tuỳ bạn)", side: "right" },
    ]);
    await shot(page, "run-failed-form");
    await close();
  }

  // 5. Run thành công, không cảnh báo: chấm sao nhanh
  {
    const { page, close } = await open(ALL);
    await page.goto(`${BASE}/runs/104/videos`);
    await page.locator(".player video").dispatchEvent("play");
    await page.locator(".rate").waitFor();
    await annotate(page, [
      { sel: ".rate .stars", n: 1, label: "Một chạm để chấm sao", side: "left" },
      { sel: ".rate__later", n: 2, label: "Không muốn: Để sau", side: "bottom" },
    ]);
    await shot(page, "success-rating");
    await close();
  }

  // 6. Acme trả lời phản hồi
  {
    const { page, close } = await open(ALL, (api) =>
      api.feedback.push({
        id: 1, runId: 107, userId: 1, videoIndex: 2, ratings: {}, issues: ["missing_video"], message: "Thiếu video 2", contactOk: false,
        trigger: "missing", stepKey: null, status: "resolved", reply: "Đã kiểm tra và hoàn tiền video 2 vào ví của bạn.",
        resolvedAt: "2026-12-14T05:00:00.000Z", context: {}, createdAt: "2026-12-14T04:00:00.000Z",
      }),
    );
    await page.goto(`${BASE}/runs/107/videos`);
    await page.locator(".vitem").nth(1).click();
    await page.locator(".feedback--sent").scrollIntoViewIfNeeded();
    await annotate(page, [
      { sel: ".feedback--sent .feedback__muted", n: 1, label: "Trạng thái xử lý", side: "left" },
      { sel: ".feedback__reply", n: 2, label: "Lời nhắn của Acme", side: "left" },
    ]);
    await shot(page, "feedback-reply");
    await close();
  }

  // 7. Admin: tổng quan, trải nghiệm người dùng, hộp thư
  {
    const { page, close } = await open(ALL, undefined, { seedFeedback: true });
    await page.goto(`${BASE}/acmeemca/kratos`);
    await page.locator(".adm__card--accent .adm__stat").first().waitFor();
    await annotate(page, [
      { sel: ".adm__ux-link", n: 1, label: "Luôn ở đầu trang admin", side: "bottom" },
      { sel: ".adm__card--accent", n: 2, label: "Chăm sóc khách hàng", side: "bottom" },
    ]);
    await shot(page, "admin-overview");
    await page.locator(".adm__ux-link").click();
    await page.locator(".pb__hero").waitFor();
    await page.evaluate(() => document.querySelectorAll(".shot-mark").forEach((e) => e.remove()));
    await page.screenshot({ path: path.join(OUT, "admin-playbook.png"), fullPage: true });
    console.log("✓ admin-playbook.png");
    await page.goto(`${BASE}/acmeemca/kratos#feedback`);
    await page.locator(".fbx__item").first().waitFor();
    await page.screenshot({ path: path.join(OUT, "admin-inbox.png"), fullPage: true });
    console.log("✓ admin-inbox.png");
    await close();
  }
  // 8. Trang Miễn trừ trách nhiệm sau khi cập nhật (ảnh để xem lại, không dùng trong trang)
  {
    const review = path.resolve(import.meta.dirname, "../../../docs/ux-feedback");
    mkdirSync(review, { recursive: true });
    const { page, close } = await open(ALL, undefined, { signedIn: false });
    await page.goto(`${BASE}/docs/disclaimer`);
    for (const img of await page.locator("figure.doc-fig img").all()) {
      await img.scrollIntoViewIfNeeded();
      await img.evaluate((el: HTMLImageElement) => el.decode());
    }
    for (const id of ["first-warning", "later-warnings", "feedback"]) {
      await page.locator(`#${id}`).screenshot({ path: path.join(review, `disclaimer-${id}.png`) });
      console.log(`✓ docs/ux-feedback/disclaimer-${id}.png`);
    }
    await close();
  }
} finally {
  await browser.close();
}
