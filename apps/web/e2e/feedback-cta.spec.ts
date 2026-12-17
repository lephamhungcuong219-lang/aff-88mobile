import { GUIDE_KEYS } from "@media/shared";
import type { Page } from "@playwright/test";
import { expect, test } from "./support.ts";

/**
 * Thu thập phản hồi theo từng kịch bản run (CTA + hướng dẫn một lần):
 * - run lỗi do hệ thống (105): hướng dẫn 2 bước (node lỗi → nút báo lỗi), form báo lỗi tự điền ngữ cảnh
 * - run lỗi do người dùng (108): không hướng dẫn, nút báo lỗi là nút phụ
 * - run thành công không cảnh báo (104): thẻ chấm sao sau khi xem video
 * - vượt ngưỡng trùng (101): bước cuối hướng dẫn mở form về cảnh báo
 * - thiếu file final (107): banner, hướng dẫn 2 bước, sự cố tự ghi nhận
 * - admin: trang Trải nghiệm người dùng, hộp thư Phản hồi, trả lời người dùng
 */

const popover = (page: Page) => page.locator(".guide__pop");
const ALL_SEEN = [...GUIDE_KEYS];

test.describe("Run lỗi do hệ thống", () => {
  test("hướng dẫn 2 bước: chỉ vào bước lỗi rồi tới nút báo lỗi; Gửi phản hồi mở form tự điền ngữ cảnh", async ({ page, api }) => {
    await page.goto("/runs/105");
    await expect(popover(page)).toContainText("Bước này gặp sự cố");
    await expect(popover(page)).toContainText("Đôi lúc trong quá trình chạy, chúng tôi không tránh khỏi sai sót.");
    await expect(popover(page)).toContainText("1/2");
    // ô sáng nằm đúng trên node bị lỗi, popover phía trên node
    const node = page.locator('[data-guide="run-failed"]');
    await expect(node).toHaveClass(/is-failed/);
    await expect(popover(page)).toHaveClass(/is-above/);
    // hướng dẫn chặn trang: Esc không đóng
    await page.keyboard.press("Escape");
    await expect(popover(page)).toContainText("Bước này gặp sự cố");

    await popover(page).getByRole("button", { name: "Tiếp" }).click();
    await expect(popover(page)).toContainText("Cho chúng tôi biết tại đây nha 😉");
    await expect(popover(page).getByRole("button", { name: "Để sau" })).toBeVisible();
    await popover(page).getByRole("button", { name: "Gửi phản hồi" }).click();
    await expect(popover(page)).toHaveCount(0);
    await expect.poll(() => api.pageGuides()).toEqual(["run-failed", "run-failed-feedback"]);

    // form báo lỗi: tiêu đề riêng, nhắc không tính phí, chọn sẵn "lẽ ra phải chạy được", không hỏi điểm kết quả
    const form = page.locator('form.feedback[data-trigger="run_failed"]');
    await expect(form.getByRole("heading", { name: "Báo lỗi lần chạy này cho chúng tôi" })).toBeVisible();
    await expect(form).toContainText("Run lỗi không bị tính phí");
    await expect(form).toContainText("Nấu các cảnh");
    await expect(form.getByRole("checkbox", { name: "Bước này lẽ ra phải chạy được" })).toHaveAttribute("aria-checked", "true");
    await expect(form.getByRole("radiogroup", { name: /Kết quả lần chạy/ })).toHaveCount(0);
    await form.getByLabel(/Kể thêm cho chúng tôi/).fill("Hôm qua link này vẫn chạy được.");
    await form.getByLabel("Acme có thể liên hệ với tôi về phản hồi này").check();
    await form.getByRole("button", { name: "Gửi phản hồi" }).click();

    await expect(page.getByRole("status")).toContainText("Chúng tôi đã nhận phản hồi về lần chạy này");
    expect(api.feedback[0]).toMatchObject({
      runId: 105,
      videoIndex: null,
      trigger: "run_failed",
      stepKey: "gemini_reorder",
      issues: ["should_have_worked"],
      contactOk: true,
      context: { runStatus: "failed", errorCode: "E_GEMINI" },
    });

    // mở lại: hướng dẫn không hiện nữa
    await page.reload();
    await expect(page.locator(".banner--danger")).toBeVisible();
    await expect(popover(page)).toHaveCount(0);
  });

  test("Để sau: không mở form; vẫn báo lỗi được từ banner hoặc ô lỗi của bước", async ({ page, api }) => {
    await page.goto("/runs/105");
    await popover(page).getByRole("button", { name: "Tiếp" }).click();
    await popover(page).getByRole("button", { name: "Để sau" }).click();
    await expect(popover(page)).toHaveCount(0);
    await expect(page.locator("form.feedback")).toHaveCount(0);

    const cta = page.locator(".banner--danger").getByRole("button", { name: "Báo lỗi này cho chúng tôi" });
    await expect(cta).toHaveClass(/btn--primary/);
    await expect(page.locator(".banner--danger")).toContainText("Lẽ ra phải chạy được?");
    await page.locator(".error-box").getByRole("button", { name: /Báo lỗi này cho chúng tôi/ }).click();
    await expect(page.locator('form.feedback[data-trigger="run_failed"]')).toBeVisible();
    await page.getByRole("button", { name: "Đóng" }).click();
    await expect(page.locator("form.feedback")).toHaveCount(0);
    expect(api.feedback).toHaveLength(0);
  });
});

