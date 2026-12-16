import { expect, test } from "./support.ts";

/** Admin → Chỉ số MVP: 3 chỉ số so với mục tiêu, bảng theo tuần, người nên hỏi, ghi kết quả phỏng vấn, tài khoản nội bộ. */
test.describe("Admin: Chỉ số MVP", () => {
  test("xem chỉ số so với mục tiêu và theo tuần đăng ký; đổi khoảng thời gian", async ({ page }) => {
    await page.goto("/acmeemca/kratos#metrics");
    const box = page.getByTestId("adm-metrics");
    await expect(box).toContainText("40 người đăng ký trong 90 ngày qua");
    await expect(box).toContainText("Không tính 2 tài khoản nội bộ");

    const act = page.getByTestId("kpi-activation");
    await expect(act).toContainText("60%");
    await expect(act).toContainText("Đạt mục tiêu");
    await expect(act).toContainText("21 / 35 người · mục tiêu trên 50%");
    await expect(act).toContainText("Chưa đủ 7 ngày: 5 người (2 đã có video)");
    await expect(act).toHaveClass(/is-good/);

    const ret = page.getByTestId("kpi-retention");
    await expect(ret).toContainText("20%");
    await expect(ret).toContainText("Gần đạt");
    await expect(ret).toHaveClass(/is-warn/);

    const pay = page.getByTestId("kpi-payment");
    await expect(pay).toContainText("8.3%");
    await expect(pay).toContainText("1 / 12 người · mục tiêu 10–15% trở lên");
    await expect(pay).toContainText("Mẫu còn nhỏ");
    await expect(pay).toContainText("Nạp khi chưa hết miễn phí: 1 người");

    const cohorts = page.getByTestId("metrics-cohorts");
    await expect(cohorts.getByRole("row")).toHaveCount(3);
    await expect(cohorts.getByRole("row").nth(1)).toHaveClass(/adm-cohort--young/);
    await expect(cohorts.getByRole("row").nth(2)).toContainText("60% (6/10)");

    await page.getByTestId("metrics-period").selectOption("30");
    await expect(box).toContainText("12 người đăng ký trong 30 ngày qua");
  });

  test("ghi kết quả hỏi trực tiếp, thấy trong tóm tắt; xoá ghi chép", async ({ page, api }) => {
    await page.goto("/acmeemca/kratos#metrics");
    const kpi = page.getByTestId("kpi-interviews");
    await expect(kpi).toContainText("0 / 5–10");

    const cand = page.getByTestId("metrics-candidates");
    await expect(cand.getByRole("row").nth(1)).toContainText("Chị Lan");
    await expect(cand.getByRole("row").nth(1)).toContainText("0901234567");
    await expect(cand.getByRole("row").nth(1)).toContainText("Cho liên hệ · kết quả 4.5/5");
    await cand.getByRole("row").nth(1).getByRole("button", { name: "Ghi kết quả" }).click();

    const form = page.getByTestId("interview-form");
    await form.getByLabel("Lượt xem cao nhất").fill("12.000");
    await form.getByLabel("Số đơn ra được").fill("3");
    await form.getByLabel("Kênh bị phạt").selectOption("no");
    await form.getByLabel("Ghi chú").fill("TikTok, ngách mỹ phẩm");
    await form.getByRole("button", { name: "Lưu" }).click();
    await expect(page.getByText("Đã ghi kết quả")).toBeVisible();
    await expect(form).toBeHidden();
    expect(api.adminWrites.at(-1)).toEqual({
      path: "/metrics/interviews",
      body: { userId: 7, channel: "zalo", views: "12000", orders: "3", penalized: false, note: "TikTok, ngách mỹ phẩm" },
    });

    await expect(kpi).toContainText("1 / 5–10");
    await expect(kpi).toContainText("12.000");
    await expect(kpi.getByRole("row", { name: /Có ra đơn/ })).toContainText("100% (1 / 1)");
    const list = page.getByTestId("metrics-interviews");
    await expect(list).toContainText("TikTok, ngách mỹ phẩm");

    page.once("dialog", (d) => void d.accept());
    await list.getByRole("button", { name: "Xoá" }).click();
    await expect(list).toContainText("Chưa có ghi chép nào");
    await expect(kpi).toContainText("0 / 5–10");
  });

  test("đánh dấu tài khoản nội bộ ở chi tiết người dùng", async ({ page, api }) => {
    await page.goto("/acmeemca/kratos#metrics");
    await page.getByTestId("metrics-candidates").getByRole("button", { name: "#7 Chị Lan" }).click();
    const box = page.getByTestId("adm-internal");
    await expect(box).toContainText("Hết miễn phí lần đầu: chưa");
    await box.getByLabel("Tài khoản nội bộ / thử").click();
    await expect(page.getByText("Đã đánh dấu tài khoản nội bộ")).toBeVisible();
    expect(api.userInternal).toBe(true);
    await expect(box.getByLabel("Tài khoản nội bộ / thử")).toBeChecked();
  });
});
