import { OTP_CODE, PHONE } from "./fake-api.ts";
import { expect, test } from "./support.ts";

/** Đăng ký / đăng nhập bằng số điện thoại (OTP) và đăng xuất. */
test.describe("Tài khoản", () => {
  test.describe("chưa đăng nhập", () => {
    test.use({ fake: { signedIn: false, google: true } });

    test("đăng ký: phải tick đồng ý điều khoản trước khi chọn cách đăng ký", async ({ page }) => {
      await page.goto("/signup");
      await page.getByRole("button", { name: "Tiếp tục với số điện thoại" }).click();
      // (Next.js có sẵn một vùng role="alert" để đọc tên trang: chọn đúng callout lỗi)
      await expect(page.locator(".callout--danger[role=alert]")).toContainText("Vui lòng đồng ý với điều khoản");
      await expect(page).toHaveURL(/\/signup$/);

      // liên kết tới trang miễn trừ trách nhiệm đầy đủ
      await expect(page.getByRole("link", { name: "Đọc đầy đủ miễn trừ trách nhiệm" })).toHaveAttribute("href", "/docs/disclaimer");

      await page.getByText("Tôi đồng ý với Điều khoản dịch vụ").click();
      await page.getByRole("button", { name: "Tiếp tục với số điện thoại" }).click();
      await expect(page).toHaveURL(/\/signup\/phone/);
    });

    test("Google: đã cấu hình thì chuyển thẳng sang /api/auth/google/start", async ({ page }) => {
      await page.route("**/api/auth/google/start**", (route) => route.fulfill({ status: 200, body: "google" }));
      await page.goto("/signin");
      await page.getByRole("button", { name: "Tiếp tục với Google" }).click();
      await expect(page).toHaveURL(/\/api\/auth\/google\/start\?mode=signin$/);
    });

    test("Google: lỗi từ server hiện lý do và nút thử lại", async ({ page }) => {
      await page.goto("/signin/google?mode=signin&error=denied");
      await expect(page.locator(".callout--danger[role=alert]")).toContainText("Bạn đã huỷ đăng nhập Google");
      await expect(page.getByRole("button", { name: "Thử lại với Google" })).toBeVisible();
      await expect(page).toHaveURL(/error=denied/);
    });

    test("số điện thoại sai định dạng thì báo lỗi, không gửi mã", async ({ page, api }) => {
      await page.goto("/signup/phone?mode=signup");
      await page.getByLabel("Số điện thoại").fill("12345");
      await page.getByRole("button", { name: "Gửi mã" }).click();
      await expect(page.locator("#phone-help")).toHaveClass(/error-text/);
      expect(api.log).not.toContain("POST /api/auth/otp/start");
    });

    test("đăng nhập bằng OTP: mã sai báo lỗi, mã đúng vào trang chủ đã đăng nhập", async ({ page, api }) => {
      await page.goto("/signin");
      await page.getByRole("link", { name: "Tiếp tục với số điện thoại" }).click();
      await page.getByLabel("Số điện thoại").fill(PHONE);
      await page.getByRole("button", { name: "Gửi mã" }).click();
      await expect(page).toHaveURL(/\/signup\/verify\?mode=signin&phone=/);

      const otp = page.getByRole("group");
      await otp.getByRole("textbox").first().fill("000000");
      await page.getByRole("button", { name: "Xác minh và tiếp tục" }).click();
      await expect(page.getByText("Mã chưa đúng")).toBeVisible();
      expect(api.signedIn).toBe(false);

      await otp.getByRole("textbox").first().fill(OTP_CODE);
      await page.getByRole("button", { name: "Xác minh và tiếp tục" }).click();
      await expect(page).toHaveURL(/\/$/);
      await expect(page.getByRole("link", { name: /Số dư credit/ })).toBeVisible();
    });

    test("trang cần đăng nhập đưa về đăng nhập", async ({ page }) => {
      await page.goto("/runs");
      await expect(page).toHaveURL(/\/signin|\/signup/);
    });
  });

  test("đăng xuất từ menu tài khoản", async ({ page, api }) => {
    await page.goto("/");
    await page.getByRole("button", { name: "Menu tài khoản" }).click();
    await page.getByText("Đăng xuất", { exact: true }).click();
    // trang xác nhận "Đăng xuất khỏi Acme?"
    await expect(page.getByText("Đăng xuất khỏi Acme?")).toBeVisible();
    await page.getByRole("button", { name: "Đăng xuất" }).click();
    await expect.poll(() => api.signedIn).toBe(false);
    await expect(page.getByRole("heading", { name: "Bạn đã đăng xuất" })).toBeVisible();
  });
});