test.describe("Run lỗi do người dùng", () => {
  test("lỗi key của người dùng: không có hướng dẫn, nút báo lỗi là nút phụ, không chọn sẵn vấn đề", async ({ page, api }) => {
    await page.goto("/runs/108");
    await expect(page.locator(".banner--danger")).toContainText("E_AUTH");
    await expect(popover(page)).toHaveCount(0);
    const cta = page.locator(".banner--danger").getByRole("button", { name: "Báo lỗi này cho chúng tôi" });
    await expect(cta).not.toHaveClass(/btn--primary/);
    await expect(page.locator(".banner--danger")).not.toContainText("Lẽ ra phải chạy được?");
    await cta.click();
    await expect(page.getByRole("checkbox", { name: "Bước này lẽ ra phải chạy được" })).toHaveAttribute("aria-checked", "false");
    expect(api.pageGuides()).toEqual([]);
  });
});

test.describe("Run thành công, không cảnh báo: chấm sao nhanh", () => {
  test("chỉ hỏi sau khi xem video; 5 sao gửi ngay bằng một chạm; mở lại thấy lời cảm ơn", async ({ page, api }) => {
    await page.goto("/runs/104/videos");
    await expect(page.locator(".vinfo__eyebrow")).toContainText("VIDEO 1");
    await expect(page.locator(".rate")).toHaveCount(0); // chưa xem video: chưa hỏi
    await page.locator(".player video").dispatchEvent("play");
    const card = page.locator(".rate");
    await expect(card).toContainText("Video lần này thế nào?");
    await card.getByRole("radio", { name: "5 sao" }).click();
    await expect(page.locator(".rate--done")).toContainText("Cảm ơn bạn đã chấm 5 sao");
    expect(api.feedback[0]).toMatchObject({ runId: 104, videoIndex: null, trigger: "success_prompt", ratings: { result: 5 }, issues: [] });

    await page.reload();
    await expect(page.locator(".rate--done")).toContainText("Cảm ơn bạn đã chấm 5 sao");
  });

  test("Acme trả lời lần chấm sao: mở lại trang run thấy lời nhắn dưới lời cảm ơn", async ({ page, api }) => {
    await page.goto("/runs/104/videos");
    await page.locator(".player video").dispatchEvent("play");
    await page.locator(".rate").getByRole("radio", { name: "5 sao" }).click();
    await expect(page.locator(".rate--done")).toContainText("Cảm ơn bạn đã chấm 5 sao");
    await expect(page.locator(".rate--done .feedback__reply")).toHaveCount(0);

    api.feedback[0]!.reply = "Cảm ơn quý khách hàng đã tin tưởng ạ!"; // admin → Phản hồi → Lưu
    await page.reload();
    await expect(page.locator(".rate--done .feedback__reply")).toHaveText("Acme trả lời: Cảm ơn quý khách hàng đã tin tưởng ạ!");
  });

  test("đã xem video nhưng chưa chấm: mở lại trang vẫn hỏi, không bắt xem lại", async ({ page }) => {
    await page.goto("/runs/104/videos");
    await page.locator(".player video").dispatchEvent("play");
    await expect(page.locator(".rate")).toContainText("Video lần này thế nào?");
    await page.reload();
    await expect(page.locator(".rate")).toContainText("Video lần này thế nào?");
  });

  test("1–3 sao: hỏi thêm điều gì chưa ổn rồi mới gửi", async ({ page, api }) => {
    await page.goto("/runs/104/videos");
    await page.locator(".player video").dispatchEvent("play");
    await page.locator(".rate").getByRole("radio", { name: "2 sao" }).click();
    await expect(page.locator(".rate")).toContainText("Điều gì chưa ổn?");
    expect(api.feedback).toHaveLength(0);
    await page.locator(".rate").getByRole("checkbox", { name: "Lời thoại, phụ đề sai" }).click();
    await page.locator(".rate textarea").fill("Giọng đọc nhanh quá.");
    await page.locator(".rate").getByRole("button", { name: "Gửi phản hồi" }).click();
    await expect(page.locator(".rate--done")).toContainText("2 sao");
    expect(api.feedback[0]).toMatchObject({ trigger: "success_prompt", ratings: { result: 2 }, issues: ["voiceover"], message: "Giọng đọc nhanh quá." });
  });

  test("Để sau: không hỏi lại ở run này", async ({ page, api }) => {
    await page.goto("/runs/104/videos");
    await page.locator(".player video").dispatchEvent("play");
    await page.locator(".rate").getByRole("button", { name: "Để sau" }).click();
    await expect(page.locator(".rate")).toHaveCount(0);
    await page.reload();
    await page.locator(".player video").dispatchEvent("play");
    await page.waitForTimeout(300);
    await expect(page.locator(".rate")).toHaveCount(0);
    expect(api.feedback).toHaveLength(0);
  });

  test("chưa xem video hoặc đã bấm Để sau: vẫn có nút tự chấm điểm", async ({ page, api }) => {
    await page.goto("/runs/104/videos");
    const open = page.getByRole("button", { name: "Chấm điểm lần chạy này" });
    await expect(open).toBeVisible(); // chưa xem video: thẻ chưa tự hiện nhưng có nút
    await open.click();
    await expect(page.locator(".rate")).toContainText("Video lần này thế nào?");
    await page.locator(".rate").getByRole("button", { name: "Để sau" }).click();
    await expect(page.locator(".rate")).toHaveCount(0);

    await page.reload();
    await page.locator(".player video").dispatchEvent("play");
    await open.click(); // đã bấm Để sau ở run này: chỉ còn nút nhỏ
    await page.locator(".rate").getByRole("radio", { name: "4 sao" }).click();
    await expect(page.locator(".rate--done")).toContainText("Cảm ơn bạn đã chấm 4 sao");
    await expect(open).toHaveCount(0);
    expect(api.feedback[0]).toMatchObject({ runId: 104, trigger: "success_prompt", ratings: { result: 4 } });
  });

  test("run có cảnh báo hoặc thiếu file: không hiện thẻ chấm sao", async ({ page, api }) => {
    api.seen = ALL_SEEN;
    for (const id of [101, 107]) {
      await page.goto(`/runs/${id}/videos`);
      await expect(page.locator(".vitem").first()).toBeVisible();
      const video = page.locator(".player video");
      if (await video.count()) await video.dispatchEvent("play");
      await page.waitForTimeout(200);
      await expect(page.locator(".rate")).toHaveCount(0);
    }
  });
});

