import assert from "node:assert/strict";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import { STEPS } from "@media/shared";
import { boot, dropSchema, DOUYIN, seedAcmeKeys, type Api, type Client } from "./helpers.js";

const LINE = "=".repeat(60);

/**
 * Vòng đời của run qua API (PIPELINE_WORKER=0: run nằm trong hàng đợi, kết quả các bước đặt thẳng vào DB và thư mục job):
 * chạy tiếp, chạy lại, huỷ, xem log / video, dọn dữ liệu, xoá, phản hồi, sự cố thiếu file, dọn theo hạn lưu.
 */
describe("vòng đời run: chạy tiếp, chạy lại, dọn, xoá, video, phản hồi, hạn lưu", () => {
  let api: Api;
  let admin: Client;
  let user: Client;
  let other: Client;
  let jobsRoot = "";
  let n = 100;

  before(async () => {
    api = await boot({ MAX_ACTIVE_RUNS_PER_USER: "5" });
    jobsRoot = path.join(process.env.MEDIA_ROOT!, "jobs");
    admin = await api.admin();
    await seedAcmeKeys(admin);
    user = api.client();
    other = api.client();
    await user.login("life@example.com");
    await other.login("life-other@example.com");
  });
  after(async () => {
    await api.close();
    await dropSchema(api.schema);
  });

  /** Tạo run rồi coi như đã chạy tới bước `failAt` (lỗi ở đó; null = thành công hết), kèm thư mục job. */
  async function finished(failAt: string | null): Promise<{ id: number; jobId: string; dir: string }> {
    const r = await user.post("/api/runs", { sourceUrl: DOUYIN(++n), keyMode: "acme" });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    const id: number = r.body.id;
    const jobId: string = r.body.jobId;
    const stop = failAt ? STEPS.findIndex((s) => s.key === failAt) : STEPS.length;
    await api.sql`update run_steps set status = 'success', started_at = now(), finished_at = now() where run_id = ${id} and step_order < ${stop}`;
    if (failAt) {
      await api.sql`update run_steps set status = 'failed', error_code = 'E_FFMPEG', finished_at = now() where run_id = ${id} and step_key = ${failAt}`;
      await api.sql`update run_steps set status = 'skipped' where run_id = ${id} and step_order > ${stop}`;
    }
    await api.sql`update runs set status = ${failAt ? "failed" : "success"}, failed_step = ${failAt}, finished_at = now(),
      context = ${api.sql.json({ awemeId: "7400", videoUrl: "https://e/v.mp4", musicUrl: "https://e/m.mp3" })} where id = ${id}`;
    const dir = path.join(jobsRoot, jobId);
    for (const d of ["logs", "input", "temp/7400/sources", "output/final"]) mkdirSync(path.join(dir, d), { recursive: true });
    writeFileSync(path.join(dir, "input", "7400.mp4"), "x".repeat(1000));
    writeFileSync(path.join(dir, "temp", "7400", "sources", "1.mp4"), "x".repeat(500));
    writeFileSync(path.join(dir, "logs", `${id}-03-download_media.log`), "tải xong\n");
    return { id, jobId, dir };
  }

  it("danh sách, chi tiết, link sai, run của người khác", async () => {
    const run = await finished("compress_clips");
    const list = await user.get("/api/runs?limit=500&status=failed");
    assert.equal(list.status, 200);
    assert.ok(list.body.items.some((r: { id: number }) => r.id === run.id));
    assert.equal((await user.get(`/api/runs/${run.id}`)).body.status, "failed");
    assert.equal((await other.get(`/api/runs/${run.id}`)).status, 404, "không thấy run của người khác");
    assert.equal((await user.get("/api/runs/abc")).status >= 400, true);
    assert.equal((await user.post("/api/runs", { sourceUrl: "https://youtube.com/watch?v=1" })).status, 400);
    assert.equal((await user.post("/api/runs", { sourceUrl: "" })).status, 400);
    assert.equal((await user.post("/api/runs", { sourceUrl: DOUYIN(1), params: { REORDER_TARGET_VIDEOS: "nhiều" } })).status, 400);
    // dán nguyên đoạn chia sẻ của app Douyin: lấy link trong đó
    const shared = await user.post("/api/runs", { sourceUrl: `7.94 复制打开抖音 ${DOUYIN(++n)} Copy` });
    assert.equal(shared.status, 201, JSON.stringify(shared.body));
    assert.equal(shared.body.sourceUrl, DOUYIN(n));
    await user.post(`/api/runs/${shared.body.id}/cancel`);
  });

  it("log của bước: có thì đọc được, chưa có / bước sai thì 404", async () => {
    const run = await finished("compress_clips");
    const log = await user.get(`/api/runs/${run.id}/steps/download_media/log`);
    assert.equal(log.status, 200);
    assert.match(JSON.stringify(log.body), /tải xong/);
    assert.equal((await user.get(`/api/runs/${run.id}/steps/split_video/log`)).status, 404);
    assert.equal((await user.get(`/api/runs/${run.id}/steps/khong_co/log`)).status, 404);
  });

  it("chạy tiếp từ bước lỗi: kiểm tra bước bắt đầu, không chạy tiếp hai lần cùng lúc", async () => {
    const run = await finished("compress_clips");
    assert.equal((await user.post(`/api/runs/${run.id}/resume`, { fromStep: "xyz" })).status, 400);
    const gap = await user.post(`/api/runs/${run.id}/resume`, { fromStep: "gemini_reorder" });
    assert.equal(gap.status, 400, "bước trước chưa xong");
    assert.match(gap.body.message, /chưa chạy xong/);
    assert.equal((await user.post(`/api/runs/${run.id}/resume`, { fromStep: "make_dir" })).status, 400, "từ bước đầu thì dùng chạy lại");
    assert.equal((await user.post(`/api/runs/${run.id}/resume`, { salvage: true })).status, 409, "không có video đạt");

    const resumed = await user.post(`/api/runs/${run.id}/resume`, {});
    assert.equal(resumed.status, 201, JSON.stringify(resumed.body));
    assert.equal(resumed.body.resumedFrom, run.id);
    assert.equal(resumed.body.jobId, run.jobId, "dùng chung thư mục job");
    const steps = resumed.body.steps as { key: string; status: string }[];
    assert.equal(steps.find((s) => s.key === "split_video")!.status, "reused");
    assert.equal(steps.find((s) => s.key === "compress_clips")!.status, "pending");
    assert.equal((await user.post(`/api/runs/${run.id}/resume`, {})).status, 409, "đang có một lần chạy tiếp");
    assert.equal((await user.post(`/api/runs/${resumed.body.id}/resume`, {})).status, 409, "run chưa kết thúc");

    // huỷ lần chạy tiếp đang chờ; huỷ lần nữa thì 409
    assert.equal((await user.post(`/api/runs/${resumed.body.id}/cancel`)).status, 200);
    assert.equal((await user.post(`/api/runs/${resumed.body.id}/cancel`)).status, 409);
    assert.equal((await user.get(`/api/runs/${resumed.body.id}/queue`)).body.queue, null, "run đã huỷ không còn chờ");
  });

  it("chạy lại từ đầu: run mới, thư mục mới, tham số ghi đè", async () => {
    const run = await finished(null);
    const again = await user.post(`/api/runs/${run.id}/rerun`, { params: { REORDER_TARGET_VIDEOS: 2 } });
    assert.equal(again.status, 201, JSON.stringify(again.body));
    assert.notEqual(again.body.jobId, run.jobId);
    assert.equal(again.body.params.REORDER_TARGET_VIDEOS, 2);
    assert.equal(again.body.status, "queued");
    const queue = await user.get(`/api/runs/${again.body.id}/queue`);
    assert.equal(queue.body.queue.kind, "run");
    assert.ok(queue.body.queue.position >= 1);
    await user.post(`/api/runs/${again.body.id}/cancel`);
  });

  it("dung lượng, dọn dữ liệu (giữ final và log), sau khi dọn chỉ chạy lại từ đầu được", async () => {
    const run = await finished("compress_clips");
    writeFileSync(path.join(run.dir, "output", "final", "7400_video_1.mp4"), "x".repeat(200));
    const storage = await user.get(`/api/runs/${run.id}/storage`);
    assert.equal(storage.status, 200);
    assert.equal(storage.body.cleanableBytes, 1500);
    assert.equal(storage.body.finalBytes, 200);
    assert.equal(storage.body.busy, false);
    const clean = await user.post(`/api/runs/${run.id}/clean`);
    assert.ok(clean.status < 300, JSON.stringify(clean.body));
    assert.equal(clean.body.freedBytes, 1500);
    assert.ok(!existsSync(path.join(run.dir, "input")));
    assert.ok(existsSync(path.join(run.dir, "output", "final", "7400_video_1.mp4")));
    assert.ok((await user.get(`/api/runs/${run.id}`)).body.cleanedAt);
    const resume = await user.post(`/api/runs/${run.id}/resume`, {});
    assert.equal(resume.status, 400);
    assert.match(resume.body.message, /dọn dữ liệu/);
  });

  it("video thành phẩm: đọc báo cáo, video thiếu file thành sự cố cho admin; tải file", async () => {
    const run = await finished(null);
    const final = path.join(run.dir, "output", "final");
    writeFileSync(path.join(final, "7400_video_1.mp4"), "x".repeat(300));
    writeFileSync(
      path.join(final, "stats.txt"),
      [LINE, "VIDEO 1", LINE, "File: 7400_video_1.mp4", "Tiêu đề gợi ý (do AI viết): Một", "",
        LINE, "VIDEO 2", LINE, "File: (chưa có file)", "Tiêu đề gợi ý (do AI viết): Hai", ""].join("\n"),
    );
    const videos = await user.get(`/api/runs/${run.id}/videos`);
    assert.equal(videos.status, 200);
    assert.equal(videos.body.report, "stats.txt");
    assert.deepEqual(videos.body.videos.map((v: { index: number; missing: boolean; title: string }) => [v.index, v.missing, v.title]), [
      [1, false, "Một"],
      [2, true, "Hai"],
    ]);
    assert.equal(videos.body.videos[0].sizeBytes, 300);

    const incidents = await admin.get("/api/acmeemca/kratos/incidents?open=1");
    const incident = incidents.body.find((i: { runId: number }) => i.runId === run.id);
    assert.ok(incident, JSON.stringify(incidents.body));
    assert.equal(incident.kind, "missing_file");
    assert.equal((await admin.post(`/api/acmeemca/kratos/incidents/${incident.id}/resolve`, {})).status, 200);
    const open = await admin.get("/api/acmeemca/kratos/incidents?open=1");
    assert.ok(!open.body.some((i: { id: number }) => i.id === incident.id));

    const file = await user.get(`/api/runs/${run.id}/files/7400_video_1.mp4`);
    assert.equal(file.status, 200);
    assert.equal((await user.get(`/api/runs/${run.id}/files/..%2Fsecret.mp4`)).status, 400);
    assert.equal((await user.get(`/api/runs/${run.id}/files/khong_co.mp4`)).status, 404);
    assert.equal((await other.get(`/api/runs/${run.id}/videos`)).status, 404);
  });

  it("phản hồi: kiểm tra body, người dùng xem lại, admin lọc / thống kê / trả lời", async () => {
    const run = await finished("compress_clips");
    assert.equal((await user.post(`/api/runs/${run.id}/feedback`, {})).status, 400, "phải có ít nhất một nội dung");
    assert.equal((await user.post(`/api/runs/${run.id}/feedback`, { ratings: { result: 9 } })).status, 400);
    assert.equal((await user.post(`/api/runs/${run.id}/feedback`, { issues: ["không có"] })).status, 400);
    assert.equal((await user.post(`/api/runs/${run.id}/feedback`, { message: "x", videoIndex: 0 })).status, 400);
    assert.equal((await user.post(`/api/runs/${run.id}/feedback`, { message: "x", trigger: "lạ" })).status, 400);
    assert.equal((await user.post(`/api/runs/${run.id}/feedback`, { message: "x", stepKey: "lạ" })).status, 400);
    assert.equal((await user.post(`/api/runs/${run.id}/feedback`, { message: "x".repeat(2001) })).status, 400);
    assert.equal((await other.post(`/api/runs/${run.id}/feedback`, { message: "x" })).status, 404, "không gửi cho run của người khác");

    const sent = await user.post(`/api/runs/${run.id}/feedback`, {
      ratings: { experience: 2 }, issues: ["should_have_worked"], message: "  Lỗi ở bước nén  ", trigger: "run_failed", stepKey: "compress_clips", contactOk: true,
    });
    assert.equal(sent.status, 201, JSON.stringify(sent.body));
    assert.equal(sent.body.message, "Lỗi ở bước nén");
    const mine = await user.get(`/api/runs/${run.id}/feedback`);
    assert.equal(mine.body.length, 1);

    const list = await admin.get("/api/acmeemca/kratos/feedback?trigger=run_failed&status=new");
    const item = list.body.items.find((f: { id: number }) => f.id === sent.body.id);
    assert.ok(item);
    assert.equal(item.context.runStatus, "failed");
    assert.equal(item.context.failedStep, "compress_clips");
    const stats = await admin.get("/api/acmeemca/kratos/feedback/stats");
    assert.equal(stats.status, 200);

    assert.equal((await admin.patch(`/api/acmeemca/kratos/feedback/${sent.body.id}`, { status: "lạ" })).status, 400);
    assert.equal((await admin.patch(`/api/acmeemca/kratos/feedback/${sent.body.id}`, { reply: "x".repeat(1001) })).status, 400);
    assert.equal((await admin.patch("/api/acmeemca/kratos/feedback/999999", { status: "seen" })).status, 404);
    const done = await admin.patch(`/api/acmeemca/kratos/feedback/${sent.body.id}`, { status: "resolved", reply: "Đã sửa" });
    assert.equal(done.status, 200, JSON.stringify(done.body));
    assert.equal(done.body.status, "resolved");
    assert.ok(done.body.resolvedAt);
    const reopened = await admin.patch(`/api/acmeemca/kratos/feedback/${sent.body.id}`, { status: "seen", reply: "" });
    assert.equal(reopened.body.resolvedAt, null);
    assert.equal(reopened.body.reply, null);
    assert.equal((await user.get(`/api/runs/${run.id}/feedback`)).body[0].status, "seen");
  });

  it("xoá run: còn run khác dùng chung thư mục thì chỉ xoá log, run cuối thì xoá cả thư mục", async () => {
    const run = await finished("compress_clips");
    const resumed = await user.post(`/api/runs/${run.id}/resume`, {});
    assert.equal(resumed.status, 201, JSON.stringify(resumed.body));
    assert.equal((await user.del(`/api/runs/${resumed.body.id}`)).status, 409, "run chưa xong (đang chờ) thì phải huỷ trước");
    await user.post(`/api/runs/${resumed.body.id}/cancel`);
    const first = await user.del(`/api/runs/${run.id}`);
    assert.equal(first.status, 200, JSON.stringify(first.body));
    assert.equal(first.body.files, "logs");
    assert.ok(existsSync(run.dir));
    assert.ok(!existsSync(path.join(run.dir, "logs", `${run.id}-03-download_media.log`)));
    assert.equal((await user.get(`/api/runs/${run.id}`)).status, 404);
    const last = await user.del(`/api/runs/${resumed.body.id}`);
    assert.equal(last.body.files, "all");
    assert.ok(!existsSync(run.dir));
  });

  it("hạn lưu: chạy thử chỉ liệt kê; chạy thật dọn file thành phần và xoá thư mục quá hạn", async () => {
    const parts = await finished(null);
    const expired = await finished(null);
    // file thành phần quá KEEP_DAYS_PARTS ngày sau khi xong; thư mục kia quá hạn lưu video
    await api.sql`update runs set finished_at = now() - interval '400 days', keep_until = now() + interval '30 days' where id = ${parts.id}`;
    await api.sql`update runs set finished_at = now() - interval '400 days', keep_until = now() - interval '1 day' where id = ${expired.id}`;

    const dry = await admin.post("/api/acmeemca/kratos/retention/sweep", { dryRun: true });
    assert.equal(dry.status, 200, JSON.stringify(dry.body));
    assert.equal(dry.body.dryRun, true);
    assert.ok(dry.body.parts.some((j: { jobId: string }) => j.jobId === parts.jobId));
    assert.ok(dry.body.jobs.some((j: { jobId: string }) => j.jobId === expired.jobId));
    assert.ok(existsSync(expired.dir), "chạy thử không xoá gì");

    const real = await admin.post("/api/acmeemca/kratos/retention/sweep", { dryRun: false });
    assert.equal(real.status, 200, JSON.stringify(real.body));
    assert.ok(!existsSync(expired.dir), "thư mục quá hạn bị xoá");
    assert.ok(!existsSync(path.join(parts.dir, "input")), "file thành phần bị dọn");
    assert.ok(existsSync(path.join(parts.dir, "logs")), "log còn lại");
    const gone = await user.get(`/api/runs/${expired.id}`);
    assert.ok(gone.body.billing.filesDeletedAt, "run quá hạn: đã xoá file, bản ghi vẫn còn");
    assert.equal((await user.get(`/api/runs/${expired.id}/files/7400_video_1.mp4`)).status, 410);
    assert.equal((await user.post(`/api/runs/${expired.id}/resume`, {})).status, 400, "file đã xoá: chỉ chạy lại từ đầu");
  });
});
