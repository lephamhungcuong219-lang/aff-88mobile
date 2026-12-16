import assert from "node:assert/strict";
import { after, afterEach, describe, it } from "node:test";
import { PRICE_ACME_KEYS, STEPS } from "@media/shared";
import { PipelineService } from "../src/pipeline/pipeline.service.js";
import { events, fakePostProcess, python, type StepPlan } from "./fake-post-process.js";
import { boot, dropSchema, DOUYIN, seedAcmeKeys, until, type Api } from "./helpers.js";

/**
 * Chạy trọn một run qua pipeline thật với post_process giả: tiến độ, kết quả, tính phí; AI trả lời sai thì app tự chạy
 * lại bước (--continue); lỗi hệ thống thì run lỗi, không trừ tiền, admin có sự cố.
 */
describe("chạy trọn run với post_process giả", () => {
  const apis: Api[] = [];
  const schemas: string[] = [];
  after(async () => {
    for (const a of apis) await a.close();
    for (const s of schemas) await dropSchema(s);
  });
  // mỗi test nhả khoá hàng đợi (dùng chung cả database), kể cả khi lỗi giữa chừng
  afterEach(async () => {
    for (const a of apis) await a.close();
  });

  /** Tạo run (bỏ qua bước Apify), rồi bật server chạy hàng đợi với kế hoạch `plan`; chờ run kết thúc. */
  async function runWith(plan: Record<string, StepPlan>, n: number, watch?: (worker: Api, id: number) => Promise<void>) {
    const fake = fakePostProcess();
    const setup = await boot({ PIPELINE_WORKER: "0" });
    apis.push(setup);
    schemas.push(setup.schema);
    await seedAcmeKeys(await setup.admin());
    const c = setup.client();
    await c.login(`full-${n}@example.com`);
    const r = await c.post("/api/runs", { sourceUrl: DOUYIN(n), keyMode: "acme", params: { REORDER_TARGET_VIDEOS: 3 } });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    const id: number = r.body.id;
    await setup.sql`update runs set context = ${setup.sql.json({ awemeId: "7400", videoUrl: "https://e/v.mp4", musicUrl: "https://e/m.mp3", title: "Video thử" })} where id = ${id}`;
    const from = STEPS.findIndex((s) => s.key === "download_media");
    await setup.sql`update run_steps set status = 'success', finished_at = now() where run_id = ${id} and step_order < ${from}`;
    await setup.close();

    const worker = await boot(
      { PIPELINE_WORKER: "1", PIPELINE_CONCURRENCY: "2", POST_PROCESS_ROOT: fake.root, PYTHON_BIN: python(), FAKE_LOG: fake.log, FAKE_PLAN: JSON.stringify(plan) },
      setup.schema,
    );
    apis.push(worker);
    const user = worker.client();
    await user.login(`full-${n}@example.com`);
    // xong hẳn: đã đổi trạng thái VÀ đã tính phí (finalize chạy sau khi ghi trạng thái, trước khi rời server)
    const pipeline = worker.app.get(PipelineService);
    try {
      if (watch) await watch(worker, id);
      await until(async () => {
        const [row] = await worker.sql<{ status: string }[]>`select status from runs where id = ${id}`;
        return row!.status !== "queued" && row!.status !== "running" && !pipeline.isRunningHere(id);
      }, 60_000);
    } catch (err) {
      await worker.close();
      throw err;
    }
    const detail = (await user.get(`/api/runs/${id}`)).body;
    const ev = events(fake.log);
    const admin = await worker.admin();
    return { id, detail, ev, admin, worker, schema: setup.schema };
  }

  it("thành công: mọi bước chạy, có kết quả và báo cáo, trừ đúng số video thật", async () => {
    const { id, detail, ev, worker } = await runWith(
      {
        split_video: { stderr: ["progress:1/2 cắt cảnh", "progress:2/2"] },
        compose_videos: { videos: 2 },
      },
      201,
    );
    assert.equal(detail.status, "success", JSON.stringify(detail.steps.filter((s: { status: string }) => s.status !== "success")));
    assert.deepEqual(detail.result.videos, ["7400_video_1.mp4", "7400_video_2.mp4"]);
    assert.equal(detail.result.report, "stats.txt");
    assert.deepEqual(detail.result.durationsS, [15.5, 16.5], "thời lượng thật từng video, đọc từ báo cáo");
    assert.equal(detail.videoCount, 2);
    assert.equal(detail.billing.chargedVideos, 2, "chỉ trừ 2 video thật, không phải 3 video giữ chỗ");
    assert.equal(detail.billing.held, 0, "nhả phần giữ chỗ còn lại");
    for (const s of detail.steps as { key: string; status: string; durationMs: number | null; waitingFor: string | null; startedAt: string | null }[]) {
      assert.equal(s.status, "success", s.key);
      assert.equal(s.waitingFor, null);
    }
    const ran = ev.filter((e) => e.kind === "start").map((e) => e.step);
    assert.deepEqual(ran, STEPS.slice(STEPS.findIndex((s) => s.key === "download_media")).map((s) => s.key));
    const split = detail.steps.find((s: { key: string }) => s.key === "split_video");
    assert.ok(split.startedAt && split.durationMs !== null);
    assert.ok(id > 0);
    await worker.close();
  });

  it("AI trả lời sai: tự chạy lại bước với --continue; lỗi hệ thống sau đó: run lỗi, không trừ tiền, có sự cố", async () => {
    const { detail, ev, admin, id, worker } = await runWith(
      {
        gemini_reorder: { failTimes: 1, stderr: ['error:E_INVALID_ANSWER {"videos": 1}', "[gemini_reorder] E_INVALID_ANSWER: kế hoạch sai quy tắc"] },
        gemini_voiceover: { exit: 1, stderr: ["[gemini_voiceover] E_FAILED: hỏng giữa chừng"] },
      },
      202,
    );
    const reorder = ev.filter((e) => e.step === "gemini_reorder" && e.kind === "start");
    assert.equal(reorder.length, 2, "chạy lại đúng một lần");
    assert.deepEqual(reorder[0]!.flags, []);
    assert.ok(reorder[1]!.flags.includes("--continue"), "lần sau mang theo kết quả lần trước");
    const step = detail.steps.find((s: { key: string }) => s.key === "gemini_reorder");
    assert.equal(step.status, "success");
    assert.equal(step.attempts, 2);

    assert.equal(detail.status, "failed");
    assert.equal(detail.failedStep, "gemini_voiceover");
    assert.equal(detail.errorCode, "E_FAILED");
    assert.match(detail.errorMessage, /hỏng giữa chừng/);
    assert.ok(detail.steps.filter((s: { key: string }) => ["gemini_tts", "compose_videos"].includes(s.key)).every((s: { status: string }) => s.status === "skipped"));
    assert.equal(detail.billing.held, 0);
    assert.ok(!detail.billing.charged, "lỗi thì không trừ tiền");
    await until(async () => {
      const events = await admin.get("/api/acmeemca/kratos/system/events?open=1");
      return events.body.items?.some((e: { kind: string; detail: { runId?: number } }) => e.kind === "run.failed" && e.detail.runId === id);
    }, 5_000);
    // nhả khoá hàng đợi (dùng chung cả database)
    await worker.close();
  });

  it("Gemini chốt số video: hạ khoản giữ chỗ ngay sau bước lên kế hoạch, và hạ tiếp khi bước sau bỏ bớt video", async () => {
    type Hold = { status: string; planned_videos: number | null; hold_amount: string; free_videos_hold: number; price: number };
    const seen: Record<string, Hold> = {};
    const read = async (worker: Api, id: number) => {
      const [row] = await worker.sql<Hold[]>`
        select status, planned_videos, hold_amount, free_videos_hold, ${PRICE_ACME_KEYS}::int as price from runs where id = ${id}`;
      return row!;
    };
    // khoản giữ chỗ quy ra video (lượt miễn phí tuần đầu tính là 1 video mỗi lượt)
    const videos = (h: Hold) => Number(h.hold_amount) / h.price + h.free_videos_hold;
    const { detail, worker } = await runWith(
      {
        gemini_reorder: { planned: 2 },
        remove_captions: { sleep: 1.5 },
        gemini_voiceover: { planned: 2 },
        gemini_tts: { planned: 1 },
        compose_videos: { sleep: 1.5, videos: 1 },
      },
      203,
      async (worker, id) => {
        seen.start = await read(worker, id);
        await until(async () => (await worker.sql`select 1 from run_steps where run_id = ${id} and step_key = 'remove_captions' and status = 'running'`).length > 0, 30_000);
        seen.plan = await read(worker, id);
        await until(async () => (await worker.sql`select 1 from run_steps where run_id = ${id} and step_key = 'compose_videos' and status = 'running'`).length > 0, 30_000);
        seen.tts = await read(worker, id);
      },
    );
    assert.equal(seen.start!.planned_videos, null);
    assert.equal(videos(seen.start!), 3, "lúc tạo run: giữ chỗ đủ 3 video tối đa");
    assert.equal(seen.plan!.planned_videos, 2);
    assert.equal(videos(seen.plan!), 2, "Gemini chốt 2 video: nhả phần giữ chỗ của video thứ 3");
    assert.equal(seen.tts!.planned_videos, 1);
    assert.equal(videos(seen.tts!), 1, "bước đọc thoại chỉ còn 1 video: giữ chỗ còn 1");
    assert.equal(detail.status, "success");
    assert.equal(detail.billing.plannedVideos, 1);
    assert.equal(detail.billing.chargedVideos, 1);
    assert.equal(detail.billing.held, 0);
    await worker.close();
  });
});
