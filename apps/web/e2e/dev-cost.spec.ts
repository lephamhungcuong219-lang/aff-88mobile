import { expect, test } from "./support.ts";

/**
 * Chi phí AI của run chỉ tài khoản Dev (và admin) thấy; người dùng thường chỉ thấy số tiền bị trừ.
 * Dev tạo được run đo chi phí (key Acme, không trừ tiền).
 */
test.describe("Tài khoản Dev: chi phí AI và run đo chi phí", () => {
  test("người dùng thường: trang run không có chi phí AI, hộp Cài đặt xử lý không có run đo chi phí", async ({ page }) => {
    await page.goto("/runs/106");
    await expect(page.getByText("Phí ước tính")).toBeVisible();
    await expect(page.getByTestId("ai-cost")).toHaveCount(0);
    await page.goto("/");
    await page.getByLabel("Bắt đầu với một link Douyin").fill("https://www.douyin.com/video/7351234567890123456");
    await page.getByRole("button", { name: "Cài đặt xử lý" }).click();
    await expect(page.getByText("Số video ước tính")).toBeVisible();
    await expect(page.getByTestId("probe-toggle")).toHaveCount(0);
    await expect(page.getByTestId("thinking-level")).toHaveCount(0);
  });

  test.describe("Dev", () => {
    test.use({ fake: { dev: true } });

    test("trang run: chi phí AI theo bước và lần chạy", async ({ page }) => {
      await page.goto("/runs/106");
      const cost = page.getByTestId("ai-cost");
      await expect(cost).toContainText("Chi phí AI của run (chỉ Dev / admin thấy)");
      await expect(cost).toContainText("9,100đ");
      await expect(cost).toContainText("Nấu các cảnh lần 2: 4,100đ");
    });

    test("chọn mức suy nghĩ của Gemini: gửi kèm tham số khi chạy", async ({ page, api }) => {
      await page.goto("/");
      await page.getByLabel("Bắt đầu với một link Douyin").fill("https://www.douyin.com/video/7351234567890123456");
      await page.getByRole("button", { name: "Cài đặt xử lý" }).click();
      const box = page.getByTestId("thinking-level");
      const select = box.getByLabel("Mức suy nghĩ của Gemini (Dev)");
      await expect(select).toHaveValue("medium");
      await select.selectOption("high");
      await page.getByRole("button", { name: "Chạy", exact: true }).click();
      await expect(page).toHaveURL(/\/runs\/\d+/);
      const created = [...api.runs.values()].map((r) => r.detail).sort((a, b) => b.id - a.id)[0]!;
      expect(created.params.REORDER_THINKING_LEVEL).toBe("high");
    });

    test("bật run đo chi phí: gửi probe, ẩn phần trừ tiền", async ({ page, api }) => {
      await page.goto("/");
      await page.getByLabel("Bắt đầu với một link Douyin").fill("https://www.douyin.com/video/7351234567890123456");
      await page.getByRole("button", { name: "Cài đặt xử lý" }).click();
      const toggle = page.getByTestId("probe-toggle");
      await expect(toggle).toContainText("Run đo chi phí (Dev)");
      await toggle.getByRole("checkbox").check();
      await expect(page.getByText("Chạy bằng")).toHaveCount(0);
      await page.getByRole("button", { name: "Chạy", exact: true }).click();
      await expect(page).toHaveURL(/\/runs\/\d+/);
      const created = [...api.runs.values()].map((r) => r.detail).sort((a, b) => b.id - a.id)[0]!;
      expect(created.probe).toBe(true);
      await expect(page.getByText("Run đo chi phí (Dev): không trừ tiền").first()).toBeVisible();
    });
  });
});

test("run bị khoá: nút chạy lại với tham số khác có tỉ lệ thành công cao hơn", async ({ page, api }) => {
  api.seen.push("run-failed", "run-failed-feedback");
  const run = api.runs.get(106)!.detail;
  run.status = "failed";
  run.errorCode = "E_INVALID_ANSWER";
  run.steps = run.steps.map((s) =>
    s.key === "gemini_reorder" ? { ...s, status: "failed", errorCode: "E_INVALID_ANSWER" } : s.order > 5 ? { ...s, status: "pending" } : { ...s, status: "success" },
  );
  run.retry = { limit: 3, runs: { gemini_reorder: 3 }, prior: { gemini_reorder: 2 }, blockedStep: "gemini_reorder" };
  await page.goto("/runs/106");
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("đã điền sẵn tham số khác có tỉ lệ thành công cao hơn");
  await expect(dialog).toContainText("Tham số sẽ đổi");
  await dialog.getByRole("link", { name: "Chạy lại với tham số khác có tỉ lệ thành công cao hơn" }).click();
  await expect(page).toHaveURL(/from=106/);
  await expect(page.getByText("Đã điền link của lần chạy #106, kèm tham số khác có tỉ lệ thành công cao hơn.")).toBeVisible();
});
