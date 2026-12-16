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

test.describe("Chi phí ước tính: tính thẳng từ số video tối thiểu–tối đa", () => {
  const open = async (page: import("@playwright/test").Page, max: string, min: string) => {
    await page.goto("/");
    await page.getByLabel("Bắt đầu với một link Douyin").fill("https://www.douyin.com/video/7351234567890123456");
    await page.getByRole("button", { name: "Cài đặt xử lý" }).click();
    // video gốc ngắn: "Số video ước tính" (55 ÷ 20 ≈ 3) không được dùng để tính phí
    await page.getByLabel("Thời lượng video gốc (giây)").fill("55");
    await page.getByLabel("Số video tối đa").fill(max);
    await page.getByLabel("Số video tối thiểu").fill(min);
    await page.getByRole("radio", { name: /Key của Acme/ }).click();
  };

  test("tối thiểu 4, tối đa 5: 28,000đ – 35,000đ; tối thiểu 0 (= tối đa): 35,000đ; tối đa 0 (AI tự quyết): trần 10 video", async ({ page }) => {
    await open(page, "5", "4");
    const box = page.locator(".runcost");
    const amount = box.locator(".runcost__amount");
    await expect(amount).toHaveText("28,000đ – 35,000đ");
    await expect(box).toContainText("4–5 video × 7,000đ · chỉ tính video hoàn tất");
    await expect(page.getByText("Khoảng 4 video")).toBeVisible();

    await page.getByLabel("Số video tối thiểu").fill("0");
    await expect(amount).toHaveText("35,000đ");
    await expect(box).toContainText("5 video × 7,000đ");

    await page.getByLabel("Số video tối đa").fill("0");
    await expect(amount).toHaveText("Tối đa 70,000đ");
    await expect(box).toContainText("tối đa 10 video × 7,000đ");
  });

  test.describe("còn lượt miễn phí tuần đầu", () => {
    test.use({ fake: { freeVideosLeft: 1 } });

    test("còn 1 lượt: video đầu miễn phí, phần còn lại tính tiền, không ghi là miễn phí cả lần chạy", async ({ page }) => {
      await open(page, "5", "4");
      const box = page.locator(".runcost");
      await expect(box).toContainText("Tuần đầu: còn 1/10 video miễn phí");
      await expect(box).toContainText("1 video đầu miễn phí, các video sau tính 7,000đ mỗi video.");
      await expect(box).not.toContainText("không mất phí");
      await expect(box).toContainText("4–5 video: 1 miễn phí + 3–4 × 7,000đ · chỉ tính video hoàn tất");
      await expect(box.locator(".runcost__amount")).toHaveText("21,000đ – 28,000đ");

      await page.getByLabel("Số video tối đa").fill("0");
      await expect(box.locator(".runcost__amount")).toHaveText("Tối đa 63,000đ");
    });
  });
});
