import { expect, test } from "./support.ts";

/** Hồ sơ: thêm / thay / xoá key API riêng. Tài liệu: trang Miễn trừ trách nhiệm. */
test.describe("Hồ sơ: key API", () => {
  test("thêm Apify token: chỉ hiện 4 ký tự cuối", async ({ page, api }) => {
    await page.goto("/profile");
    const apify = page.locator(".key", { hasText: "Apify token" });
    await expect(apify).toContainText("Chưa có");
    await apify.getByRole("button", { name: "Thêm key" }).click();
    await apify.getByPlaceholder("Dán key của bạn").fill("apify_api_test_9F3k");
    await apify.getByRole("button", { name: "Lưu" }).click();
    await expect(apify).toContainText("Đã lưu …9F3k");
    expect(api.secrets.apifyToken).toBe("apify_api_test_9F3k");
    await expect(page.locator("body")).not.toContainText("apify_api_test_9F3k");
  });

  test("xoá key phải xác nhận", async ({ page, api }) => {
    api.secrets.geminiApiKey = "AIza_test_key_abcd";
    await page.goto("/profile");
    const gemini = page.locator(".key", { hasText: "Gemini API key" });
    await expect(gemini).toContainText("Đã lưu …abcd");
    await gemini.getByRole("button", { name: "Xoá" }).click();

    const dialog = page.getByRole("dialog");
    await expect(dialog).toContainText("Xoá Gemini API key?");
    await dialog.getByRole("button", { name: "Huỷ" }).click();
    expect(api.secrets.geminiApiKey).toBe("AIza_test_key_abcd");

    await gemini.getByRole("button", { name: "Xoá" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Xoá" }).click();
    await expect(gemini).toContainText("Chưa có");
    expect(api.secrets.geminiApiKey).toBeNull();
  });
});

test.describe("Tài liệu", () => {
  test.use({ fake: { signedIn: false } });

  test("trang Miễn trừ trách nhiệm có đủ các mục, gồm cảnh báo trùng lặp và rời trang khi hướng dẫn đang hiện", async ({ page }) => {
    await page.goto("/docs");
    await page.getByRole("link", { name: "Miễn trừ trách nhiệm" }).first().click();
    await expect(page).toHaveURL(/\/docs\/disclaimer$/);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Miễn trừ trách nhiệm");
    for (const heading of [
      "Acme là công cụ, bạn là người đăng tải",
      "Acme cảnh báo những gì",
      "Lần đầu nhận cảnh báo: hướng dẫn bắt buộc",
      "Các lần sau: chỉ còn màu đỏ",
      "Acme không chịu trách nhiệm",
      "Việc bạn phải làm trước khi đăng",
    ]) {
      await expect(page.getByRole("heading", { name: heading })).toBeVisible();
    }
    await expect(page.locator("main").getByText("Rời trang khi hướng dẫn đang hiện", { exact: true }).first()).toBeVisible();
  });
});
