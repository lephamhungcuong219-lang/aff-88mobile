import { COMMUNITY_URL } from "./fake-api.ts";
import { expect, test } from "./support.ts";

/**
 * Tạm không đề xuất cấu hình (chốt 17/12): hộp Cài đặt xử lý không gợi ý cấu hình của người khác, trang run lỗi không
 * có thẻ gợi ý. Run bị khoá vẫn có nút chạy lại với tham số khác có tỉ lệ thành công cao hơn (retry.ts).
 */
test.describe("Không đề xuất cấu hình", () => {
  test.use({ fake: { community: true } });

  test("dán link video đã có trên Acme: điền thời lượng gốc, báo video có sẵn, không gợi ý cấu hình", async ({ page, api }) => {
    await page.goto("/");
    await page.getByLabel("Bắt đầu với một link Douyin").fill(COMMUNITY_URL);
    await page.getByRole("button", { name: "Cài đặt xử lý" }).click();
    await expect(page.getByLabel("Thời lượng video gốc (giây)")).toHaveValue("31");
    await expect(page.getByTestId("video-stored")).toHaveText("Video đã có sẵn trên Acme: không phải tải lại.");
    await expect(page.getByText("Gợi ý cho video này")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Dùng cấu hình này" })).toHaveCount(0);
    await expect(page.getByTestId("estimate-from-runs")).toHaveCount(0);
    expect(api.log.some((l) => l.startsWith("GET /api/videos/lookup"))).toBe(true);
  });

  test("run lỗi vì kế hoạch không đạt: không có thẻ gợi ý, không hỏi server", async ({ page, api }) => {
    api.seen.push("run-failed", "run-failed-feedback");
    await page.goto("/runs/111");
    await expect(page.getByText(/Dừng ở bước/)).toBeVisible();
    await expect(page.getByText("Video này đã chạy được với cấu hình khác")).toHaveCount(0);
    expect(api.log.some((l) => l.includes("/suggestion"))).toBe(false);
  });

  test("thẻ chấm sao không nhắc tới gợi ý cấu hình", async ({ page }) => {
    await page.goto("/runs/104/videos");
    await page.locator(".player video").dispatchEvent("play");
    await expect(page.locator(".rate")).toContainText("Một chạm thôi, giúp chúng tôi làm video tốt hơn.");
    await expect(page.getByText("gợi ý cấu hình")).toHaveCount(0);
  });
});
