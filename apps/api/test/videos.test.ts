import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, describe, it } from "node:test";
import { STEPS } from "@media/shared";
import { APP_CONFIG, type AppConfig } from "../src/config/config.js";
import { PipelineService } from "../src/pipeline/pipeline.service.js";
import { jobPaths } from "../src/pipeline/step-commands.js";
import { events, fakePostProcess, python } from "./fake-post-process.js";
import { boot, dropSchema, DOUYIN, seedAcmeKeys, until, type Api, type Client } from "./helpers.js";

/**
 * Kho video gốc theo awemeId: run đầu tải rồi lưu vào kho; run sau cùng video (link có awemeId) không gọi Apify, không
 * tải lại mà chép từ kho. Gợi ý cấu hình: bộ tham số được chấm sao cao nhất của cùng video.
 */
describe("kho video và gợi ý cấu hình", () => {
  const apis: Api[] = [];
  after(async () => {
    for (const a of apis) await a.close();
    for (const a of apis) await dropSchema(a.schema);
  });

  async function waitDone(api: Api, id: number) {
    const pipeline = api.app.get(PipelineService);
    await until(async () => {
      const [row] = await api.sql<{ status: string }[]>`select status from runs where id = ${id}`;
      return row!.status !== "queued" && row!.status !== "running" && !pipeline.isRunningHere(id);
    }, 60_000);
  }

  it("lần đầu tải và lưu vào kho; lần sau cùng video lấy từ kho, không gọi Apify", async () => {
    const fake = fakePostProcess();
    const media = mkdtempSync(path.join(tmpdir(), "acme-lib-"));
    const url = DOUYIN(501);
    const awemeId = url.split("/").pop()!;
    const params = { REORDER_TARGET_VIDEOS: 1, REORDER_MIN_VIDEOS: 1 };

    // run 1 tạo khi chưa có server chạy hàng đợi; giả như Apify đã trả thông tin (bỏ qua các bước trước bước tải)
    const setup = await boot({ PIPELINE_WORKER: "0", MEDIA_ROOT: media });
    apis.push(setup);
    await seedAcmeKeys(await setup.admin());
    const c0 = setup.client();
    await c0.login("library@example.com");
    const r1 = await c0.post("/api/runs", { sourceUrl: url, keyMode: "acme", params });
    assert.equal(r1.status, 201, JSON.stringify(r1.body));
    const id1: number = r1.body.id;
    await setup.sql`update runs set context = ${setup.sql.json({ awemeId, videoUrl: "https://e/v.mp4", musicUrl: "https://e/m.mp3", title: "Video kho", durationS: 31 })} where id = ${id1}`;
    const from = STEPS.findIndex((s) => s.key === "download_media");
    await setup.sql`update run_steps set status = 'success', finished_at = now() where run_id = ${id1} and step_order < ${from}`;
    await setup.close();

    const api = await boot(
      {
        PIPELINE_WORKER: "1",
        PIPELINE_CONCURRENCY: "2",
        MEDIA_ROOT: media,
        POST_PROCESS_ROOT: fake.root,
        PYTHON_BIN: python(),
        FAKE_LOG: fake.log,
        FAKE_PLAN: JSON.stringify({ download_media: { files: true }, compose_videos: { videos: 1 } }),
      },
      setup.schema,
    );
    apis.push(api);
    const c = api.client();
    await c.login("library@example.com");

    // Apify không được gọi ở cả hai run (run đầu bỏ qua bước Apify, run sau lấy từ kho)
    const realFetch = globalThis.fetch;
    let apifyCalls = 0;
    const shortHits: string[] = [];
    globalThis.fetch = (async (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
      if (String(input).includes("api.apify.com")) {
        apifyCalls += 1;
        return new Response("không được gọi", { status: 500 });
      }
      // link rút gọn: Douyin chuyển hướng sang trang chia sẻ có awemeId (một lần qua link rút gọn trung gian)
      if (String(input).startsWith("https://v.douyin.com/short1")) {
        shortHits.push(String(input));
        assert.equal(init?.redirect, "manual", "chỉ đọc chuyển hướng, không đi theo");
        return new Response(null, { status: 302, headers: { location: "https://v.douyin.com/short2/" } });
      }
      if (String(input).startsWith("https://v.douyin.com/short2")) {
        return new Response(null, { status: 301, headers: { location: `https://www.iesdouyin.com/share/video/${awemeId}/?region=VN` } });
      }
      if (String(input).startsWith("https://v.douyin.com/broken")) return new Response("ok", { status: 200 });
      return realFetch(input, init);
    }) as typeof fetch;
    try {
      await waitDone(api, id1);
      const d1 = (await c.get(`/api/runs/${id1}`)).body;
      assert.equal(d1.status, "success", JSON.stringify(d1.steps.filter((s: { status: string }) => s.status !== "success")));
      const lib = path.join(media, "library");
      assert.ok(existsSync(path.join(lib, `${awemeId}.mp4`)) && existsSync(path.join(lib, `${awemeId}.mp3`)), "đã lưu vào kho");
      const [video] = await api.sql<{ stored_at: Date | null; file_bytes: string }[]>`select * from videos where aweme_id = ${awemeId}`;
      assert.ok(video?.stored_at, "videos.stored_at đã đặt");
      assert.equal(Number(video!.file_bytes), 300);
      const [link1] = await api.sql<{ aweme_id: string }[]>`select aweme_id from runs where id = ${id1}`;
      assert.equal(link1!.aweme_id, awemeId);

      // run 2: cùng video, chạy từ đầu
      const r2 = await c.post("/api/runs", { sourceUrl: url, keyMode: "acme", params });
      assert.equal(r2.status, 201, JSON.stringify(r2.body));
      const id2: number = r2.body.id;
      await waitDone(api, id2);
      const d2 = (await c.get(`/api/runs/${id2}`)).body;
      assert.equal(d2.status, "success", JSON.stringify(d2.steps.filter((s: { status: string }) => s.status !== "success")));
      assert.equal(apifyCalls, 0, "không gọi Apify");
      assert.equal(d2.context.awemeId, awemeId);
      assert.equal(d2.context.fromLibrary, true);
      assert.equal(d2.title, "Video kho", "thông tin lấy từ bảng videos");
      const downloads = events(fake.log).filter((e) => e.step === "download_media" && e.kind === "start");
      assert.equal(downloads.length, 1, "chỉ run 1 chạy script tải");
      const input = path.join(media, "jobs", d2.jobId, "input");
      assert.equal(readFileSync(path.join(input, `${awemeId}.mp4`), "utf8"), "mp4".repeat(50), "chép từ kho vào input");
      assert.ok(existsSync(path.join(input, `${awemeId}.mp3`)));
      const fetchStep = d2.steps.find((s: { key: string }) => s.key === "fetch_info");
      assert.match(fetchStep.lastLog, /kho/);

      // run 3: link rút gọn của cùng video: đọc awemeId từ chuyển hướng, lấy từ kho, vẫn không gọi Apify
      const r3 = await c.post("/api/runs", { sourceUrl: "https://v.douyin.com/short1/", keyMode: "acme", params });
      assert.equal(r3.status, 201, JSON.stringify(r3.body));
      await waitDone(api, r3.body.id);
      const d3 = (await c.get(`/api/runs/${r3.body.id}`)).body;
      assert.equal(d3.status, "success", JSON.stringify(d3.steps.filter((s: { status: string }) => s.status !== "success")));
      assert.equal(apifyCalls, 0, "link rút gọn cũng không gọi Apify");
      assert.equal(d3.context.awemeId, awemeId);
      assert.equal(d3.context.fromLibrary, true);
      assert.equal(shortHits.length, 1);
      // hộp Cài đặt xử lý nhận ra video của link rút gọn (đã nhớ, không mở link lần nữa)
      const look = (await c.get(`/api/videos/lookup?url=${encodeURIComponent("https://v.douyin.com/short1/")}`)).body;
      assert.equal(look.awemeId, awemeId);
      assert.equal(look.stored, true);
      assert.equal(shortHits.length, 1);
      // link không chuyển hướng: không biết awemeId (sẽ gọi Apify như cũ)
      const unknown = (await c.get(`/api/videos/lookup?url=${encodeURIComponent("https://v.douyin.com/broken/")}`)).body;
      assert.equal(unknown.awemeId, null);
    } finally {
      globalThis.fetch = realFetch;
    }
  });

  it("gợi ý bộ tham số được chấm cao nhất của cùng video, không lộ người dùng", async () => {
    const api = await boot();
    apis.push(api);
    const url = DOUYIN(502);
    const awemeId = url.split("/").pop()!;
    const users: Client[] = [];
    const ids: number[] = [];
    for (const name of ["a", "b", "c"]) {
      const c = api.client();
      ids.push(await c.login(`suggest-${name}@example.com`));
      users.push(c);
    }
    const [a, , cUser] = users as [Client, Client, Client];
    await api.sql`insert into videos (aweme_id, source_url, title, duration_s) values (${awemeId}, ${url}, ${"Video gợi ý"}, ${42})`;
    const A1 = { REORDER_TARGET_VIDEOS: 2, REORDER_MIN_VIDEOS: 2, TARGET_VIDEO_S: 18, GEMINI_TTS_VOICES: "Puck" };
    const A2 = { REORDER_TARGET_VIDEOS: 5, REORDER_MIN_VIDEOS: 4, TARGET_VIDEO_S: 30, GEMINI_TTS_VOICES: "Fenrir" };
    const insertRun = async (userId: number, params: object, status: string, extra: { failed?: string; code?: string; videos?: number } = {}) => {
      const [row] = await api.sql<{ id: string }[]>`
        insert into runs (status, source_url, params, context, user_id, aweme_id, failed_step, error_code, result, finished_at)
        values (${status}, ${url}, ${api.sql.json(params)}, ${api.sql.json({ awemeId })}, ${userId}, ${awemeId},
          ${extra.failed ?? null}, ${extra.code ?? null},
          ${status === "success" ? api.sql.json({ videos: Array.from({ length: extra.videos ?? 2 }, (_, i) => `v${i}.mp4`), report: null }) : null}, now())
        returning id`;
      return Number(row!.id);
    };
    const rate = (runId: number, userId: number, stars: number) =>
      api.sql`insert into feedback (user_id, run_id, ratings, trigger) values (${userId}, ${runId}, ${api.sql.json({ result: stars })}, 'success_prompt')`;
    // người A: bộ A1 thành công, 5 sao; người B: bộ A2 thành công nhưng 2 sao
    const runA1 = await insertRun(ids[0]!, A1, "success", { videos: 2 });
    await rate(runA1, ids[0]!, 5);
    // run A1 có từ trước khi lưu thời lượng (result không có durationsS): đọc báo cáo còn trên đĩa khi tra cứu
    const [rowA1] = await api.sql<{ job_id: string }[]>`
      update runs set job_id = ${`run-${runA1}-test`}, result = result || ${api.sql.json({ report: "stats.txt" })}
      where id = ${runA1} returning job_id`;
    const jobA1 = rowA1!.job_id;
    const finalA1 = jobPaths(api.app.get<AppConfig>(APP_CONFIG).jobsRoot, jobA1).final;
    mkdirSync(finalA1, { recursive: true });
    const LINE = "=".repeat(60);
    writeFileSync(path.join(finalA1, "stats.txt"), [1, 2].flatMap((n) => [LINE, `VIDEO ${n}`, LINE, `Thời lượng: ${n === 1 ? "17,5" : "19"} giây`, ""]).join("\n"));
    await rate(await insertRun(ids[1]!, A2, "success", { videos: 5 }), ids[1]!, 2);

    // người C mở hộp thoại cài đặt với link này: biết video, thời lượng, gợi ý A1 (2 video)
    const look = await cUser.get(`/api/videos/lookup?url=${encodeURIComponent(url)}`);
    assert.equal(look.status, 200, JSON.stringify(look.body));
    assert.equal(look.body.awemeId, awemeId);
    assert.equal(look.body.known, true);
    assert.equal(look.body.durationS, 42);
    assert.equal(look.body.stored, false);
    assert.equal(look.body.suggestion.videos, 2);
    assert.equal(look.body.suggestion.outputS, 36.5, "17,5 + 19 giây, đọc từ báo cáo của run cũ");
    const [saved] = await api.sql<{ d: number[] }[]>`select result->'durationsS' as d from runs where id = ${runA1}`;
    assert.deepEqual(saved!.d, [17.5, 19], "ghi lại vào run, lần sau không đọc file nữa");
    assert.equal(look.body.suggestion.params.REORDER_TARGET_VIDEOS, 2);
    assert.equal(look.body.suggestion.avgRating, 5);
    assert.equal(look.body.suggestion.params.GEMINI_TTS_VOICES, undefined, "không gợi ý giọng đọc của người khác");
    assert.ok(!JSON.stringify(look.body).includes("suggest-a@"), "không lộ người dùng");

    // C chạy bộ A2 và lỗi ở bước AI (kế hoạch không đạt): gợi ý A1
    const failed = await insertRun(ids[2]!, A2, "failed", { failed: "gemini_reorder", code: "E_INVALID_ANSWER" });
    const s = await cUser.get(`/api/runs/${failed}/suggestion`);
    assert.equal(s.status, 200, JSON.stringify(s.body));
    assert.equal(s.body.suggestion.params.TARGET_VIDEO_S, 18);
    assert.equal(s.body.suggestion.users, 1);
    // run của người khác: không xem được
    assert.equal((await a.get(`/api/runs/${failed}/suggestion`)).status, 404);

    // C chạy đúng bộ A1 mà vẫn lỗi: không gợi ý lại chính bộ đó (A2 chỉ 2 sao, không đủ điểm)
    const failedA1 = await insertRun(ids[2]!, A1, "failed", { failed: "gemini_reorder", code: "E_INVALID_ANSWER" });
    assert.equal((await cUser.get(`/api/runs/${failedA1}/suggestion`)).body.suggestion, null);

    // link khác chưa từng chạy: không biết gì
    const unknown = await cUser.get(`/api/videos/lookup?url=${encodeURIComponent(DOUYIN(503))}`);
    assert.equal(unknown.body.known, false);
    assert.equal(unknown.body.suggestion, null);

    // admin: danh sách video và các bộ tham số
    const admin = await api.admin();
    const list = await admin.get("/api/acmeemca/kratos/videos");
    assert.equal(list.status, 200, JSON.stringify(list.body));
    const item = list.body.items.find((v: { awemeId: string }) => v.awemeId === awemeId);
    assert.equal(item.runs, 4);
    assert.equal(item.users, 3);
    const detail = await admin.get(`/api/acmeemca/kratos/videos/${awemeId}`);
    assert.equal(detail.body.items.length, 2);
    assert.equal(detail.body.items[0].params.TARGET_VIDEO_S, 18, "bộ tốt nhất trước");
    assert.equal(detail.body.items[0].fitFailures, 1);
  });
});
