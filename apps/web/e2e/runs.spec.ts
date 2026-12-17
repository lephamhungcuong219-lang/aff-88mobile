import { GUIDE_KEYS } from "@media/shared";
import { expect, test } from "./support.ts";

const URL_OK = "https://www.douyin.com/video/7351234567890123456";

/** Tạo lần chạy từ trang chủ, xem Lịch sử, huỷ / chạy tiếp ở trang Run. */
test.describe("Trang chủ: tạo lần chạy", () => {
  test("link không hợp lệ thì báo lỗi, không tạo run", async ({ page, api }) => {
    await page.goto("/");
    // Chữ không phải link bị chính trình duyệt chặn (ô type="url"); link không phải http(s) thì Acme báo lỗi
    await page.getByLabel("Bắt đầu với một link Douyin").fill("ftp://douyin.com/video/1");
    await page.getByRole("button", { name: "Xử lý video này" }).click();
    await expect(page.getByText("Nhập đầy đủ link video Douyin (https://…).")).toBeVisible();
    expect(api.log).not.toContain("POST /api/runs");
  });

  test("dán link hợp lệ thì tạo run và mở trang tiến độ", async ({ page, api }) => {
    await page.goto("/");
    await page.getByLabel("Bắt đầu với một link Douyin").fill(URL_OK);
    await page.getByRole("button", { name: "Xử lý video này" }).click();
    await expect(page).toHaveURL(/\/runs\/200$/);
    expect(api.runs.get(200)?.detail.sourceUrl).toBe(URL_OK);
    await expect(page.getByRole("button", { name: "Huỷ lần chạy" })).toBeVisible();
  });

  test.describe("lần chạy đầu tiên", () => {
    test.use({ fake: { termsAccepted: false } });

    test("phải đồng ý miễn trừ trách nhiệm mới chạy được", async ({ page, api }) => {
      await page.goto("/");
      await page.getByLabel("Bắt đầu với một link Douyin").fill(URL_OK);
      await page.getByRole("button", { name: "Xử lý video này" }).click();

      const dialog = page.getByRole("dialog");
      await expect(dialog).toContainText("Trước lần chạy đầu tiên");
      await expect(dialog.getByRole("link", { name: /Đọc đầy đủ miễn trừ trách nhiệm/ })).toHaveAttribute("href", "/docs/disclaimer");
      const run = dialog.getByRole("button", { name: "Đồng ý và chạy" });
      await expect(run).toBeDisabled();

      await dialog.getByText("Tôi đã hiểu và đồng ý").click();
      await run.click();
      await expect(page).toHaveURL(/\/runs\/200$/);
      expect(api.termsAccepted).toBe(true);
    });
  });

  test.describe("chưa đăng nhập", () => {
    test.use({ fake: { signedIn: false } });

    test("bấm chạy thì sang đăng ký và giữ link đã dán", async ({ page }) => {
      await page.goto("/");
      await page.getByLabel("Bắt đầu với một link Douyin").fill(URL_OK);
      await page.getByRole("button", { name: "Xử lý video này" }).click();
      await expect(page).toHaveURL(/\/signup$/);
      await page.goto("/");
      await expect(page.getByLabel("Bắt đầu với một link Douyin")).toHaveValue(URL_OK);
    });
  });
});

test.describe("Lịch sử", () => {
  test("liệt kê mọi lần chạy, lọc theo trạng thái, mở một lần chạy", async ({ page }) => {
    await page.goto("/runs");
    for (const id of [101, 104, 105, 106]) await expect(page.getByText(`#${id}`, { exact: true })).toBeVisible();

    await page.getByRole("tab", { name: "Lỗi" }).click();
    await expect(page.getByText("#105", { exact: true })).toBeVisible();
    await expect(page.getByText("#101", { exact: true })).toHaveCount(0);

    await page.getByText("#105", { exact: true }).click();
    await expect(page).toHaveURL(/\/runs\/105/);
  });
});

