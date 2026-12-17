import { expect, test } from "./support.ts";

/** Trang Video: giọng đọc lời thoại của từng video hiện ở đầu khung "Lời thoại & phụ đề". */
test("hiện giọng đọc của video đang xem, đổi video thì đổi giọng", async ({ page }) => {
  await page.goto("/runs/104/videos");
  const chip = page.locator(".vo__voice");
  await expect(chip).toHaveText("Giọng đọc: Charon· Rõ ràng, thông tin");
  await page.getByRole("button", { name: "Sau →" }).click();
  await expect(chip).toHaveText("Giọng đọc: Zephyr· Tươi sáng");
});