test.describe("Vượt ngưỡng trùng", () => {
  test("bước cuối hướng dẫn chỉ tới dòng báo lỗi; Gửi phản hồi mở form về cảnh báo", async ({ page, api }) => {
    api.seen = ["overlap-source", "overlap-videos"]; // tài khoản cũ: chỉ còn bước mới
    await page.goto("/runs/101/videos");
    await expect(popover(page)).toContainText("Bạn nghĩ sao về cảnh báo này?");
    await expect(popover(page)).toContainText("cho chúng tôi biết tại đây nha 😉");
    await expect(page.locator('[data-guide="video-feedback"]')).toHaveClass(/report-problem--over/);
    await popover(page).getByRole("button", { name: "Gửi phản hồi" }).click();

    const form = page.locator('form.feedback[data-trigger="overlap"]');
    await expect(form.getByRole("heading", { name: "Bạn nghĩ sao về cảnh báo trùng này?" })).toBeVisible();
    await expect(form.getByRole("checkbox", { name: "Mức trùng chưa hợp lý" })).toHaveAttribute("aria-checked", "true");
    await form.getByRole("button", { name: "Gửi phản hồi" }).click();
    await expect(page.getByRole("status")).toContainText("Video 1");
    expect(api.feedback[0]).toMatchObject({ runId: 101, videoIndex: 1, trigger: "overlap", issues: ["overlap_disagree"] });
    await expect.poll(() => api.pageGuides()).toContain("overlap-feedback");
  });
});