test.describe("Trang Run", () => {
  test("huỷ lần chạy đang chạy", async ({ page, api }) => {
    await page.goto("/runs/106");
    await page.getByRole("button", { name: "Huỷ lần chạy" }).click();
    await expect.poll(() => api.runs.get(106)?.detail.status).toBe("cancelled");
    await expect(page.getByRole("button", { name: "Huỷ lần chạy" })).toHaveCount(0);
  });

  test("nút huỷ báo trước phí huỷ: lượt miễn phí của tuần trước, hết lượt thì 1.500đ mỗi bước AI đã xong", async ({ page, api }) => {
    const run = api.runs.get(106)!.detail;
    // bước AI "Nấu các cảnh" và "Chuẩn bị nội dung thoại" đã xong
    run.steps = run.steps.map((s) => (s.key === "gemini_reorder" || s.key === "gemini_voiceover" ? { ...s, status: "success" } : s));
    await page.goto("/runs/106");
    await expect(page.getByTestId("cancel-fee")).toHaveText("dùng 1 lượt miễn phí · còn 2/2");

    api.freeCancelsLeft = 0;
    await page.reload();
    await expect(page.getByTestId("cancel-fee")).toHaveText("3,000đ");
    // tốn tiền: hỏi lại trước, "Tiếp tục chạy" thì không huỷ
    await page.getByRole("button", { name: /Huỷ lần chạy/ }).click();
    await expect(page.getByTestId("cancel-confirm")).toContainText("Huỷ lúc này sẽ bị trừ 3,000đ");
    await page.getByRole("button", { name: "Tiếp tục chạy" }).click();
    expect(api.runs.get(106)?.detail.status).toBe("running");
    await page.getByRole("button", { name: /Huỷ lần chạy/ }).click();
    await page.getByRole("button", { name: "Huỷ và trả 3,000đ" }).click();
    await expect.poll(() => api.runs.get(106)?.detail.status).toBe("cancelled");
    await expect(page.getByText("Bạn đã huỷ sau khi 2 bước AI chạy xong nên bị trừ 3,000đ phí huỷ.", { exact: false })).toBeVisible();
  });

  test("huỷ bằng lượt miễn phí: hỏi lại, nói rõ còn bao nhiêu lượt, huỷ xong báo số lượt còn lại", async ({ page, api }) => {
    const run = api.runs.get(106)!.detail;
    run.steps = run.steps.map((s) => (s.key === "gemini_reorder" ? { ...s, status: "success" } : s));
    await page.goto("/runs/106");
    await page.getByRole("button", { name: /Huỷ lần chạy/ }).click();
    await expect(page.getByTestId("cancel-confirm")).toContainText("dùng 1 lượt huỷ miễn phí của tuần (còn 2/2, huỷ xong còn 1)");
    await page.getByRole("button", { name: "Huỷ, dùng 1 lượt miễn phí" }).click();
    await expect.poll(() => api.runs.get(106)?.detail.status).toBe("cancelled");
    await expect(page.getByText("Tuần này còn 1 lượt huỷ miễn phí.", { exact: false })).toBeVisible();
  });

    test("bước AI đang chạy: giữa vòng xoay là số thứ tự lần chạy (gồm các run trước trong chuỗi)", async ({ page, api }) => {
    const run = api.runs.get(106)!.detail;
    const at = run.steps.findIndex((s) => s.key === "gemini_reorder");
    run.steps = run.steps.map((s, i) =>
      i < at ? { ...s, status: "success" } : i === at ? { ...s, status: "running", attempts: 2 } : { ...s, status: "pending" },
    );
    run.currentStep = "gemini_reorder";
    run.retry = { ...run.retry, prior: { gemini_reorder: 1 } };
    await page.goto("/runs/106");
    await expect(page.getByTestId("attempt-gemini_reorder")).toHaveText("3");
    await expect(page.getByTestId("attempt-gemini_reorder")).toHaveAttribute("title", "Đang chạy lần thứ 3");
  });

  test("chưa có bước AI nào xong: nút huỷ vẫn báo số lượt miễn phí còn lại, huỷ không hỏi lại", async ({ page, api }) => {
    api.freeCancelsLeft = 1;
    await page.goto("/runs/106");
    await expect(page.getByTestId("cancel-fee")).toHaveText("chưa mất lượt · còn 1/2 lượt miễn phí");
    await page.getByRole("button", { name: /Huỷ lần chạy/ }).click();
    await expect.poll(() => api.runs.get(106)?.detail.status).toBe("cancelled");
  });

  test("key của bạn: huỷ không mất phí dù bước AI đã xong", async ({ page, api }) => {
    const run = api.runs.get(106)!.detail;
    run.billing = { ...run.billing!, keyMode: "own" };
    run.steps = run.steps.map((s) => (s.key === "gemini_reorder" ? { ...s, status: "success" } : s));
    api.freeCancelsLeft = 0;
    await page.goto("/runs/106");
    await expect(page.getByRole("button", { name: "Huỷ lần chạy" })).toBeVisible();
    await expect(page.getByTestId("cancel-fee")).toHaveCount(0);
  });

  test("bước lấy kết quả có sẵn trong kho: ghi \"Có sẵn\" và giải thích ở chi tiết bước", async ({ page, api }) => {
    const run = api.runs.get(104)!.detail;
    run.steps = run.steps.map((s) => (s.key === "split_video" ? { ...s, fromCache: true } : s));
    await page.goto("/runs/104");
    const node = page.getByRole("button", { name: /Cắt cảnh trong video/ });
    await expect(node).toContainText("Có sẵn");
    await node.click();
    await expect(page.getByTestId("step-from-cache")).toContainText("dùng lại kết quả có sẵn");
  });

    test("lần chạy lỗi: chạy tiếp từ bước bị lỗi", async ({ page, api }) => {
    api.seen = [...GUIDE_KEYS]; // hướng dẫn run lỗi: xem run-failed.spec.ts
    await page.goto("/runs/105");
    const resume = page.getByRole("button", { name: /Chạy tiếp từ bước 6/ });
    await expect(resume).toBeVisible();
    await resume.click();
    await expect.poll(() => api.runs.get(105)?.detail.status).toBe("running");
    await expect(page.getByRole("button", { name: "Huỷ lần chạy" })).toBeVisible();
  });

  test("lần chạy xong: nút xem video mở trang Video", async ({ page }) => {
    await page.goto("/runs/104");
    await page.getByRole("link", { name: "Xem 2 video" }).or(page.getByRole("button", { name: "Xem 2 video" })).first().click();
    await expect(page).toHaveURL(/\/runs\/104\/videos/);
  });
});

