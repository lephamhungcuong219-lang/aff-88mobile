import { test, type Page } from "@playwright/test";
import { WELCOME_GUIDES } from "@media/shared";
import { FakeApi } from "./fake-api.ts";
import { expect, openBrowser } from "./support.ts";

/**
 * Hướng dẫn làm quen ở trang chủ cho tài khoản mới: ô dán link → nút Cài đặt xử lý → 01 số video & thời lượng →
 * 02 giọng đọc → 03 nâng cao → chọn key (giá key Acme / key riêng) → cách tính phí → nút Chạy.
 * Mỗi bước là một khoá trong users.guides_seen (FakeApi.seen). Khác hướng dẫn cảnh báo: bỏ qua được, xem lại được.
 */

const pop = (page: Page) => page.locator(".guide__pop");
const STEPS = [
  "Bắt đầu từ một link Douyin",
  "Cài đặt xử lý",
  "01 · Số video và thời lượng",
  "02 · Giọng đọc",
  "03 · Nâng cao",
  "Chạy bằng key nào?",
  "Phí được tính thế nào",
  "Chạy thôi",
];
const panel = (page: Page) => page.getByRole("dialog", { name: "Cài đặt xử lý" });

test.describe("Hướng dẫn làm quen ở trang chủ", () => {
  test("tài khoản mới: đi hết 8 bước, panel tự mở, giá và cách tính phí đúng; xong thì không hiện lại", async ({ browser }) => {
    const api = new FakeApi({ welcome: true });
    const { page } = await openBrowser(browser, api);
    await page.goto("/");

    for (const [i, title] of STEPS.entries()) {
      await expect(pop(page).locator(".guide__title")).toHaveText(title);
      await expect(pop(page)).toContainText(`${i + 1}/8`);
      // phần tử được chỉ vào đang có trên trang
      if (i === 0) await expect(page.locator('[data-guide="welcome-url"]')).toBeVisible();
      if (i === 2) await expect(panel(page)).toBeVisible(); // bước 3 tự mở panel cài đặt
      if (i === 5) {
        await expect(pop(page)).toContainText("7,000đ mỗi video");
        await expect(pop(page)).toContainText("5,000đ mỗi video");
        await expect(pop(page)).toContainText("10 video đầu tiên");
        await expect(page.locator('[data-guide="welcome-keys"]')).toBeVisible();
      }
      if (i === 6) {
        await expect(pop(page)).toContainText("giữ tạm credit");
        await expect(pop(page)).toContainText("không mất phí");
        await expect(pop(page)).toContainText("50,000đ");
      }
      const last = i === STEPS.length - 1;
      // bước cuối không còn "Bỏ qua hướng dẫn"
      await expect(pop(page).getByRole("button", { name: "Bỏ qua hướng dẫn" })).toHaveCount(last ? 0 : 1);
      await pop(page).getByRole("button", { name: last ? "Tôi đã hiểu" : "Tiếp" }).click();
    }
    await expect(pop(page)).toHaveCount(0);
    await expect.poll(() => api.seen).toEqual([...WELCOME_GUIDES]);
    // panel vẫn mở để người dùng dùng tiếp
    await expect(panel(page)).toBeVisible();

    await page.reload();
    await expect(page.getByRole("button", { name: "Xem lại hướng dẫn" })).toBeVisible();
    await expect(pop(page)).toHaveCount(0);
  });

  test("khung tô sáng khớp phần tử ở mọi bước, kể cả bước mở panel (panel trượt vào bằng hiệu ứng)", async ({ browser }) => {
    const api = new FakeApi({ welcome: true });
    const { page } = await openBrowser(browser, api);
    await page.goto("/");
    const anchors = ["welcome-url", "welcome-settings", "welcome-basic", "welcome-voice", "welcome-advanced", "welcome-keys", "welcome-cost", "welcome-run"];
    for (const [i, anchor] of anchors.entries()) {
      await expect(pop(page)).toContainText(`${i + 1}/8`);
      // lệch giữa khung (trừ phần đệm 6px) và phần tử; trước đây khung đo lúc panel đang trượt nên lệch mãi
      await expect
        .poll(() =>
          page.evaluate((a) => {
            const s = document.querySelector(".guide__spot")!.getBoundingClientRect();
            const t = document.querySelector(`[data-guide="${a}"]`)!.getBoundingClientRect();
            return Math.round(Math.abs(s.left + 6 - t.left) + Math.abs(s.top + 6 - t.top) + Math.abs(s.width - 12 - t.width) + Math.abs(s.height - 12 - t.height));
          }, anchor),
        )
        .toBe(0);
      if (i < anchors.length - 1) await pop(page).getByRole("button").last().click();
    }
  });

  test("hướng dẫn chặn Esc (không đóng panel) và Ctrl+Enter (không chạy)", async ({ browser }) => {
    const api = new FakeApi({ welcome: true });
    const { page } = await openBrowser(browser, api);
    await page.goto("/");
    await page.locator("#source-url").fill("https://www.douyin.com/video/7351234567890123456");
    // ô link đã có chữ trước khi hướng dẫn chặn: vẫn không chạy được bằng phím tắt
    for (let i = 0; i < 3; i++) await pop(page).getByRole("button", { name: "Tiếp" }).click();
    await expect(pop(page).locator(".guide__title")).toHaveText(STEPS[3]!);
    await page.keyboard.press("Escape");
    await page.keyboard.press("Control+Enter");
    await expect(panel(page)).toBeVisible();
    await expect(pop(page).locator(".guide__title")).toHaveText(STEPS[3]!);
    await expect(page).toHaveURL(/\/$/);
  });

  test("Bỏ qua hướng dẫn: ghi nhận mọi bước còn lại, tải lại không hiện nữa", async ({ browser }) => {
    const api = new FakeApi({ welcome: true });
    const { page } = await openBrowser(browser, api);
    await page.goto("/");
    await pop(page).getByRole("button", { name: "Tiếp" }).click();
    await pop(page).getByRole("button", { name: "Bỏ qua hướng dẫn" }).click();
    await expect(pop(page)).toHaveCount(0);
    await expect.poll(() => [...api.seen].sort()).toEqual([...WELCOME_GUIDES].sort());
    await page.reload();
    await expect(page.getByRole("button", { name: "Xem lại hướng dẫn" })).toBeVisible();
    await expect(pop(page)).toHaveCount(0);
  });

  test("rời trang giữa chừng: lần sau chỉ hiện các bước còn lại", async ({ browser }) => {
    const api = new FakeApi({ welcome: true });
    const { page } = await openBrowser(browser, api);
    await page.goto("/");
    await pop(page).getByRole("button", { name: "Tiếp" }).click();
    await pop(page).getByRole("button", { name: "Tiếp" }).click();
    await expect.poll(() => api.seen).toEqual(["welcome-url", "welcome-settings"]);
    await page.reload();
    await expect(pop(page).locator(".guide__title")).toHaveText(STEPS[2]!);
    await expect(pop(page)).toContainText("1/6");
  });

  test("Xem lại hướng dẫn: đủ 8 bước, không ghi gì lên server", async ({ browser }) => {
    const api = new FakeApi(); // tài khoản đã xem hướng dẫn làm quen
    const { page } = await openBrowser(browser, api);
    await page.goto("/");
    await expect(pop(page)).toHaveCount(0);
    await page.getByRole("button", { name: "Xem lại hướng dẫn" }).click();
    await expect(pop(page)).toContainText("1/8");
    await pop(page).getByRole("button", { name: "Tiếp" }).click();
    await expect(pop(page)).toContainText("2/8");
    await pop(page).getByRole("button", { name: "Bỏ qua hướng dẫn" }).click();
    await expect(pop(page)).toHaveCount(0);
    expect(api.posts).toEqual([]);
  });

  test("chưa đăng nhập: không có hướng dẫn, không có nút xem lại", async ({ browser }) => {
    const api = new FakeApi({ welcome: true, signedIn: false });
    const { page } = await openBrowser(browser, api);
    await page.goto("/");
    await expect(page.locator("#source-url")).toBeVisible();
    await expect(pop(page)).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Xem lại hướng dẫn" })).toHaveCount(0);
  });
});
