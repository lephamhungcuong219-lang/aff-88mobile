import { expect, test } from "./support.ts";

/** Admin → Hệ thống: hàng đợi, số run chạy cùng lúc, sự cố, kênh cảnh báo; mức riêng của tài khoản VIP. */
test.describe("Admin: Hệ thống", () => {
  test.use({ fake: { queuedRun: true } });

  test("xem hàng đợi và máy chủ, đổi số task CPU cùng lúc, tạm dừng, về mặc định", async ({ page, api }) => {
    await page.goto("/acmeemca/kratos#system");
    const sys = page.getByTestId("adm-system");
    await expect(sys).toContainText("Server này đang giữ hàng đợi");
    await expect(sys).toContainText("Gợi ý cho máy này: 2 task CPU cùng lúc");
    // suất tài nguyên: task CPU đang chạy và đang chờ theo thứ tự xoay vòng
    const pools = sys.getByTestId("adm-pools");
    await expect(pools.getByRole("row", { name: /CPU \(ffmpeg, OpenCV\)/ })).toContainText("1 / 1");
    await expect(pools).toContainText("1. #110 Cắt cảnh trong video");
    await expect(pools).toContainText("2. #106 Ghép các clips đã nấu thành video");
    await expect(pools.getByRole("row", { name: /Gemini/ })).toContainText("0 / 8");
    await expect(sys.getByRole("link", { name: "#106" }).first()).toBeVisible();
    await expect(sys).toContainText("chạy tiếp 1 lần sau khi server khởi động lại");
    await expect(sys).toContainText("Chờ · vị trí 1");
    await expect(sys).toContainText("8 lõi");

    const input = sys.getByLabel("Số task CPU cùng lúc");
    await expect(input).toHaveValue("1");
    await input.fill("3");
    await sys.getByRole("button", { name: "Lưu", exact: true }).click();
    await expect(page.getByText("Đã lưu", { exact: true })).toBeVisible();
    expect(api.concurrency).toBe(3);

    await sys.getByRole("button", { name: "Tạm dừng hàng đợi" }).click();
    await expect(sys).toContainText("Đang tạm dừng: run mới chỉ xếp hàng");
    expect(api.concurrency).toBe(0);

    await sys.getByRole("button", { name: "Về mặc định (1)" }).click();
    await expect(sys.getByRole("button", { name: "Tạm dừng hàng đợi" })).toBeVisible();
    expect(api.adminWrites.map((w) => w.body)).toEqual([{ pipelineConcurrency: 3 }, { pipelineConcurrency: 0 }, { pipelineConcurrency: null }]);
  });

  test("quy tắc AI: đổi % cảnh được bỏ sót khi dùng hết mọi cảnh, về mặc định", async ({ page, api }) => {
    await page.goto("/acmeemca/kratos#system");
    const card = page.getByTestId("adm-ai-rules");
    await expect(card).toContainText("cố gắng dùng hết");
    const input = card.getByLabel("Phần trăm cảnh được bỏ sót");
    await expect(input).toHaveValue("10");
    const save = card.getByRole("button", { name: "Lưu % cảnh được bỏ sót" });
    await expect(save).toBeDisabled();
    await input.fill("150");
    await expect(save).toBeDisabled();
    await input.fill("15");
    await save.click();
    await expect(page.getByText("Đã lưu", { exact: true })).toBeVisible();
    expect(api.unusedScenesPercent).toBe(15);
    await expect(save).toBeDisabled();

    await card.getByRole("button", { name: "% cảnh được bỏ sót về mặc định" }).click();
    await expect(input).toHaveValue("10");
    expect(api.adminWrites.map((w) => w.body)).toEqual([{ unusedScenesPercent: 15 }, { unusedScenesPercent: null }]);
  });

  test("sự cố hệ thống: đánh dấu đã xử lý, xem cả đã xử lý; gửi tin thử", async ({ page, api }) => {
    await page.goto("/acmeemca/kratos#system");
    const events = page.getByTestId("adm-system-events");
    await expect(page.getByText("Sự cố hệ thống (2 chưa xử lý)")).toBeVisible();
    await expect(events).toContainText("Run lỗi do hệ thống");
    await expect(events).toContainText("Ổ đĩa sắp đầy");
    await expect(page.getByText("Đang gửi tới: telegram")).toBeVisible();

    await events.getByRole("row", { name: /Ổ đĩa sắp đầy/ }).getByRole("button", { name: "Đã xử lý" }).click();
    await expect(page.getByText("Sự cố hệ thống (1 chưa xử lý)")).toBeVisible();
    await expect(events).not.toContainText("Ổ đĩa sắp đầy");
    expect(api.systemEvents.find((e) => e.id === 2)!.resolvedAt).not.toBeNull();

    await page.getByLabel("Chỉ chưa xử lý").uncheck();
    await expect(events.getByRole("row", { name: /Ổ đĩa sắp đầy/ }).getByRole("button", { name: "Mở lại" })).toBeVisible();

    await page.getByRole("button", { name: "Gửi tin thử" }).click();
    await expect(page.getByText("Đã gửi tin thử")).toBeVisible();
  });

  test("đặt số lần chạy cùng lúc riêng cho một tài khoản (VIP)", async ({ page, api }) => {
    await page.goto("/acmeemca/kratos#system");
    // mở tài khoản từ bảng hàng đợi
    await page.getByTestId("adm-system").getByRole("button", { name: "#1" }).first().click();
    const card = page.getByTestId("adm-max-runs");
    await expect(card).toContainText("mặc định của server (2)");
    const input = card.getByLabel("Số lần chạy cùng lúc tối đa");
    await expect(input).toHaveValue("");
    await input.fill("5");
    await card.getByRole("button", { name: "Lưu" }).click();
    await expect(page.getByText("Đã lưu giới hạn")).toBeVisible();
    await expect(input).toHaveValue("5");
    await input.fill("");
    await card.getByRole("button", { name: "Lưu" }).click();
    await expect(input).toHaveValue("");
    expect(api.adminWrites.map((w) => w.body)).toEqual([{ maxActiveRuns: 5 }, { maxActiveRuns: null }]);
  });
});