test.describe("Thiếu file final", () => {
  test("banner báo trước, tự chuyển tới video thiếu, hướng dẫn 2 bước tới form; sự cố tự ghi nhận", async ({ page, api }) => {
    await page.goto("/runs/107/videos");
    await expect(page.locator(".missing-banner")).toContainText("1/2 video chưa tạo được file");
    await expect(page.locator(".missing-banner")).toContainText("đã được ghi nhận tự động");
    await expect(page.locator(".vinfo__eyebrow")).toContainText("VIDEO 2");
    await expect.poll(() => api.incidents.map((i) => [i.runId, i.kind])).toEqual([[107, "missing_file"]]);

    await expect(popover(page)).toContainText("Video 2 chưa có file");
    await popover(page).getByRole("button", { name: "Tiếp" }).click();
    await expect(popover(page)).toContainText("Bạn có cần video này không?");
    await popover(page).getByRole("button", { name: "Gửi phản hồi" }).click();
    await expect(popover(page)).toHaveCount(0);
    await expect.poll(() => api.pageGuides()).toEqual(["missing-file", "missing-file-feedback"]);
    // focus vào sao đầu tiên của form
    await expect(page.locator('form.feedback[data-trigger="missing"] [role="radio"]').first()).toBeFocused();
  });

  test("nút Kể thêm cho chúng tôi ở banner chuyển tới video thiếu và form", async ({ page, api }) => {
    api.seen = ALL_SEEN;
    await page.goto("/runs/107/videos");
    await expect(page.locator(".vinfo__eyebrow")).toContainText("VIDEO 1");
    await page.locator(".missing-banner").getByRole("button", { name: "Kể thêm cho chúng tôi" }).click();
    await expect(page.locator(".vinfo__eyebrow")).toContainText("VIDEO 2");
    await expect(page.locator('form.feedback[data-trigger="missing"]')).toBeInViewport();
  });
});

