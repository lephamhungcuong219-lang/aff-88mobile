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
  async function runWith(plan: Record<string, StepPlan>, n: number, watch?: (worker: Api, id: number) => Promise<void>, opts: { probe?: boolean } = {}) {
    const fake = fakePostProcess();
    const setup = await boot({ PIPELINE_WORKER: "0" });
    apis.push(setup);
    schemas.push(setup.schema);
    await seedAcmeKeys(await setup.admin());
    const c = setup.client();
    const userId = await c.login(`full-${n}@example.com`);
    if (opts.probe) {
      // run đo chi phí: chỉ tài khoản Dev
      const refused = await c.post("/api/runs", { sourceUrl: DOUYIN(n), probe: true, params: { REORDER_TARGET_VIDEOS: 3 } });
      assert.equal(refused.status, 403);
      await setup.sql`update users set role = 'dev' where id = ${userId}`;
    }
    const r = await c.post("/api/runs", {
      sourceUrl: DOUYIN(n),
      keyMode: "acme",
      probe: opts.probe,
      params: { REORDER_TARGET_VIDEOS: 3, REORDER_THINKING_LEVEL: "high" },
    });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    // mức suy nghĩ chỉ tài khoản Dev chỉnh được; tài khoản thường gửi lên vẫn về mặc định
    assert.equal(r.body.params.REORDER_THINKING_LEVEL, opts.probe ? "high" : "medium");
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

  it("đo lượt dùng Gemini thật: ghi từng lần gọi, tính tiền theo bảng giá, cộng vào trần key Acme", async () => {
    const usage = (o: object) => `gemini_usage:${JSON.stringify(o)}`;
    const { id, detail, admin, worker } = await runWith(
      {
        gemini_reorder: {
          stderr: [
            usage({ model: "gemini-3.8-flash", input: 1_000_000, cached: 0, output: 100_000, thoughts: 100_000 }),
            usage({ model: "gemini-3.8-flash", input: 200_000, cached: 100_000, output: 0, thoughts: 0 }),
            "gemini_usage:{không phải json",
          ],
        },
        gemini_tts: { stderr: [usage({ model: "gemini-test-tts", input: 1_000, output: 2_000 })] },
        compose_videos: { videos: 2 },
      },
      203,
    );
    try {
      assert.equal(detail.status, "success");
      const rows = await worker.sql<{ step: string; key_mode: string; acme_key_id: string | null }[]>`
        select step, key_mode, acme_key_id from gemini_usage where run_id = ${id} order by id`;
      assert.deepEqual(rows.map((r) => [r.step, r.key_mode]), [["gemini_reorder", "acme"], ["gemini_reorder", "acme"], ["gemini_tts", "acme"]]);
      assert.equal(detail.aiCost, undefined, "người dùng thường không thấy chi phí AI của run");
      const asAdmin = (await admin.get(`/api/acmeemca/kratos/runs/${id}`)).body;
      assert.equal(asAdmin.aiCost.calls, 3);
      assert.ok(rows.every((r) => r.acme_key_id !== null), "ghi key Gemini của Acme đã dùng");

      // (1.000.000 × 0,75 + 200.000 × 3,75) + (100.000 × 0,75 + 100.000 × 0,075) = 1,5825 USD / 1 triệu
      const report = (await admin.get("/api/acmeemca/kratos/gemini-usage?days=1")).body;
      assert.equal(report.total.acme.calls, 3);
      assert.equal(report.total.acme.costUsd, null, "có model chưa có giá");
      assert.deepEqual(report.unpriced, ["gemini-test-tts"]);
      const reorder = report.byStep.find((s: { step: string }) => s.step === "gemini_reorder");
      assert.equal(reorder.calls, 2);
      assert.ok(Math.abs(reorder.costUsd - 1.5825) < 1e-9, String(reorder.costUsd));
      assert.equal(report.topRuns[0].runId, id);

      let cost = (await admin.get("/api/acmeemca/kratos/overview")).body.acme.costThisMonth;
      assert.equal(cost.gemini, Math.round(1.5825 * 26_000));
      assert.equal(cost.apify, 100, "Apify ước tính cho run đã đo");
      assert.equal(cost.legacy, 0, "run đã đo không dùng số ước tính cũ");
      assert.deepEqual(cost.unpriced, ["gemini-test-tts"]);

      // nhập giá cho model TTS và đổi tỉ giá: chi phí tính lại theo giá mới
      const put = await admin.put("/api/acmeemca/kratos/settings", {
        geminiPrices: { "gemini-test-tts": [{ from: null, input: 1, output: 10 }] },
        usdVnd: 25_000,
      });
      assert.equal(put.status, 200, JSON.stringify(put.body));
      cost = (await admin.get("/api/acmeemca/kratos/overview")).body.acme.costThisMonth;
      assert.equal(cost.gemini, Math.round((1.5825 + 0.021) * 25_000));
      assert.deepEqual(cost.unpriced, []);
      assert.equal(cost.total, cost.gemini + cost.apify + cost.legacy);
      const bad = await admin.put("/api/acmeemca/kratos/settings", { geminiPrices: { "x y": [{ from: null, input: -1, output: 1 }] } });
      assert.equal(bad.status, 400);

      // giá có ngày hiệu lực: mốc giá từ ngày mai không đổi chi phí hôm nay, nhưng hiện ở ước tính "sau ngày đổi giá"
      const tomorrow = new Date(Date.now() + 36 * 3600_000).toLocaleString("sv-SE", { timeZone: "Asia/Ho_Chi_Minh" }).slice(0, 10);
      const later = await admin.put("/api/acmeemca/kratos/settings", {
        geminiPrices: { "gemini-test-tts": [{ from: null, input: 1, output: 10 }, { from: tomorrow, input: 2, output: 20 }] },
      });
      assert.equal(later.status, 200, JSON.stringify(later.body));
      assert.equal((await admin.get("/api/acmeemca/kratos/overview")).body.acme.costThisMonth.gemini, cost.gemini, "giá ngày mai chưa áp dụng");
      const eco = (await admin.get("/api/acmeemca/kratos/economics?days=1")).body;
      assert.ok(eco.groups, JSON.stringify(eco));
      assert.equal(eco.groups.acme.chains, 1);
      assert.equal(eco.groups.acme.videos, 2);
      assert.equal(eco.groups.acme.revenueVnd, detail.billing.charged);
      assert.equal(eco.groups.acme.costVnd, Math.round((1.5825 + 0.021) * 25_000));
      assert.ok(eco.upcoming && eco.upcoming.from <= tomorrow, JSON.stringify(eco.upcoming));
      const firstTry = eco.attempts.find((a: { step: string; attempt: number }) => a.step === "gemini_reorder" && a.attempt === 1);
      assert.equal(firstTry.calls, 2);
      assert.equal(firstTry.ok, 1);
    } finally {
      await worker.close();
    }
  });

  it("run đo chi phí của tài khoản Dev: dùng key Acme, không thu tiền, số liệu tách riêng", async () => {
    const usage = (o: object) => `gemini_usage:${JSON.stringify(o)}`;
    const { id, detail, admin, worker } = await runWith(
      {
        gemini_reorder: { stderr: [usage({ model: "gemini-3.8-flash", input: 100_000, output: 10_000, thoughts: 0 })] },
        compose_videos: { videos: 2 },
      },
      204,
      undefined,
      { probe: true },
    );
    try {
      assert.equal(detail.status, "success");
      assert.equal(detail.probe, true);
      assert.equal(detail.billing.charged, 0, "không thu tiền");
      assert.equal(detail.aiCost.calls, 1, "tài khoản Dev thấy chi phí AI của run");
      assert.ok(detail.aiCost.vnd > 0);
      assert.deepEqual(detail.aiCost.steps.map((x: { step: string; attempt: number }) => [x.step, x.attempt]), [["gemini_reorder", 1]]);
      const [row] = await worker.sql<{ probe: boolean; key_mode: string }[]>`select probe, key_mode from gemini_usage where run_id = ${id}`;
      assert.deepEqual({ ...row }, { probe: true, key_mode: "acme" });
      const eco = (await admin.get("/api/acmeemca/kratos/economics?days=1")).body;
      assert.ok(eco.groups, JSON.stringify(eco));
      assert.equal(eco.groups.probe.chains, 1);
      assert.equal(eco.groups.acme.chains, 0);
      assert.ok(eco.groups.probe.costVnd > 0);
      const report = (await admin.get("/api/acmeemca/kratos/gemini-usage?days=1")).body;
      assert.equal(report.total.probe.calls, 1);
    } finally {
      await worker.close();
    }
  });
});
