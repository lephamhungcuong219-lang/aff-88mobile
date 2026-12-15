import { expect, test } from "./support.ts";

const URL_OK = "https://www.douyin.com/video/7351234567890123456";

/** Giới hạn số lần chạy cùng lúc, giới hạn request, vị trí trong hàng đợi. */
test.describe("giới hạn lần chạy cùng lúc", () => {
  // run 106 có sẵn đang chạy: tài khoản đã dùng hết 1 lần được phép
  test.use({ fake: { maxActiveRuns: 1 } });

  test("đủ số lần chạy chưa xong thì báo rõ số lần, không mở trang run", async ({ page, api }) => {
    await page.goto("/");
    await page.getByLabel("Bắt đầu với một link Douyin").fill(URL_OK);
    await page.getByRole("button", { name: "Xử lý video này" }).click();
    await expect(page.getByText("Bạn đang có 1 lần chạy chưa xong (tối đa 1 lần cùng lúc).")).toBeVisible();
    await expect(page.getByText("Đợi một lần chạy xong, hoặc huỷ bớt ở trang Lịch sử, rồi thử lại.")).toBeVisible();
    await expect(page).toHaveURL(/\/$/);
    expect(api.runs.has(200)).toBe(false);

    // huỷ lần chạy đang dở rồi thử lại (lỗi mở bảng cài đặt, nút "Chạy" ngay dưới lỗi): chạy được
    api.runs.get(106)!.detail.status = "cancelled";
    await page.getByRole("button", { name: "Chạy", exact: true }).click();
    await expect(page).toHaveURL(/\/runs\/200$/);
  });
});

test.describe("giới hạn request", () => {
  test.use({ fake: { rateLimited: true } });

  test("gửi quá nhanh thì báo thời gian phải đợi", async ({ page }) => {
    await page.goto("/");
    await page.getByLabel("Bắt đầu với một link Douyin").fill(URL_OK);
    await page.getByRole("button", { name: "Xử lý video này" }).click();
    await expect(page.getByText("Bạn thao tác quá nhanh.")).toBeVisible();
    await expect(page.getByText("Thử lại sau 2 phút.")).toBeVisible();
  });
});

test.describe("hàng đợi", () => {
  test.use({ fake: { queuedRun: true } });

  test("run đang chờ hiện vị trí trong hàng đợi, cập nhật khi tới lượt", async ({ page, api }) => {
    await page.goto("/runs/109");
    await expect(page.getByTestId("queue-position")).toHaveText("Vị trí 2 trong hàng đợi");
    api.queuePosition = 1;
    await expect(page.getByTestId("queue-position")).toHaveText("Chạy tiếp theo", { timeout: 15_000 });
  });

  test("run đang chạy không hiện vị trí", async ({ page, api }) => {
    await page.goto("/runs/106");
    await expect(page.getByRole("button", { name: "Huỷ lần chạy" })).toBeVisible();
    await expect(page.getByTestId("queue-position")).toHaveCount(0);
    expect(api.log).not.toContain("GET /api/runs/106/queue");
  });
});

test.describe("bước chờ suất CPU", () => {
  test.use({ fake: { cpuWaitingRun: true } });

  test("bước đang chờ CPU hiện vị trí trong hàng của CPU, cập nhật khi tới lượt", async ({ page, api }) => {
    await page.goto("/runs/110");
    // bước đang chờ được chọn sẵn, chi tiết giải thích vì sao chờ
    await expect(page.getByTestId("step-waiting")).toContainText("Chờ CPU · vị trí 2");
    await expect(page.getByTestId("step-waiting")).toContainText("bước gọi AI không phải chờ CPU");
    await expect(page.getByRole("button", { name: /Cắt cảnh trong video/ })).toContainText("Chờ CPU · vị trí 2");
    // run đã được nhận: không còn vị trí trong hàng đợi run
    await expect(page.getByTestId("queue-position")).toHaveCount(0);
    api.queuePosition = 1;
    await expect(page.getByTestId("step-waiting")).toContainText("Chờ CPU · vị trí 1", { timeout: 15_000 });
  });
});