test.describe("Acme trả lời", () => {
  test("phản hồi đã xử lý: người dùng thấy trạng thái và lời nhắn của Acme", async ({ page, api }) => {
    api.seen = ALL_SEEN;
    api.feedback.push({
      id: 1,
      runId: 107,
      userId: 1,
      videoIndex: 2,
      ratings: {},
      issues: ["missing_video"],
      message: "Thiếu video 2",
      contactOk: false,
      trigger: "missing",
      stepKey: null,
      status: "resolved",
      reply: "Đã hoàn tiền video 2 vào ví của bạn.",
      resolvedAt: "2026-12-14T05:00:00.000Z",
      context: {},
      createdAt: "2026-12-14T04:00:00.000Z",
    });
    await page.goto("/runs/107/videos");
    await page.locator(".vitem").nth(1).click();
    await expect(page.getByRole("status")).toContainText("Acme đã xử lý");
    await expect(page.getByRole("status")).toContainText("Đã hoàn tiền video 2 vào ví của bạn.");
  });
});

test.describe("Admin: trải nghiệm người dùng và hộp thư phản hồi", () => {
  test.use({ fake: { seedFeedback: true } });

  test("link Trải nghiệm người dùng ở đầu trang; playbook đủ 5 kịch bản; mở hộp thư lọc theo kịch bản", async ({ page }) => {
    await page.goto("/acmeemca/kratos");
    await expect(page.locator(".adm__card--accent")).toContainText("Chăm sóc khách hàng");
    await expect(page.getByRole("button", { name: /Phản hồi \(\d+ mới\)/ })).toBeVisible();
    await page.locator(".adm__ux-link").click();
    await expect(page).toHaveURL(/#ux$/);
    await expect(page.getByRole("heading", { name: /Trải nghiệm người dùng: app làm gì/ })).toBeVisible();
    for (const h of ["1. Run lỗi do hệ thống", "2. Run lỗi người dùng tự sửa được", "3. Run thành công, không cảnh báo", "4. Run thành công, có video vượt ngưỡng trùng", "5. Run xong nhưng thiếu file final"]) {
      await expect(page.getByRole("heading", { name: h })).toBeVisible();
    }
    // nội dung hướng dẫn lấy từ app thật
    await expect(page.locator("#pb-run-failed")).toContainText("Cho chúng tôi biết tại đây nha 😉");

    await page.locator("#pb-run-failed").getByRole("button", { name: /Xem phản hồi “Run lỗi”/ }).click();
    await expect(page).toHaveURL(/#feedback$/);
    await expect(page.getByLabel("Lọc kịch bản")).toHaveValue("run_failed");
    await expect(page.locator(".fbx__item")).toHaveCount(1);
    await expect(page.locator(".fbx__item")).toContainText("E_FFMPEG");
    await expect(page.locator(".fbx__item")).toContainText("lỗi hệ thống");
    await expect(page.locator(".fbx__item")).toContainText("Cho phép liên hệ");

    // mở thẳng bằng link #ux
    await page.goto("/acmeemca/kratos#ux");
    await expect(page.getByRole("heading", { name: /Trải nghiệm người dùng: app làm gì/ })).toBeVisible();
  });

  test("trả lời và đánh dấu đã xử lý; xử lý sự cố thiếu file", async ({ page, api }) => {
    await page.goto("/acmeemca/kratos#feedback");
    const item = page.locator('[data-feedback="2"]');
    await item.getByRole("combobox").selectOption("resolved");
    await item.getByLabel("Trả lời phản hồi 2").fill("Đã hoàn tiền video 2.");
    await item.getByRole("button", { name: "Lưu" }).click();
    await expect.poll(() => api.feedback.find((f) => f.id === 2)).toMatchObject({ status: "resolved", reply: "Đã hoàn tiền video 2." });

    const incidents = page.locator('[data-adm="incidents"]');
    await expect(incidents).toContainText("Video 2 / 3");
    await incidents.getByRole("button", { name: "Đã xử lý" }).click();
    await expect.poll(() => api.incidents[0]?.resolvedAt).not.toBeNull();
    await expect(incidents).toHaveCount(0);
  });
});
