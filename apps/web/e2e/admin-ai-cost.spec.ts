import { expect, test } from "./support.ts";

/**
 * Admin → Chi phí & thu chi AI: thu chi theo chuỗi chạy tiếp, chi phí theo lần chạy lại, lượt dùng Gemini đo thật,
 * bảng giá có ngày hiệu lực (Google đổi giá: thêm mốc mới).
 */
test.describe("Admin: Chi phí & thu chi AI", () => {
  test("tổng quan tách Gemini đo thật / Apify ước tính và mở tab chi tiết", async ({ page }) => {
    await page.goto("/acmeemca/kratos");
    await expect(page.getByText(/Gemini đo thật 100[.,]000/)).toBeVisible();
    await page.getByRole("link", { name: "xem chi tiết" }).click();
    await expect(page.getByRole("heading", { name: "Lượt dùng Gemini (đo thật)" })).toBeVisible();
  });

  test("thu chi: lãi mỗi video theo loại key, run đo chi phí tách riêng, báo trước ngày đổi giá, chi phí từng lần chạy lại", async ({ page }) => {
    await page.goto("/acmeemca/kratos#ai");
    const eco = page.getByTestId("economics");
    // key Acme: thu 280.000, chi 96.000 trên 40 video → chi 2.400/video, lãi 4.600/video
    const acme = eco.getByRole("row", { name: /Key Acme/ });
    await expect(acme).toContainText("280,000đ");
    await expect(acme).toContainText("2,400đ");
    await expect(acme).toContainText("4,600đ");
    await expect(eco.getByRole("row", { name: /Key người dùng/ })).toContainText("người dùng trả");
    await expect(eco.getByRole("row", { name: /Run đo chi phí/ })).toContainText("18,000đ");
    await expect(page.getByTestId("economics-upcoming")).toContainText("1/1/2027");
    await expect(page.getByTestId("economics-upcoming")).toContainText("lãi mỗi video key Acme còn 2,200đ");

    const attempts = page.locator("section", { has: page.getByRole("heading", { name: "Chi phí theo lần chạy" }) });
    await expect(attempts.getByRole("row", { name: /Nấu các cảnh 3/ })).toContainText("5,200đ");
    const worst = page.locator("section", { has: page.getByRole("heading", { name: "Chuỗi lỗ nhiều nhất" }) });
    await expect(worst.getByRole("row", { name: /#6 → #7/ })).toContainText("−21,000đ");
  });

  test("bảng giá có ngày hiệu lực: model chưa có giá, nhập giá và thêm mốc giá mới rồi lưu", async ({ page, api }) => {
    await page.goto("/acmeemca/kratos#ai");
    await expect(page.getByText("Model chưa có giá:").first()).toContainText("gemini-3.8-flash-tts");
    const usage = page.locator("section", { has: page.getByRole("heading", { name: "Lượt dùng Gemini (đo thật)" }) });
    await expect(usage.getByRole("row", { name: /Key Acme/ })).toContainText("chưa đủ giá");
    await expect(usage.getByRole("row", { name: /Key người dùng/ })).toContainText("$0.9525");
    await expect(usage.getByRole("row", { name: /Run đo chi phí/ })).toContainText("$0.33");
    await expect(page.getByRole("row", { name: /tài khoản 1/ })).toContainText("#1");

    // dòng giá trống cho model chưa có giá: nhập giá từ trước tới giờ, rồi thêm mốc giá mới từ 1/1/2027
    const tts = page.getByRole("row").filter({ has: page.locator('input[value="gemini-3.8-flash-tts"]') });
    await tts.getByLabel("Giá input", { exact: true }).fill("0.5");
    await tts.getByLabel("Giá output").fill("9");
    await page.getByRole("button", { name: "Thêm model" }).click();
    const added = page.getByRole("row").filter({ has: page.getByLabel("Model") }).last();
    await added.getByLabel("Model").fill("gemini-3.8-flash-tts");
    await added.getByLabel("Áp dụng từ ngày (trống: từ trước tới giờ)").fill("2027-01-01");
    await added.getByLabel("Giá input", { exact: true }).fill("1");
    await added.getByLabel("Giá output").fill("18");
    await page.getByRole("button", { name: "Lưu bảng giá" }).click();
    await expect(page.getByText("Đã lưu bảng giá")).toBeVisible();
    expect(api.adminWrites.at(-1)!.body).toEqual({
      geminiPrices: {
        "gemini-3.8-flash": [
          { from: null, input: 0.75, output: 3.75, cachedInput: 0.075 },
          { from: "2027-01-01", input: 1.5, output: 7.5, cachedInput: 0.15 },
        ],
        "gemini-3.8-flash-tts": [
          { from: null, input: 0.5, output: 9 },
          { from: "2027-01-01", input: 1, output: 18 },
        ],
      },
      usdVnd: 26000,
    });
  });

  test("cấp quyền Dev cho tài khoản", async ({ page, api }) => {
    await page.goto("/acmeemca/kratos#metrics");
    await page.getByTestId("metrics-candidates").getByRole("button", { name: "#7 Chị Lan" }).click();
    const role = page.getByTestId("adm-role");
    await role.getByLabel("Tài khoản Dev").click();
    await expect(page.getByText("Đã cấp quyền Dev")).toBeVisible();
    expect(api.adminWrites.at(-1)!.body).toEqual({ role: "dev" });
    await expect(role.getByLabel("Tài khoản Dev")).toBeChecked();
  });
});
