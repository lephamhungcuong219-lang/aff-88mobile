import { expect, test } from "./support.ts";

/**
 * Hộp thư hỗ trợ: nút chuông nổi ở góc phải dưới trên mọi trang (trừ trang admin), admin trả lời phản hồi thì thành
 * chủ đề chat có trích phản hồi, người dùng nhắn tiếp / mở chủ đề mới, admin trả lời ở tab Tin nhắn.
 */
const fab = (page: import("@playwright/test").Page) => page.locator(".support__fab");

test.describe("Nút chuông hỗ trợ", () => {
  test("có trên mọi trang của người dùng, không có ở trang admin", async ({ page }) => {
    for (const path of ["/", "/runs", "/runs/104/videos", "/docs"]) {
      await page.goto(path);
      await expect(fab(page), path).toBeVisible();
    }
    await page.goto("/acmeemca/kratos");
    await expect(page.getByText("Acme admin")).toBeVisible();
    await expect(fab(page)).toHaveCount(0);
  });

  test.describe("chưa đăng nhập", () => {
    test.use({ fake: { signedIn: false } });
    test("mở ra mời đăng nhập", async ({ page }) => {
      await page.goto("/docs");
      await fab(page).click();
      const panel = page.getByRole("dialog", { name: "Hỗ trợ Acme" });
      await expect(panel).toContainText("Đăng nhập để nhắn cho Acme");
      await expect(panel.getByRole("link", { name: "Đăng nhập" })).toHaveAttribute("href", "/signin");
    });
  });

  test("admin trả lời phản hồi: số chưa đọc trên chuông, chủ đề trích phản hồi, đọc rồi thì hết số, nhắn tiếp", async ({ page, api }) => {
    api.feedback.push({
      id: 50, runId: 104, videoIndex: null, trigger: "success_prompt", stepKey: null, ratings: { result: 3 }, issues: [],
      message: "Chưa tốt lắm, chạy còn lỗi nhiều", contactOk: false, status: "new", reply: null, resolvedAt: null,
      createdAt: "2026-12-14T02:00:00.000Z", userId: 1, context: { runStatus: "success" },
    });
    // admin bấm Lưu ở tab Phản hồi (như request PATCH thật)
    api.handle({ method: "PATCH", pathname: "/api/acmeemca/kratos/feedback/50", body: { reply: "Cảm ơn bạn, Acme đang xem lại run này." } });

    await page.goto("/");
    await expect(page.locator(".support__badge")).toHaveText("1");
    await fab(page).click();
    const panel = page.getByRole("dialog", { name: "Hỗ trợ Acme" });
    const item = panel.locator(".support__thread").first();
    await expect(item).toContainText("Phản hồi về lần chạy #104");
    await expect(item).toContainText("Trả lời phản hồi của bạn");
    await expect(item).toContainText("Acme: Cảm ơn bạn, Acme đang xem lại run này.");
    await item.click();

    await expect(panel.locator(".support__quote")).toContainText("Lần chạy #104 · 3 sao");
    await expect(panel.locator(".support__quote")).toContainText("Chưa tốt lắm, chạy còn lỗi nhiều");
    await expect(panel.locator(".support__msg--admin")).toContainText("Cảm ơn bạn, Acme đang xem lại run này.");
    await expect(page.locator(".support__badge")).toHaveCount(0); // panel mở: không có số; đóng lại cũng hết
    await panel.getByLabel("Nhập tin nhắn…").fill("Run này video 2 bị giật hình ạ");
    await panel.getByLabel("Nhập tin nhắn…").press("Enter");
    await expect(panel.locator(".support__msg--user")).toContainText("Run này video 2 bị giật hình ạ");
    expect(api.threads[0]!.messages.map((m) => m.author)).toEqual(["admin", "user"]);

    await page.keyboard.press("Escape");
    await expect(panel).toHaveCount(0);
    await expect(page.locator(".support__badge")).toHaveCount(0);
  });

  test("tự mở chủ đề mới để liên hệ gấp", async ({ page, api }) => {
    await page.goto("/runs");
    await fab(page).click();
    const panel = page.getByRole("dialog", { name: "Hỗ trợ Acme" });
    await expect(panel).toContainText("Chưa có cuộc trò chuyện nào");
    await panel.getByRole("button", { name: "Nhắn tin mới" }).click();
    const box = panel.getByRole("textbox");
    await box.fill("Mình nạp 100k mà chưa thấy vào ví");
    await panel.getByRole("button", { name: "Gửi" }).click();
    await expect(panel.locator(".support__head")).toContainText("Mình nạp 100k mà chưa thấy vào ví");
    await expect(panel.locator(".support__msg--user")).toHaveCount(1);
    expect(api.threads).toHaveLength(1);

    await panel.getByRole("button", { name: "Quay lại" }).click();
    await expect(panel.locator(".support__thread")).toHaveCount(1);
  });
});

test.describe("Admin: tab Tin nhắn", () => {
  test.use({ fake: { seedFeedback: true } });

  test("thấy chủ đề chưa đọc, trả lời trong cùng chủ đề, đóng chủ đề; tab Phản hồi mở thẳng cuộc trò chuyện", async ({ page, api }) => {
    const th = api.supportThread("Mình nạp tiền chưa vào ví");
    api.supportMessage(th, "user", "Mình nạp tiền chưa vào ví");

    await page.goto("/acmeemca/kratos#support");
    await expect(page.getByRole("button", { name: "Tin nhắn (1 chưa đọc)" })).toBeVisible();
    await page.locator('[data-thread="1"]').click();
    const chat = page.locator(".spx__chat");
    await expect(chat).toContainText("Mình nạp tiền chưa vào ví");
    await chat.getByLabel("Trả lời chủ đề").fill("Acme đã cộng tiền cho bạn rồi nhé.");
    await chat.getByRole("button", { name: "Gửi" }).click();
    await expect.poll(() => api.threads[0]!.messages.map((m) => m.author)).toEqual(["user", "admin"]);
    await expect(chat).toContainText("Acme đã cộng tiền cho bạn rồi nhé.");
    await chat.getByRole("button", { name: "Đóng chủ đề" }).click();
    await expect.poll(() => api.threads[0]!.status).toBe("closed");

    // trả lời phản hồi ở tab Phản hồi → nút mở cuộc trò chuyện của phản hồi đó
    await page.goto("/acmeemca/kratos#feedback");
    const item = page.locator('[data-feedback="2"]');
    await item.getByLabel("Trả lời phản hồi 2").fill("Đã hoàn tiền video 2.");
    await item.getByRole("button", { name: "Lưu" }).click();
    await item.getByRole("button", { name: "Mở cuộc trò chuyện" }).click();
    await expect(page.locator(".spx__chat .support__quote")).toContainText("Trả lời phản hồi #2");
    await expect(page.locator(".spx__chat")).toContainText("Đã hoàn tiền video 2.");
  });
});
