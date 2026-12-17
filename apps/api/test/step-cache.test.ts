import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { after, describe, it } from "node:test";
import { CACHEABLE_STEPS, STEPS } from "@media/shared";
import { PipelineService } from "../src/pipeline/pipeline.service.js";
import { events, fakePostProcess, python } from "./fake-post-process.js";
import { boot, dropSchema, DOUYIN, seedAcmeKeys, until, type Api } from "./helpers.js";

/**
 * Kho kết quả bước cố định (videos/step-cache.service.ts): lần chạy sau cùng video, cùng tham số cắt cảnh lấy kết quả
 * cắt cảnh / nén cảnh / dò caption từ kho, không chạy lại (kể cả với người dùng khác); các bước AI vẫn chạy mới.
 * Đổi tham số cắt cảnh: chạy lại cả ba bước.
 */
describe("kho kết quả bước cố định", () => {
  const apis: Api[] = [];
  let schema = "";
  after(async () => {
    for (const a of apis) await a.close();
    if (schema) await dropSchema(schema);
  });

  it("cùng video + cùng tham số: dùng lại; đổi tham số cắt cảnh: chạy lại", async () => {
    const fake = fakePostProcess();
    const setup = await boot({ PIPELINE_WORKER: "0", MAX_ACTIVE_RUNS_PER_USER: "5" });
    apis.push(setup);
    schema = setup.schema;
    const mediaRoot = process.env.MEDIA_ROOT!;
    await seedAcmeKeys(await setup.admin());
    const a = setup.client();
    const b = setup.client();
    await a.login("cache-a@example.com");
    await b.login("cache-b@example.com");
    const ids: number[] = [];
    for (const [c, params] of [[a, {}], [b, {}], [b, { SCENE_MAX_S: 5 }]] as const) {
      const r = await c.post("/api/runs", { sourceUrl: DOUYIN(700 + ids.length), keyMode: "acme", params: { REORDER_TARGET_VIDEOS: 1, ...params } });
      assert.equal(r.status, 201, JSON.stringify(r.body));
      ids.push(r.body.id);
    }
    await setup.sql`insert into videos (aweme_id) values ('7400') on conflict do nothing`;
    await setup.sql`update runs set context = ${setup.sql.json({ awemeId: "7400", videoUrl: "https://e/v.mp4", musicUrl: "https://e/m.mp3" })},
      aweme_id = '7400' where id = any(${ids}::bigint[])`;
    const from = STEPS.findIndex((s) => s.key === "download_media");
    await setup.sql`update run_steps set status = 'success', finished_at = now() where run_id = any(${ids}::bigint[]) and step_order < ${from}`;
    await setup.close();

    const outputs = { outputs: true };
    const worker = await boot(
      {
        PIPELINE_WORKER: "1", PIPELINE_CONCURRENCY: "2", PIPELINE_MAX_RUNS: "1", MEDIA_ROOT: mediaRoot,
        POST_PROCESS_ROOT: fake.root, PYTHON_BIN: python(), FAKE_LOG: fake.log,
        FAKE_PLAN: JSON.stringify({ split_video: outputs, compress_clips: outputs, remove_captions: outputs, compose_videos: { videos: 1 } }),
      },
      schema,
    );
    apis.push(worker);
    const pipeline = worker.app.get(PipelineService);
    await until(async () => {
      const rows = await worker.sql<{ status: string }[]>`select status from runs where id = any(${ids}::bigint[])`;
      return rows.every((r) => r.status === "success") && ids.every((id) => !pipeline.isRunningHere(id));
    }, 60_000);

    const rows = await worker.sql<{ id: string; job_id: string }[]>`select id, job_id from runs where id = any(${ids}::bigint[]) order by id`;
    const jobs = rows.map((r) => r.job_id);
    const ran = (job: string) => events(fake.log).filter((e) => e.kind === "start" && e.job === job).map((e) => e.step);
    const steps = async (id: number) =>
      worker.sql<{ step_key: string; from_cache: boolean; stdout: string | null }[]>`select step_key, from_cache, stdout from run_steps where run_id = ${id}`;

    // lần đầu: chạy đủ, lưu vào kho
    for (const s of CACHEABLE_STEPS) assert.ok(ran(jobs[0]!).includes(s), `run đầu chạy ${s}`);
    const [cached] = await worker.sql<{ n: number }[]>`select count(*)::int as n from step_cache where aweme_id = '7400' and source_run = ${ids[0]!}`;
    assert.equal(cached!.n, 3);

    // người khác, cùng video, cùng tham số: ba bước lấy từ kho, các bước AI vẫn chạy
    const second = ran(jobs[1]!);
    for (const s of CACHEABLE_STEPS) assert.ok(!second.includes(s), `run 2 không chạy lại ${s}`);
    for (const s of ["gemini_reorder", "render_videos", "gemini_voiceover", "gemini_tts", "compose_videos"]) assert.ok(second.includes(s), `run 2 vẫn chạy ${s}`);
    const s2 = await steps(ids[1]!);
    for (const s of CACHEABLE_STEPS) assert.equal(s2.find((r) => r.step_key === s)!.from_cache, true, s);
    assert.equal(s2.find((r) => r.step_key === "gemini_reorder")!.from_cache, false);
    // file được chép vào thư mục của run, đường dẫn trong stdout là của run này
    const temp = path.join(mediaRoot, "jobs", jobs[1]!, "temp", "7400");
    assert.ok(existsSync(path.join(temp, "sources", "1.mp4")));
    assert.ok(existsSync(path.join(temp, "compressed", "1.mp4")));
    assert.ok(existsSync(path.join(temp, "clean", "captions.json")));
    assert.equal(JSON.parse(readFileSync(path.join(temp, "scenelog.json"), "utf8")).job, jobs[0], "đúng bản cắt cảnh của run đầu");
    assert.ok(s2.find((r) => r.step_key === "split_video")!.stdout!.includes(jobs[1]!));

    // đổi tham số cắt cảnh: kết quả khác, chạy lại cả ba bước
    for (const s of CACHEABLE_STEPS) assert.ok(ran(jobs[2]!).includes(s), `run 3 chạy lại ${s}`);
    const [after3] = await worker.sql<{ n: number }[]>`select count(*)::int as n from step_cache where aweme_id = '7400'`;
    assert.equal(after3!.n, 6, "biến thể mới cũng vào kho");

    // API trả cờ fromCache cho giao diện
    const user = worker.client();
    await user.login("cache-b@example.com");
    const detail = (await user.get(`/api/runs/${ids[1]}`)).body;
    assert.equal(detail.steps.find((s: { key: string }) => s.key === "split_video").fromCache, true);
    assert.equal(detail.steps.find((s: { key: string }) => s.key === "gemini_tts").fromCache, false);

    // admin xoá video khỏi kho: kết quả bước cũng xoá
    const admin = await worker.admin();
    const evict = await admin.del("/api/acmeemca/kratos/videos/7400/file");
    assert.ok(evict.status < 300, JSON.stringify(evict.body));
    assert.ok(!existsSync(path.join(mediaRoot, "library", "steps", "7400")));
    await worker.close();
  });
});
