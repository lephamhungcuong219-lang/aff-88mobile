import { test as base, type Page } from "@playwright/test";
import { FakeApi } from "./fake-api.ts";
import { expect, openBrowser } from "./support.ts";

const test = base;

/**
 * Hướng dẫn bắt buộc (guided popover) ở trang Video của một lần chạy.
 *
 * Yêu cầu: lần đầu tài khoản gặp một loại cảnh báo đoạn trùng, hướng dẫn phải hiện và bắt bấm xác nhận. Nếu người
 * dùng đóng trình duyệt / tab khi hướng dẫn đang hiện (chưa bấm), mở lại cùng run hay bất kỳ run nào có cảnh báo đó
 * thì hướng dẫn phải hiện lại, tới khi bấm xác nhận. Đã xác nhận rồi thì không hiện lại (chỉ còn màu đỏ).
 *
 * API được giả lập bằng một "server" có trạng thái (FakeApi trong fake-api.ts): lưu các hướng dẫn đã xác nhận
 * giống cột users.guides_seen, và còn nguyên khi đóng trình duyệt rồi mở context mới.
 */

const popover = (page: Page) => page.locator(".guide__pop");
const SOURCE_TITLE = "Đoạn giống video gốc quá dài";
const VIDEOS_TITLE = "Trùng quá nhiều với video khác";
const FEEDBACK_TITLE = "Bạn nghĩ sao về cảnh báo này?";

test.describe("Hướng dẫn bắt buộc khi có cảnh báo đoạn trùng", () => {
  let api: FakeApi;

  test.beforeEach(() => {
    api = new FakeApi();
  });

  test("hướng dẫn chặn trang: Esc và bấm ra ngoài không đóng được", async ({ browser }) => {
    const { context, page } = await openBrowser(browser, api);
    await page.goto("/runs/101/videos");
    await expect(popover(page)).toContainText(SOURCE_TITLE);
    await expect(popover(page)).toContainText("1/3");

    await page.keyboard.press("Escape");
    await page.mouse.click(30, 30);
    await page.mouse.click(640, 850);
    await expect(popover(page)).toContainText(SOURCE_TITLE);
    // nút Video 2 ở danh sách bên trái vẫn chưa được chọn: lớp chặn nuốt cú bấm
    await page.locator(".vitem").nth(1).click({ force: true });
    await expect(page.locator(".vinfo__eyebrow")).toContainText("VIDEO 1");
    expect(api.posts).toEqual([]);
    await context.close();
  });

  test("đóng trình duyệt khi hướng dẫn đang hiện: mở lại cùng run thì hiện lại", async ({ browser }) => {
    let { context, page } = await openBrowser(browser, api);
    await page.goto("/runs/101/videos");
    await expect(popover(page)).toContainText(SOURCE_TITLE);
    await context.close(); // tắt trình duyệt, chưa bấm gì
    expect(api.pageGuides()).toEqual([]);

    ({ context, page } = await openBrowser(browser, api));
    await page.goto("/runs/101/videos");
    await expect(popover(page)).toContainText(SOURCE_TITLE);
    await expect(popover(page)).toContainText("1/3");

    // mở lại lần nữa bằng cách tải lại trang: vẫn hiện
    await page.reload();
    await expect(popover(page)).toContainText(SOURCE_TITLE);
    await context.close();
  });

  test("đóng tab giữa chừng (đã bấm Tiếp ở bước 1): mở lại chỉ còn bước chưa xác nhận", async ({ browser }) => {
    let { context, page } = await openBrowser(browser, api);
    await page.goto("/runs/101/videos");
    await popover(page).getByRole("button", { name: "Tiếp" }).click();
    await expect(popover(page)).toContainText(VIDEOS_TITLE);
    await expect.poll(() => api.pageGuides()).toEqual(["overlap-source"]);
    await page.close(); // đóng tab khi bước 2 đang hiện
    await context.close();

    ({ context, page } = await openBrowser(browser, api));
    await page.goto("/runs/101/videos");
    await expect(popover(page)).toContainText(VIDEOS_TITLE);
    // còn hai bước chưa xác nhận: bước trùng video khác, rồi bước chỉ tới chỗ gửi phản hồi
    await expect(popover(page)).toContainText("1/2");
    await popover(page).getByRole("button", { name: "Tiếp" }).click();
    await expect(popover(page)).toContainText(FEEDBACK_TITLE);
    await popover(page).getByRole("button", { name: "Để sau" }).click();
    await expect(popover(page)).toHaveCount(0);
    await expect.poll(() => api.pageGuides()).toEqual(["overlap-source", "overlap-videos", "overlap-feedback"]);
    // "Để sau": form không mở, chỉ còn dòng báo lỗi
    await expect(page.locator("form.feedback")).toHaveCount(0);
    await context.close();
  });

  test("vi phạm ở video khác Video 1: mở run là tự chuyển sang video đó và hiện hướng dẫn", async ({ browser }) => {
    const { context, page } = await openBrowser(browser, api);
    await page.goto("/runs/102/videos");
    await expect(popover(page)).toContainText(SOURCE_TITLE);
    await expect(page.locator(".vinfo__eyebrow")).toContainText("VIDEO 3");
    await expect(page.locator('[data-guide="overlap-source"]')).toHaveText("5,50 giây");
    await context.close();
  });

  test("chưa xác nhận ở run này thì run khác có cùng cảnh báo cũng hiện; đã xác nhận thì chỉ còn màu đỏ", async ({ browser }) => {
    let { context, page } = await openBrowser(browser, api);
    await page.goto("/runs/101/videos");
    await expect(popover(page)).toContainText(SOURCE_TITLE);
    await context.close(); // bỏ đi, chưa xác nhận

    ({ context, page } = await openBrowser(browser, api));
    await page.goto("/runs/103/videos");
    await expect(popover(page)).toContainText(SOURCE_TITLE);
    await popover(page).getByRole("button", { name: "Tiếp" }).click();
    await popover(page).getByRole("button", { name: "Để sau" }).click();
    await expect(popover(page)).toHaveCount(0);
    await expect.poll(() => api.pageGuides()).toEqual(["overlap-source", "overlap-feedback"]);
    await context.close();

    // lần sau, ở run khác có cùng loại cảnh báo: không còn hướng dẫn, chỉ còn số giây màu đỏ
    ({ context, page } = await openBrowser(browser, api));
    await page.goto("/runs/102/videos");
    // không còn hướng dẫn chờ xác nhận: trang không tự chuyển video, người dùng tự mở Video 3
    await expect(page.locator(".vinfo__eyebrow")).toContainText("VIDEO 1");
    await page.locator(".vitem").nth(2).click();
    await expect(page.locator(".overlap__value.is-over")).toBeVisible();
    await expect(popover(page)).toHaveCount(0);
    await context.close();
  });

  test("server lỗi khi lưu xác nhận: lần mở sau hướng dẫn vẫn hiện lại", async ({ browser }) => {
    api.failGuides = true;
    let { context, page } = await openBrowser(browser, api);
    await page.goto("/runs/103/videos");
    await popover(page).getByRole("button", { name: "Tiếp" }).click();
    await popover(page).getByRole("button", { name: "Để sau" }).click();
    await expect(popover(page)).toHaveCount(0);
    await expect.poll(() => api.posts).toEqual(["overlap-source", "overlap-feedback"]);
    await context.close();

    ({ context, page } = await openBrowser(browser, api));
    await page.goto("/runs/103/videos");
    await expect(popover(page)).toContainText(SOURCE_TITLE);
    await context.close();
  });
});
