import { GUIDE_KEYS } from "@media/shared";
import { expect, test } from "./support.ts";

const URL_OK = "https://www.douyin.com/video/7351234567890123456";

/** Tạo lần chạy từ trang chủ, xem Lịch sử, huỷ / chạy tiếp ở trang Run. */
test.describe("Trang chủ: tạo lần chạy", () => {
  test("link không hợp lệ thì báo lỗi, không tạo run", async ({ page, api }) => {
    await page.goto("/");
    // Chữ không phải link bị chính trình duyệt chặn (ô type="url"); link không phải http(s) thì Acme báo lỗi
    await page.getByLabel("Bắt đầu với một link Douyin").fill("ftp://douyin.com/video/1");
    await page.getByRole("button", { name: "Xử lý video này" }).click();
    await expect(page.getByText("Nhập đầy đủ link video Douyin (https://…).")).toBeVisible();
    expect(api.log).not.toContain("POST /api/runs");
  });

  test("dán link hợp lệ thì tạo run và mở trang tiến độ", async ({ page, api }) => {
    await page.goto("/");
    await page.getByLabel("Bắt đầu với một link Douyin").fill(URL_OK);
    await page.getByRole("button", { name: "Xử lý video này" }).click();
    await expect(page).toHaveURL(/\/runs\/200$/);
    expect(api.runs.get(200)?.detail.sourceUrl).toBe(URL_OK);
    await expect(page.getByRole("button", { name: "Huỷ lần chạy" })).toBeVisible();
  });

  test.describe("lần chạy đầu tiên", () => {
    test.use({ fake: { termsAccepted: false } });

    test("phải đồng ý miễn trừ trách nhiệm mới chạy được", async ({ page, api }) => {
      await page.goto("/");
      await page.getByLabel("Bắt đầu với một link Douyin").fill(URL_OK);
      await page.getByRole("button", { name: "Xử lý video này" }).click();

      const dialog = page.getByRole("dialog");
      await expect(dialog).toContainText("Trước lần chạy đầu tiên");
      await expect(dialog.getByRole("link", { name: /Đọc đầy đủ miễn trừ trách nhiệm/ })).toHaveAttribute("href", "/docs/disclaimer");
      const run = dialog.getByRole("button", { name: "Đồng ý và chạy" });
      await expect(run).toBeDisabled();

      await dialog.getByText("Tôi đã hiểu và đồng ý").click();
      await run.click();
      await expect(page).toHaveURL(/\/runs\/200$/);
      expect(api.termsAccepted).toBe(true);
    });
  });

  test.describe("chưa đăng nhập", () => {
    test.use({ fake: { signedIn: false } });

    test("bấm chạy thì sang đăng ký và giữ link đã dán", async ({ page }) => {
      await page.goto("/");
      await page.getByLabel("Bắt đầu với một link Douyin").fill(URL_OK);
      await page.getByRole("button", { name: "Xử lý video này" }).click();
      await expect(page).toHaveURL(/\/signup$/);
      await page.goto("/");
      await expect(page.getByLabel("Bắt đầu với một link Douyin")).toHaveValue(URL_OK);
    });
  });
});

test.describe("Lịch sử", () => {
  test("liệt kê mọi lần chạy, lọc theo trạng thái, mở một lần chạy", async ({ page }) => {
    await page.goto("/runs");
    for (const id of [101, 104, 105, 106]) await expect(page.getByText(`#${id}`, { exact: true })).toBeVisible();

    await page.getByRole("tab", { name: "Lỗi" }).click();
    await expect(page.getByText("#105", { exact: true })).toBeVisible();
    await expect(page.getByText("#101", { exact: true })).toHaveCount(0);

    await page.getByText("#105", { exact: true }).click();
    await expect(page).toHaveURL(/\/runs\/105/);
  });
});

test.describe("Trang Run", () => {
  test("huỷ lần chạy đang chạy", async ({ page, api }) => {
    await page.goto("/runs/106");
    await page.getByRole("button", { name: "Huỷ lần chạy" }).click();
    await expect.poll(() => api.runs.get(106)?.detail.status).toBe("cancelled");
    await expect(page.getByRole("button", { name: "Huỷ lần chạy" })).toHaveCount(0);
  });

  test("lần chạy lỗi: chạy tiếp từ bước bị lỗi", async ({ page, api }) => {
    api.seen = [...GUIDE_KEYS]; // hướng dẫn run lỗi: xem run-failed.spec.ts
    await page.goto("/runs/105");
    const resume = page.getByRole("button", { name: /Chạy tiếp từ bước 6/ });
    await expect(resume).toBeVisible();
    await resume.click();
    await expect.poll(() => api.runs.get(105)?.detail.status).toBe("running");
    await expect(page.getByRole("button", { name: "Huỷ lần chạy" })).toBeVisible();
  });

  test("lần chạy xong: nút xem video mở trang Video", async ({ page }) => {
    await page.goto("/runs/104");
    await page.getByRole("link", { name: "Xem 2 video" }).or(page.getByRole("button", { name: "Xem 2 video" })).first().click();
    await expect(page).toHaveURL(/\/runs\/104\/videos/);
  });
});

test.describe("Phí ước tính của lần chạy đang chạy", () => {
  test("trước kế hoạch: tối đa theo số video tối đa; sau khi Gemini lên kế hoạch: theo số video đã chốt", async ({ page, api }) => {
    const charge = page.locator(".stat").filter({ hasText: "Phí ước tính" });
    await page.goto("/runs/106");
    await expect(charge).toContainText("Tối đa 21,000đ");
    await expect(charge).toContainText("Chỉ trừ khi lần chạy hoàn tất");

    // bước "Nấu các cảnh" xong: Gemini chốt 2 video, khoản giữ chỗ hạ còn 2 × 7,000đ
    const billing = api.runs.get(106)!.detail.billing!;
    billing.plannedVideos = 2;
    billing.held = 14_000;
    await page.reload();
    await expect(charge).toContainText("14,000đ");
    await expect(charge).not.toContainText("Tối đa");
    await expect(charge).toContainText("2 video theo kế hoạch × 7,000đ · chỉ tính video làm xong");

    // cả 2 video nằm trong lượt miễn phí tuần đầu
    billing.held = 0;
    billing.freeVideosHeld = 2;
    await page.reload();
    await expect(charge).toContainText("Miễn phí");
    await expect(charge).toContainText("2 video theo kế hoạch (2 miễn phí)");
  });
});

