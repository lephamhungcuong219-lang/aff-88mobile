import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { ApifyError, ApifyService } from "../src/apify/apify.service.js";
import type { AppConfig } from "../src/config/config.js";

const config = { apify: { actorId: "user/douyin-actor", memoryMb: 512, timeoutS: 60 } } as unknown as AppConfig;
const realFetch = globalThis.fetch;
let calls: { url: string; init: RequestInit }[] = [];

/** fetch giả: trả `status` + `body`, hoặc ném lỗi mạng. */
function respond(status: number, body: unknown) {
  globalThis.fetch = (async (url: string | URL, init: RequestInit) => {
    calls.push({ url: String(url), init });
    return new Response(typeof body === "string" ? body : JSON.stringify(body), { status });
  }) as typeof fetch;
}

const fetchInfo = (signal = new AbortController().signal, log: string[] = []) =>
  new ApifyService(config).fetchVideoInfo("https://www.douyin.com/video/7400", "apify_token", signal, (l) => log.push(l));

async function code(p: Promise<unknown>): Promise<string> {
  try {
    await p;
  } catch (err) {
    assert.ok(err instanceof ApifyError, String(err));
    return err.code;
  }
  throw new Error("không lỗi");
}

describe("Apify: lấy thông tin video", () => {
  afterEach(() => {
    globalThis.fetch = realFetch;
    calls = [];
  });

  it("gọi actor với token, đọc awemeId / link / thời lượng / tiêu đề", async () => {
    respond(200, [{ other: 1 }, { awemeId: "7400", videoUrlNoWatermark: " https://v/1.mp4 ", musicUrl: "https://m/1.mp3", duration: 15300, desc: "  Tiêu đề  " }]);
    const log: string[] = [];
    const ctx = await fetchInfo(undefined, log);
    assert.deepEqual(ctx, { awemeId: "7400", videoUrl: "https://v/1.mp4", musicUrl: "https://m/1.mp3", durationS: 15.3, title: "Tiêu đề" });
    assert.match(calls[0]!.url, /acts\/user%2Fdouyin-actor\/run-sync-get-dataset-items\?memory=512&timeout=60/);
    assert.equal((calls[0]!.init.headers as Record<string, string>).authorization, "Bearer apify_token");
    assert.deepEqual(JSON.parse(String(calls[0]!.init.body)), { startUrls: ["https://www.douyin.com/video/7400"] });
    assert.match(log.at(-1)!, /awemeId=7400, dài 15.3s/);
  });

  it("thời lượng theo giây / trong video / không có; tiêu đề dự phòng", async () => {
    respond(200, [{ awemeId: "1", videoUrlNoWatermark: "v", musicUrl: "m", videoDuration: "12", title: "T" }]);
    assert.deepEqual([(await fetchInfo()).durationS, (await fetchInfo()).title], [12, "T"]);
    respond(200, [{ awemeId: "1", videoUrlNoWatermark: "v", musicUrl: "m", video: { duration: 9 } }]);
    assert.equal((await fetchInfo()).durationS, 9);
    respond(200, [{ awemeId: "1", videoUrlNoWatermark: "v", musicUrl: "m", duration: -1 }]);
    const ctx = await fetchInfo();
    assert.equal(ctx.durationS, null);
    assert.equal(ctx.title, null);
  });

  it("mã lỗi theo HTTP status", async () => {
    for (const [status, expected] of [
      [401, "E_AUTH"], [403, "E_AUTH"], [402, "E_QUOTA"], [429, "E_RATE_LIMIT"], [500, "E_SERVER"], [408, "E_TIMEOUT"], [400, "E_BAD_REQUEST"],
    ] as const) {
      respond(status, "lỗi");
      assert.equal(await code(fetchInfo()), expected, String(status));
    }
  });

  it("dữ liệu thiếu / sai: E_NO_OUTPUT, E_INPUT", async () => {
    respond(200, "không phải json");
    assert.equal(await code(fetchInfo()), "E_NO_OUTPUT");
    respond(200, { not: "array" });
    assert.equal(await code(fetchInfo()), "E_NO_OUTPUT");
    respond(200, [{ awemeId: "../x", videoUrlNoWatermark: "v", musicUrl: "m" }]);
    assert.equal(await code(fetchInfo()), "E_INPUT");
    respond(200, [{ awemeId: "1", musicUrl: "m" }]);
    assert.equal(await code(fetchInfo()), "E_NO_OUTPUT");
    respond(200, [{ awemeId: "1", videoUrlNoWatermark: "v" }]);
    assert.equal(await code(fetchInfo()), "E_NO_OUTPUT");
  });

  it("lỗi mạng: E_NETWORK; huỷ run thì ném nguyên lỗi huỷ", async () => {
    globalThis.fetch = (async () => {
      throw new Error("ECONNRESET");
    }) as typeof fetch;
    assert.equal(await code(fetchInfo()), "E_NETWORK");
    const controller = new AbortController();
    controller.abort(new Error("huỷ"));
    await assert.rejects(fetchInfo(controller.signal), (err: Error) => !(err instanceof ApifyError));
  });
});
