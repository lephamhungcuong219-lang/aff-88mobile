import { GUIDE_KEYS } from "@media/shared";
import { expect, test } from "./support.ts";

/**
 * Video không có file (có trong báo cáo, không có trong output/final): dấu chấm hỏi thay cho cảnh báo chữ, và form
 * phản hồi "Bạn thấy video này bị lỗi?". Run 107: Video 2 thiếu file.
 */
test.describe("Video không có file và phản hồi", () => {
  // hướng dẫn video thiếu file đã xác nhận (hướng dẫn: xem feedback-cta.spec.ts)
  test.beforeEach(({ api }) => {
    api.seen = [...GUIDE_KEYS];
  });

  test("thiếu file: dấu chấm hỏi ở thumbnail và trình phát, không có cảnh báo chữ, không tải được", async ({ page }) => {
    await page.goto("/runs/107/videos");
    await expect(page.getByRole("img", { name: "Video 2: không có file" })).toBeVisible();
    await expect(page.locator(".stat__note").filter({ hasText: "sẵn sàng" })).toHaveText("1 sẵn sàng · 1 chưa có file");
    await expect(page.getByText(/Cần xem lại/)).toHaveCount(0);

    await page.locator(".vitem").nth(1).click();
    await expect(page.locator(".vinfo__eyebrow")).toContainText("VIDEO 2");
    await expect(page.locator(".player__missing")).toContainText("Không có file video");
    await expect(page.locator(".player video")).toHaveCount(0);
    await expect(page.getByText("Chưa có file video này trong thư mục final.")).toHaveCount(0);
    await expect(page.locator(".review")).toHaveCount(0);
    await expect(page.locator(".pager").getByRole("button", { name: "Chưa có file video" })).toBeDisabled();
    // nút tải tất cả chỉ tính video có file
    await expect(page.getByRole("button", { name: /Tải tất cả/ })).toBeVisible();

    // form mở sẵn, đã chọn sẵn "Thiếu video này"
    await expect(page.getByRole("heading", { name: "Bạn thấy video này bị lỗi? Hãy cho chúng tôi biết nhé" })).toBeVisible();
    await expect(page.getByRole("checkbox", { name: "Thiếu video này" })).toHaveAttribute("aria-checked", "true");
  });

  test("gửi phản hồi đầy đủ: sao, vấn đề, lời nhắn, cho phép liên hệ; mở lại vẫn thấy đã gửi", async ({ page, api }) => {
    await page.goto("/runs/107/videos");
    await page.locator(".vitem").nth(1).click();

    await page.getByRole("radiogroup", { name: "Trải nghiệm chung với Acme" }).getByRole("radio", { name: "4 sao" }).click();
    await page.getByRole("radiogroup", { name: /Quy trình tạo video/ }).getByRole("radio", { name: "3 sao" }).click();
    const result = page.getByRole("radiogroup", { name: "Kết quả lần chạy #107" });
    await result.getByRole("radio", { name: "1 sao" }).click();
    // bàn phím: mũi tên phải tăng một sao, focus đi theo
    await page.keyboard.press("ArrowRight");
    await expect(result.getByRole("radio", { name: "2 sao" })).toHaveAttribute("aria-checked", "true");
    await expect(result.getByRole("radio", { name: "2 sao" })).toBeFocused();
    await expect(result).toContainText("Tệ");

    await page.getByRole("checkbox", { name: "Video khác cũng lỗi" }).click();
    await page.getByLabel(/Kể thêm cho chúng tôi/).fill("  Video 2 không có trong thư mục tải về.  ");
    await page.getByLabel("Acme có thể liên hệ với tôi về phản hồi này").check();
    await page.getByRole("button", { name: "Gửi phản hồi" }).click();

    await expect(page.getByRole("status")).toContainText("Cảm ơn bạn đã báo lỗi!");
    await expect(page.getByRole("status")).toContainText("Video 2");
    expect(api.feedback).toHaveLength(1);
    expect(api.feedback[0]).toMatchObject({
      runId: 107,
      videoIndex: 2,
      ratings: { experience: 4, process: 3, result: 2 },
      issues: ["missing_video", "other_videos"],
      message: "Video 2 không có trong thư mục tải về.",
      contactOk: true,
      trigger: "missing",
    });

    // mở lại trang: vẫn là lời cảm ơn (đọc từ server), gửi thêm được
    await page.reload();
    await page.locator(".vitem").nth(1).click();
    await expect(page.getByRole("status")).toContainText("Cảm ơn bạn đã báo lỗi!");
    await page.getByRole("button", { name: "Gửi thêm phản hồi" }).click();
    await expect(page.getByRole("button", { name: "Gửi phản hồi" })).toBeVisible();
    await expect(page.getByRole("checkbox", { name: "Thiếu video này" })).toHaveAttribute("aria-checked", "true");
  });

  test("không chọn gì thì không gửi; lời nhắn quá dài thì báo lỗi", async ({ page, api }) => {
    await page.goto("/runs/107/videos");
    await page.locator(".vitem").nth(1).click();
    await page.getByRole("checkbox", { name: "Thiếu video này" }).click(); // bỏ chọn sẵn
    await page.getByRole("button", { name: "Gửi phản hồi" }).click();
    await expect(page.getByText("Chọn ít nhất một mức sao, một vấn đề, hoặc viết vài dòng.")).toBeVisible();

    await page.getByLabel(/Kể thêm cho chúng tôi/).fill("a".repeat(2001));
    await expect(page.getByText("Tối đa 2.000 ký tự.")).toBeVisible();
    await page.getByRole("button", { name: "Gửi phản hồi" }).click();
    expect(api.feedback).toHaveLength(0);
    expect(api.log.filter((l) => l.startsWith("POST /api/runs/107/feedback"))).toHaveLength(0);
  });

  test("server lỗi: báo lỗi, giữ nguyên nội dung đã nhập", async ({ page, api }) => {
    api.failFeedback = true;
    await page.goto("/runs/107/videos");
    await page.locator(".vitem").nth(1).click();
    await page.getByLabel(/Kể thêm cho chúng tôi/).fill("Thử lỗi");
    await page.getByRole("button", { name: "Gửi phản hồi" }).click();
    await expect(page.getByRole("alert").filter({ hasText: "lỗi giả lập" })).toBeVisible();
    await expect(page.getByLabel(/Kể thêm cho chúng tôi/)).toHaveValue("Thử lỗi");

    api.failFeedback = false;
    await page.getByRole("button", { name: "Gửi phản hồi" }).click();
    await expect(page.getByRole("status")).toContainText("Cảm ơn bạn đã báo lỗi!");
  });

  test("video có file: dòng báo lỗi gọn, bấm mới mở form, Đóng thì thu lại", async ({ page, api }) => {
    await page.goto("/runs/104/videos");
    await expect(page.locator(".feedback")).toHaveCount(0);
    await page.getByRole("button", { name: /Bạn thấy video này bị lỗi\?/ }).click();
    await expect(page.getByText("Hình, tiếng, lời thoại hay phụ đề có chỗ nào chưa ổn?", { exact: false })).toBeVisible();
    // video có file: không có lựa chọn "Thiếu video này"
    await expect(page.getByRole("checkbox", { name: "Thiếu video này" })).toHaveCount(0);
    await page.getByRole("button", { name: "Đóng" }).click();
    await expect(page.locator(".feedback")).toHaveCount(0);

    await page.getByRole("button", { name: /Bạn thấy video này bị lỗi\?/ }).click();
    await page.getByRole("radiogroup", { name: "Kết quả lần chạy #104" }).getByRole("radio", { name: "5 sao" }).click();
    await page.getByRole("button", { name: "Gửi phản hồi" }).click();
    await expect(page.getByRole("status")).toContainText("Cảm ơn bạn đã báo lỗi!");
    expect(api.feedback[0]).toMatchObject({ runId: 104, videoIndex: 1, ratings: { result: 5 }, issues: [], message: "", contactOk: false, trigger: "manual" });
  });
});