test.describe("Phí ước tính của lần chạy đang chạy", () => {
  test("trước kế hoạch: tối đa theo số video tối đa; sau khi Gemini lên kế hoạch: theo số video đã chốt", async ({ page, api }) => {
    const charge = page.locator(".stat").filter({ hasText: "Phí ước tính" });
    await page.goto("/runs/106");
    await expect(charge).toContainText("Tối đa 21,000đ");
    await expect(charge).toContainText("Chỉ trừ khi lần chạy hoàn tất");

    // bước "Nấu các cảnh" xong: Gemini chốt 2 video, khoản giữ chỗ hạ còn 2 × 7,000đ
    const billing = api.runs.get(106)!.detail.billing!;
    billing.plannedVideos = 2;
    billing.held = 14_000;
    await page.reload();
    await expect(charge).toContainText("14,000đ");
    await expect(charge).not.toContainText("Tối đa");
    await expect(charge).toContainText("2 video theo kế hoạch × 7,000đ · chỉ tính video làm xong");

    // cả 2 video nằm trong lượt miễn phí tuần đầu
    billing.held = 0;
    billing.freeVideosHeld = 2;
    await page.reload();
    await expect(charge).toContainText("Miễn phí");
    await expect(charge).toContainText("2 video theo kế hoạch (2 miễn phí)");
  });
});

