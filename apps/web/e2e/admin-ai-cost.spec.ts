import { expect, test } from "./support.ts";

/** Admin → Chi phí AI: lượt dùng Gemini đo thật, cảnh báo model chưa có giá, sửa bảng giá. */
test.describe("Admin: Chi phí AI", () => {
  test("tổng quan tách Gemini đo thật / Apify ước tính và mở tab chi tiết", async ({ page }) => {
    await page.goto("/acmeemca/kratos");
    await expect(page.getByText(/Gemini đo thật 100[.,]000/)).toBeVisible();
    await page.getByRole("link", { name: "xem chi tiết" }).click();
    await expect(page.getByRole("heading", { name: "Lượt dùng Gemini (đo thật)" })).toBeVisible();
  });

  test("xem lượt dùng, model chưa có giá, nhập giá rồi lưu", async ({ page, api }) => {
    await page.goto("/acmeemca/kratos#ai");
    await expect(page.getByText("Model chưa có giá:")).toContainText("gemini-3.8-flash-tts");
    // tổng của key Acme có model chưa có giá: chưa đủ giá; key người dùng: 0,9525 USD × 26.000
    await expect(page.getByRole("row", { name: /Key Acme/ }).first()).toContainText("chưa đủ giá");
    await expect(page.getByRole("row", { name: /Key người dùng/ }).first()).toContainText("$0.9525");
    await expect(page.getByRole("row", { name: /tài khoản 1/ })).toContainText("#1");

    // dòng giá trống cho model chưa có giá: nhập rồi lưu
    const tts = page.getByRole("row").filter({ has: page.locator('input[value="gemini-3.8-flash-tts"]') });
    await tts.getByRole("textbox").nth(1).fill("0.5");
    await tts.getByRole("textbox").nth(2).fill("10");
    await page.getByRole("button", { name: "Lưu bảng giá" }).click();
    await expect(page.getByText("Đã lưu bảng giá")).toBeVisible();
    expect(api.adminWrites.at(-1)!.body).toEqual({
      geminiPrices: {
        "gemini-3.8-flash": { input: 0.75, output: 3.75, cachedInput: 0.075 },
        "gemini-3.8-flash-tts": { input: 0.5, output: 10 },
      },
      usdVnd: 26000,
    });
  });
});
