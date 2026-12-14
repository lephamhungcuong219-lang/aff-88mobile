import { expect, test } from "./support.ts";

/** Trang Video của lần chạy (ngoài hướng dẫn bắt buộc, xem guide-tour.spec.ts): xem, chuyển video, dọn / xoá. */
test.describe("Trang Video", () => {
  test("chuyển video bằng Sau / Trước và danh sách; không vi phạm thì không có màu đỏ", async ({ page }) => {
    await page.goto("/runs/104/videos");
    await expect(page.locator(".vinfo__eyebrow")).toContainText("VIDEO 1");
    await expect(page.getByText("Báo cáo không có cảnh báo cho video này.")).toBeVisible();
    await expect(page.locator(".is-over")).toHaveCount(0);
    await expect(page.locator(".guide__pop")).toHaveCount(0);

    await page.getByRole("button", { name: "Sau →" }).click();
    await expect(page.locator(".vinfo__eyebrow")).toContainText("VIDEO 2");
    await page.getByRole("button", { name: "← Trước" }).click();
    await expect(page.locator(".vinfo__eyebrow")).toContainText("VIDEO 1");
    await page.locator(".vitem").nth(1).click();
    await expect(page.locator(".vinfo__eyebrow")).toContainText("VIDEO 2");
  });

  test("nút video trùng ở mục Đoạn trùng dài nhất mở video đó", async ({ page, api }) => {
    api.seen = ["overlap-source", "overlap-videos"]; // đã xác nhận hướng dẫn: chỉ còn màu đỏ
    await page.goto("/runs/101/videos");
    const chip = page.locator(".overlap__chip.is-over");
    await expect(chip).toHaveText(/Video 3\s*4,10 giây/);
    await chip.click();
    await expect(page.locator(".vinfo__eyebrow")).toContainText("VIDEO 3");
  });

  test("cảnh báo đoạn trùng với video gốc chỉ hiện bằng số đỏ, không có dòng chữ", async ({ page, api }) => {
    api.seen = ["overlap-source", "overlap-videos"];
    await page.goto("/runs/103/videos");
    await expect(page.locator(".overlap__value.is-over")).toContainText("3,80 giây");
    await expect(page.locator(".review--warn")).toHaveCount(0);
    await expect(page.locator(".review--ok")).toHaveCount(0);
    // danh sách bên trái: chấm đỏ thay cho nhãn chữ; ô Số video đếm bằng chữ đỏ
    await expect(page.getByRole("img", { name: "Video 1: vượt mức trùng" })).toBeVisible();
    await expect(page.locator(".vitem").first().getByText("Không có cảnh báo")).toHaveCount(0);
    await expect(page.locator(".vitem").nth(1)).toContainText("Không có cảnh báo");
    await expect(page.getByRole("img", { name: "Video 2: vượt mức trùng" })).toHaveCount(0);
    await expect(page.locator(".stat__over")).toHaveText(" · 1 vượt mức trùng");
    await expect(page.getByText(/Cần xem lại/)).toHaveCount(0);
  });

  test("không còn cảnh báo chỉ bằng chữ ở mọi video của mọi run", async ({ page, api }) => {
    api.seen = ["overlap-source", "overlap-videos"];
    for (const id of [101, 102, 103, 104, 107]) {
      await page.goto(`/runs/${id}/videos`);
      const items = page.locator(".vitem");
      await expect(items.first()).toBeVisible();
      for (let i = 0; i < (await items.count()); i++) {
        await items.nth(i).click();
        await expect(page.getByText(/Cần xem lại|Chưa có file video này trong thư mục final|Đoạn giống hệt video gốc/)).toHaveCount(0);
        await expect(page.locator(".review--warn")).toHaveCount(0);
      }
    }
  });

  test("tab Cài đặt đã dùng hiện tham số của lần chạy", async ({ page }) => {
    await page.goto("/runs/104/videos");
    await page.getByRole("tab", { name: "Cài đặt đã dùng" }).or(page.getByRole("link", { name: "Cài đặt đã dùng" })).first().click();
    await expect(page.getByText("Cài đặt lần chạy này đã dùng")).toBeVisible();
    await expect(page).toHaveURL(/#settings$/);
  });

  test("dọn dữ liệu: giữ video thành phẩm", async ({ page, api }) => {
    await page.goto("/runs/104/videos");
    await page.getByRole("button", { name: "Dọn hoặc xoá…" }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toContainText("Dọn hoặc xoá lần chạy #104");
    await dialog.getByRole("button", { name: "Dọn", exact: true }).click();
    await expect(dialog).toHaveCount(0);
    expect(api.runs.get(104)?.detail.cleanedAt).not.toBeNull();
  });

  test("xoá lần chạy rồi về Lịch sử", async ({ page, api }) => {
    await page.goto("/runs/104/videos");
    await page.getByRole("button", { name: "Dọn hoặc xoá…" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByText("Xoá vĩnh viễn").click();
    await dialog.getByRole("button", { name: "Xoá", exact: true }).click();
    await expect(page).toHaveURL(/\/runs$/);
    expect(api.runs.has(104)).toBe(false);
  });
});
