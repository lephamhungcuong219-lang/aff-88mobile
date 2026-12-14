import { expect, test } from "./support.ts";

/** Nạp credit (VietQR, giả lập nhận tiền / hết hạn) và mua gói lưu trữ. */
test.describe("Thanh toán & credit", () => {
  test("trang Thanh toán hiện số dư và giao dịch", async ({ page }) => {
    await page.goto("/billing");
    await expect(page.getByRole("heading", { name: "Thanh toán & credit" })).toBeVisible();
    await expect(page.locator("main")).toContainText("100,000đ");
    await expect(page.getByText("Nạp tiền qua", { exact: false }).first()).toBeVisible();
  });

  test("nạp tiền: số tiền dưới mức tối thiểu thì báo lỗi, không tạo đơn", async ({ page, api }) => {
    await page.goto("/billing/topup");
    await page.getByLabel("Hoặc nhập số khác").fill("5000");
    await page.getByRole("button", { name: "Tiếp tục thanh toán" }).click();
    await expect(page.getByText("Số tiền nạp tối thiểu là 20,000đ.")).toBeVisible();
    expect(api.log).not.toContain("POST /api/billing/topups");
  });

  test("nạp 200,000đ qua VietQR, nhận tiền thì cộng vào số dư", async ({ page, api }) => {
    await page.goto("/billing");
    await page.getByRole("link", { name: "Nạp tiền" }).or(page.getByRole("button", { name: "Nạp tiền" })).first().click();
    await expect(page).toHaveURL(/\/billing\/topup/);
    await page.getByRole("radio", { name: "200,000đ" }).click();
    await page.getByRole("button", { name: "Tiếp tục thanh toán" }).click();

    await expect(page).toHaveURL(/\/billing\/topup\/pay\?code=/);
    await expect(page.getByText("Quét mã để trả 200,000đ")).toBeVisible();
    await expect(page.getByText("ACME T00001")).toBeVisible();
    await page.getByRole("button", { name: "Giả lập đã nhận tiền" }).click();

    await expect(page).toHaveURL(/\/billing\/topup\/result/);
    await expect(page.getByText("Đã nhận thanh toán")).toBeVisible();
    await expect(page.locator("main")).toContainText("300,000đ");
    expect(api.paid).toBe(300_000);
  });

  test("đơn nạp hết hạn thì báo chưa hoàn tất, không cộng tiền", async ({ page, api }) => {
    await page.goto("/billing/topup");
    await page.getByRole("button", { name: "Tiếp tục thanh toán" }).click();
    await page.getByRole("button", { name: "Giả lập hết hạn" }).click();
    await expect(page.getByText("Chưa hoàn tất thanh toán")).toBeVisible();
    expect(api.paid).toBe(100_000);
  });

  test("mua gói lưu trữ trừ credit và tăng dung lượng", async ({ page, api }) => {
    await page.goto("/billing");
    await page.getByRole("button", { name: "Mua thêm dung lượng" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("radio", { name: /Chóng phai/ }).click();
    await dialog.getByRole("button", { name: "Trả 15,000đ" }).click();
    await expect(dialog).toHaveCount(0);
    expect(api.paid).toBe(85_000);
    expect(api.packs).toHaveLength(1);
    await expect(page.getByText(/1 gói đang dùng/)).toBeVisible();
  });

  test.describe("không đủ credit", () => {
    test.use({ fake: { paid: 10_000 } });

    test("không mua được gói lưu trữ", async ({ page, api }) => {
      await page.goto("/billing");
      await page.getByRole("button", { name: "Mua thêm dung lượng" }).click();
      const dialog = page.getByRole("dialog");
      await dialog.getByRole("radio", { name: /Chóng phai/ }).click();
      await expect(dialog.getByRole("button", { name: "Trả 15,000đ" })).toBeDisabled();
      await expect(dialog.getByText("Cần 15,000đ credit. Nạp thêm trước đã.")).toBeVisible();
      expect(api.packs).toHaveLength(0);
    });
  });
});
