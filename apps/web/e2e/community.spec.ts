import { COMMUNITY_URL } from "./fake-api.ts";
import { expect, test } from "./support.ts";

/**
 * Gợi ý cấu hình từ người dùng khác chạy cùng video (apps/api videos/): ở hộp thoại Cài đặt xử lý (cạnh "Số video ước
 * tính") và khi run lỗi vì kế hoạch không đạt (thường do tham số không hợp thời lượng video).
 */
test.describe("Gợi ý cấu hình từ cộng đồng", () => {
  test.use({ fake: { community: true } });

  test("dán link video đã có trên Acme: điền thời lượng gốc, gợi ý cấu hình và số video", async ({ page, api }) => {
    await page.goto("/");
    await page.getByLabel("Bắt đầu với một link Douyin").fill(COMMUNITY_URL);
    await page.getByRole("button", { name: "Cài đặt xử lý" }).click();

    const hint = page.getByTestId("community-suggestion");
    await expect(hint).toContainText("Gợi ý cho video này");
    await expect(hint).toContainText("3 người dùng đã chạy thành công chính video này, ra 2 video, được chấm 4.7★ (3 lượt).");
    await expect(hint).toContainText("Video đã có sẵn trên Acme: không phải tải lại.");
    await expect(page.getByLabel("Thời lượng video gốc (giây)")).toHaveValue("31");
    expect(api.log.some((l) => l.startsWith("GET /api/videos/lookup"))).toBe(true);

    await hint.getByRole("button", { name: "Dùng cấu hình này" }).click();
    await expect(page.getByLabel("Số video tối đa")).toHaveValue("2");
    await expect(page.locator("#f-TARGET_VIDEO_S")).toHaveValue("15");
    await expect(page.locator("#f-TARGET_VIDEO_MAX_S")).toHaveValue("18");
    await expect(hint.getByRole("button", { name: "Đã áp dụng cấu hình" })).toBeDisabled();
    await expect(page.getByText("Khoảng 2 video")).toBeVisible();
  });

  test("link chưa từng chạy: không có gợi ý", async ({ page }) => {
    await page.goto("/");
    await page.getByLabel("Bắt đầu với một link Douyin").fill("https://www.douyin.com/video/7351234567890123456");
    await page.getByRole("button", { name: "Cài đặt xử lý" }).click();
    await expect(page.getByText("Số video ước tính")).toBeVisible();
    await expect(page.getByTestId("community-suggestion")).toHaveCount(0);
  });

  test("run lỗi vì kế hoạch không đạt: gợi ý cấu hình của người khác, về trang chủ điền sẵn", async ({ page, api }) => {
    // đã xem hướng dẫn báo lỗi lần đầu (feedback-cta.spec.ts): không che nút
    api.seen.push("run-failed", "run-failed-feedback");
    await page.goto("/runs/111");
    const hint = page.getByTestId("run-suggestion");
    await expect(hint).toContainText("Video này đã chạy được với cấu hình khác");
    await expect(hint).toContainText("3 người dùng đã chạy thành công chính video này với cấu hình khác, được chấm trung bình 4.7★");
    await hint.getByRole("link", { name: "Chạy lại với cấu hình này" }).click();

    await expect(page).toHaveURL(/from=111/);
    await expect(page.getByText("Đã điền link của run #111, kèm cấu hình người dùng khác đã chạy thành công cho chính video này.")).toBeVisible();
    await expect(page.getByText(/Số video tối đa 5 → 2/)).toBeVisible();
    await expect(page.getByLabel("Số video tối đa")).toHaveValue("2");
    await expect(page.locator("#f-TARGET_VIDEO_S")).toHaveValue("15");
  });

  test("run lỗi do hệ thống (không phải vì tham số): không hỏi gợi ý", async ({ page, api }) => {
    await page.goto("/runs/105");
    await expect(page.getByText(/Dừng ở bước/)).toBeVisible();
    await expect(page.getByTestId("run-suggestion")).toHaveCount(0);
    expect(api.log.some((l) => l.includes("/suggestion"))).toBe(false);
  });

  test("thẻ chấm sao nói rõ đánh giá giúp gợi ý cho người khác", async ({ page }) => {
    await page.goto("/runs/104/videos");
    await page.locator(".player video").dispatchEvent("play");
    await expect(page.getByText("gợi ý cấu hình tốt cho người khác chạy cùng video này")).toBeVisible();
  });
});
