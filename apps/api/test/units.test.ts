import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { PARAMS, STEPS, lighterParams, paramSignature, parseAwemeId, type ParamValues, type StepKey } from "@media/shared";
import { bestSuggestion, isFitFailure, scoreCombos } from "../src/videos/suggestions.js";
import { parseReport, reportDurations } from "../src/runs/final-report.js";
import { cleanableEntries, removeAll, sizeOf } from "../src/runs/job-files.js";
import { jobPaths, paramEnv, scriptCommand } from "../src/pipeline/step-commands.js";
import { paidSources } from "../src/billing/paid-sources.js";

const LINE = "=".repeat(60);

describe("đọc báo cáo stats.txt (final-report)", () => {
  it("đọc đủ các trường của từng video, kể cả cảnh báo và đoạn trùng", () => {
    const text = [
      "﻿Báo cáo",
      LINE,
      "VIDEO 1",
      LINE,
      "File: 7400_video_1.mp4",
      "Tiêu đề gợi ý (do AI viết): Tiêu đề một",
      "Nội dung: Góc thử",
      "Thời lượng: 18,0 giây, 10 cảnh",
      "Giọng đọc: Charon",
      "",
      "Lời thoại (do AI viết, kiểm tra số liệu và tên sản phẩm trước khi đăng):",
      "  Câu một.",
      "  Câu hai.",
      "",
      "Đoạn trùng dài nhất với video gốc: 2,83 giây",
      "Đoạn trùng dài nhất với các video khác:",
      "  Video 2: 1,5 giây",
      "  Video 3: không rõ",
      "",
      "CẦN XEM LẠI:",
      "  - Đoạn giống hệt video gốc dài 7 giây.",
      LINE,
      "VIDEO 2",
      LINE,
      "File: (chưa có file)",
      "Thời lượng:",
      "Không có cảnh báo.",
    ].join("\r\n");
    const [v1, v2] = parseReport(text);
    assert.equal(v1!.index, 1);
    assert.equal(v1!.file, "7400_video_1.mp4");
    assert.equal(v1!.title, "Tiêu đề một");
    assert.equal(v1!.angle, "Góc thử");
    assert.equal(v1!.durationText, "18,0 giây, 10 cảnh");
    assert.equal(v1!.transcript, "Câu một. Câu hai.");
    assert.equal(v1!.voice, "Charon");
    assert.equal(v1!.sourceOverlapS, 2.83);
    assert.deepEqual(v1!.videoOverlaps, [{ index: 2, seconds: 1.5 }], "dòng không đọc được số bị bỏ qua");
    assert.deepEqual(v1!.warnings, ["Đoạn giống hệt video gốc dài 7 giây."]);
    assert.equal(v2!.index, 2);
    assert.equal(v2!.file, null, "(chưa có file) = không có file");
    assert.equal(v2!.durationText, null, "trường trống = null");
    assert.equal(v2!.transcript, null);
    assert.equal(v2!.voice, null, "báo cáo cũ không có dòng giọng đọc");
    assert.equal(v2!.sourceOverlapS, null);
    assert.deepEqual(v2!.warnings, []);
  });

  it("văn bản không có khối VIDEO: không có video", () => {
    assert.deepEqual(parseReport(""), []);
    assert.deepEqual(parseReport("chỉ có chữ"), []);
  });
});

describe("thời lượng từng video trong báo cáo (reportDurations)", () => {
  const block = (n: number, duration: string) => [LINE, `VIDEO ${n}`, LINE, `File: 7400_video_${n}.mp4`, `Thời lượng: ${duration}`, ""];
  it("đọc số giây kiểu Việt của mọi video, theo thứ tự", () => {
    assert.deepEqual(reportDurations(["Báo cáo", ...block(1, "15,03 giây, 8 cảnh"), ...block(2, "20 giây")].join("\n")), [15.03, 20]);
  });
  it("thiếu thời lượng của một video, hoặc không có video: null", () => {
    assert.equal(reportDurations([...block(1, "15 giây"), ...block(2, "")].join("\n")), null);
    assert.equal(reportDurations("Báo cáo trống"), null);
  });
});

describe("file của thư mục job (job-files)", () => {
  it("đo dung lượng, liệt kê phần dọn được (giữ logs và output/final), xoá", async () => {
    const job = mkdtempSync(path.join(tmpdir(), "acme-job-"));
    for (const d of ["logs", "input", "temp/a", "output/final", "output/voice"]) mkdirSync(path.join(job, d), { recursive: true });
    writeFileSync(path.join(job, "logs", "1.log"), "x".repeat(10));
    writeFileSync(path.join(job, "input", "v.mp4"), "x".repeat(100));
    writeFileSync(path.join(job, "temp", "a", "c.mp4"), "x".repeat(50));
    writeFileSync(path.join(job, "output", "final", "f.mp4"), "x".repeat(30));
    writeFileSync(path.join(job, "output", "voice", "v.wav"), "x".repeat(20));
    writeFileSync(path.join(job, "output", "o.mp4"), "x".repeat(5));

    assert.equal(await sizeOf(job), 215);
    assert.equal(await sizeOf(path.join(job, "missing")), 0, "không có thì 0");
    assert.equal(await sizeOf(path.join(job, "input", "v.mp4")), 100);

    const entries = (await cleanableEntries(job)).map((p) => path.relative(job, p).replace(/\\/g, "/")).sort();
    assert.deepEqual(entries, ["input", "output/o.mp4", "output/voice", "temp"]);
    assert.deepEqual(await cleanableEntries(path.join(job, "missing")), []);

    await removeAll((await cleanableEntries(job)));
    assert.equal(await sizeOf(job), 40, "còn logs + final");
    assert.ok(existsSync(path.join(job, "output", "final", "f.mp4")));
    assert.ok(!existsSync(path.join(job, "input")));
  });
});

describe("lệnh chạy từng bước (step-commands)", () => {
  const paths = jobPaths("/jobs", "run-1-abc", "7400");
  const context = { awemeId: "7400", videoUrl: "https://e/v.mp4", musicUrl: "https://e/m.mp3" };
  const defaults = Object.fromEntries(PARAMS.map((p) => [p.key, p.fallback])) as ParamValues;

  it("đường dẫn của job", () => {
    assert.equal(paths.jobDir, path.join("/jobs", "run-1-abc"));
    assert.equal(paths.final, path.join("/jobs", "run-1-abc", "output", "final"));
    assert.equal(paths.temp, path.join("/jobs", "run-1-abc", "temp", "7400"));
    assert.equal(jobPaths("/jobs", "j").temp, path.join("/jobs", "j", "temp", "_"), "chưa có awemeId");
  });

  it("mọi bước chạy bằng script đều có lệnh; fetch_info thì không", () => {
    for (const s of STEPS) {
      if (s.key === "fetch_info") {
        assert.throws(() => scriptCommand(s.key, paths, context, defaults), /không phải script/);
        continue;
      }
      const cmd = scriptCommand(s.key as StepKey, paths, context, defaults);
      assert.equal(cmd.script, s.key);
      assert.ok(cmd.args.length > 0);
    }
    const download = scriptCommand("download_media", paths, context, defaults);
    assert.ok(download.args.includes("--defer-reencode"), "bước tải không mã hoá lại HEVC (để bước CPU làm)");
    assert.deepEqual(download.args.slice(0, 3), ["7400", "https://e/v.mp4", "https://e/m.mp3"]);
  });

  it("thiếu thông tin video thì báo lỗi rõ", () => {
    assert.throws(() => scriptCommand("download_media", paths, {}, defaults), /Thiếu awemeId/);
    assert.throws(() => scriptCommand("download_media", paths, { awemeId: "7400" }, defaults), /Thiếu videoUrl/);
    assert.throws(() => scriptCommand("split_video", paths, { awemeId: "" }, defaults), /Thiếu awemeId/);
  });

  it("cờ dòng lệnh theo tham số: bool, số, enum, nhạc nền", () => {
    const params: ParamValues = {
      ...defaults,
      compose_music: true,
      compose_music_volume: 0.3,
      compose_no_subtitles: true,
      compose_tint: "light",
      voiceover_rate: 1.2,
    };
    const compose = scriptCommand("compose_videos", paths, context, params).args;
    const at = (flag: string) => compose[compose.indexOf(flag) + 1];
    assert.equal(at("--music"), path.join(paths.input, "7400.mp3"));
    assert.equal(at("--music-volume"), "0.3");
    assert.ok(compose.includes("--no-subtitles"));
    assert.equal(at("--tint"), "light");
    assert.ok(!compose.includes("--rate"), "cờ của bước khác không lẫn vào");
    assert.equal(scriptCommand("gemini_voiceover", paths, context, params).args.at(-1), "1.2");

    const off = scriptCommand("compose_videos", paths, context, { ...params, compose_music: false, compose_no_subtitles: false, compose_tint: null }).args;
    assert.ok(!off.includes("--music"), "tắt nhạc thì không có --music");
    assert.ok(!off.includes("--music-volume"), "tắt nhạc thì bỏ cả âm lượng nhạc");
    assert.ok(!off.includes("--no-subtitles"));
    assert.ok(!off.includes("--tint"), "giá trị trống bị bỏ");
  });

  it("biến môi trường theo tham số: bool → 1/0, trống → chuỗi rỗng", () => {
    const env = paramEnv({ ...defaults, AI_AUTO_RETRY: true, REORDER_USE_ALL_SCENES: false, REORDER_TARGET_VIDEOS: 3 });
    assert.equal(env.AI_AUTO_RETRY, "1");
    assert.equal(env.REORDER_USE_ALL_SCENES, "0");
    assert.equal(env.REORDER_TARGET_VIDEOS, "3");
    const empty = paramEnv({});
    assert.ok(Object.values(empty).every((v) => v === ""));
    assert.ok(!("compose_music" in env), "tham số dòng lệnh không vào env");
  });
});

describe("video gốc: awemeId từ link, chấm điểm bộ tham số (videos/)", () => {
  it("đọc awemeId từ link Douyin đầy đủ, không đọc từ link rút gọn hay trang khác", () => {
    assert.equal(parseAwemeId("https://www.douyin.com/video/7579180268825784640"), "7579180268825784640");
    assert.equal(parseAwemeId("https://www.douyin.com/video/7579180268825784640?previous_page=app_code_link"), "7579180268825784640");
    assert.equal(parseAwemeId("  https://douyin.com/video/7579180268825784640/  "), "7579180268825784640");
    assert.equal(parseAwemeId("https://www.iesdouyin.com/share/video/7579180268825784640/?region=CN"), "7579180268825784640");
    assert.equal(parseAwemeId("https://www.douyin.com/discover?modal_id=7579180268825784640"), "7579180268825784640");
    assert.equal(parseAwemeId("https://v.douyin.com/iRNBho5m/"), null);
    assert.equal(parseAwemeId("https://www.tiktok.com/@a/video/7579180268825784640"), null);
    assert.equal(parseAwemeId("https://evil.com/?u=douyin.com/video/7579180268825784640"), null);
    assert.equal(parseAwemeId("https://douyin.com.evil.com/video/7579180268825784640"), null);
    assert.equal(parseAwemeId("không phải link"), null);
  });

  const at = new Date("2026-12-01T00:00:00Z");
  const run = (params: ParamValues, status: string, rating: number | null, extra: Partial<{ userId: number; failedStep: StepKey; errorCode: string; videos: number }> = {}) => ({
    userId: extra.userId ?? 1,
    params,
    status,
    failedStep: extra.failedStep ?? null,
    errorCode: extra.errorCode ?? null,
    videos: extra.videos ?? (status === "success" ? 2 : null),
    rating,
    createdAt: at,
  });

  it("gom theo bộ tham số (bỏ giọng đọc / nhạc), chấm theo sao, lỗi vì tham số kéo điểm xuống", () => {
    const A1 = { REORDER_TARGET_VIDEOS: 2, TARGET_VIDEO_S: 18 };
    const A2 = { REORDER_TARGET_VIDEOS: 5, TARGET_VIDEO_S: 30 };
    const combos = scoreCombos([
      run({ ...A1, GEMINI_TTS_VOICES: "Puck", compose_music: true }, "success", 5, { userId: 1 }),
      run({ ...A1, GEMINI_TTS_VOICES: "Fenrir" }, "success", 4, { userId: 2 }),
      run(A2, "success", null, { userId: 3, videos: 5 }),
      run(A2, "failed", null, { userId: 4, failedStep: "gemini_reorder", errorCode: "E_INVALID_ANSWER" }),
      // lỗi key: không nói gì về bộ tham số
      run(A2, "failed", null, { userId: 5, failedStep: "gemini_reorder", errorCode: "E_AUTH" }),
    ]);
    assert.equal(combos.length, 2, "khác giọng đọc vẫn là cùng một bộ");
    const [best, other] = combos;
    assert.equal(best!.params.TARGET_VIDEO_S, 18);
    assert.equal(best!.score, 4, "(5 + 4 + 3) / 3");
    assert.equal(best!.avgRating, 4.5);
    assert.equal(best!.users, 2);
    assert.equal(best!.params.GEMINI_TTS_VOICES, undefined);
    assert.equal(other!.fitFailures, 1);
    assert.equal(other!.runs, 3);
    assert.equal(other!.score, 2.3, "(3 + 1,75 + 1) / 2,5");
    const s = bestSuggestion(combos);
    assert.equal(s!.params.TARGET_VIDEO_S, 18);
    assert.equal(s!.videos, 2);
    // bỏ chính bộ vừa lỗi: bộ còn lại không đủ điểm
    assert.equal(bestSuggestion(combos, { ...A1, GEMINI_TTS_VOICES: "Kore" }), null);
    assert.equal(paramSignature({ ...A1, GEMINI_TTS_VOICES: "x" }), paramSignature(A1));
  });

  it("tổng số giây nội dung của các run (thời lượng thật từng video) đi kèm gợi ý", () => {
    const A = { TARGET_VIDEO_S: 20, TARGET_VIDEO_MIN_S: 15 };
    const combos = scoreCombos([
      { ...run(A, "success", 5, { videos: 5 }), durations: [15, 15, 15.2, 16, 20] },
      { ...run(A, "success", null, { videos: 4 }), durations: [17, 20, 18, 24.8] },
      // run cũ chưa biết thời lượng: không tính vào trung bình số giây
      { ...run(A, "success", null, { videos: 3 }), durations: [] },
    ]);
    assert.equal(combos[0]!.avgOutputS, 80.5, "(81,2 + 79,8) / 2");
    assert.equal(bestSuggestion(combos)!.outputS, 80.5);
    assert.equal(bestSuggestion(scoreCombos([run(A, "success", 5)]))!.outputS, null);
  });

  it("chỉ gợi ý bộ đã có run thành công và không bị chấm thấp", () => {
    assert.equal(bestSuggestion(scoreCombos([run({ TARGET_VIDEO_S: 10 }, "failed", null, { failedStep: "gemini_tts", errorCode: "E_TOO_LONG" })])), null);
    assert.equal(bestSuggestion(scoreCombos([run({ TARGET_VIDEO_S: 10 }, "success", 2)])), null);
    const unrated = bestSuggestion(scoreCombos([run({ TARGET_VIDEO_S: 10 }, "success", null)]));
    assert.equal(unrated!.score, 3.2, "thành công chưa chấm: vẫn gợi ý được");
    assert.equal(isFitFailure({ status: "failed", failedStep: "compose_videos", errorCode: "E_FFMPEG" }), false);
  });
});

describe("cấu hình nhẹ hơn sau khi bước Gemini hết lượt (lighterParams)", () => {
  it("số video 0 (Gemini tự quyết) giữ nguyên: ép một con số là chặt hơn chứ không nhẹ hơn", () => {
    const { params, changed } = lighterParams({ REORDER_TARGET_VIDEOS: 0, REORDER_MIN_VIDEOS: 0, REORDER_USE_ALL_SCENES: true, REORDER_MAX_SWITCH_PERCENT: 45 }, "gemini_reorder");
    assert.equal(params.REORDER_TARGET_VIDEOS, 0);
    assert.equal(params.REORDER_MIN_VIDEOS, 0);
    assert.deepEqual(changed.sort(), ["REORDER_MAX_SWITCH_PERCENT", "REORDER_USE_ALL_SCENES"]);
  });

  it("số video cụ thể: bớt 1 video, tối thiểu thành một khoảng", () => {
    const { params } = lighterParams({ REORDER_TARGET_VIDEOS: 4, REORDER_MIN_VIDEOS: 0 }, "gemini_reorder");
    assert.equal(params.REORDER_TARGET_VIDEOS, 3);
    assert.equal(params.REORDER_MIN_VIDEOS, 2);
    assert.equal(lighterParams({ REORDER_TARGET_VIDEOS: 1, REORDER_MIN_VIDEOS: 1 }, "gemini_voiceover").params.REORDER_TARGET_VIDEOS, 1);
  });
});

describe("số dư đã nạp còn lại theo nguồn (paid-sources)", () => {
  const row = (kind: string, paid_delta: number, extra: { actor?: string; bonus?: number } = {}) => ({
    kind,
    paid_delta,
    actor: extra.actor ?? "system",
    meta: extra.bonus !== undefined ? { bonus: extra.bonus } : {},
  });

  it("tiêu credit admin cấp trước, rồi thưởng, rồi tiền tự nạp", () => {
    const rows = [
      row("topup", 120_000, { bonus: 20_000 }),
      row("adjust", 50_000, { actor: "admin" }),
      row("run", -60_000),
    ];
    assert.deepEqual(paidSources(rows), { user: 100_000, bonus: 10_000, admin: 0 });
    assert.deepEqual(paidSources([...rows, row("run", -30_000)]), { user: 80_000, bonus: 0, admin: 0 });
  });

  it("hoàn tiền trả cho tiền tự nạp trước, mỗi nguồn không vượt số đã tiêu", () => {
    const rows = [row("topup", 100_000), row("adjust", 50_000, { actor: "admin" }), row("run", -70_000), row("refund", 40_000)];
    // tiêu 50k admin + 20k tự nạp; hoàn 40k: 20k về tự nạp, 20k về admin
    assert.deepEqual(paidSources(rows), { user: 100_000, bonus: 0, admin: 20_000 });
  });

  it("admin thu hồi trừ vào credit admin; số dư lệch sổ dồn vào tiền tự nạp", () => {
    const rows = [row("topup", 100_000), row("adjust", 20_000, { actor: "admin" }), row("adjust", -5_000, { actor: "admin" })];
    assert.deepEqual(paidSources(rows), { user: 100_000, bonus: 0, admin: 15_000 });
    assert.deepEqual(paidSources(rows, 125_000), { user: 110_000, bonus: 0, admin: 15_000 });
    assert.deepEqual(paidSources(rows, 10_000), { user: 0, bonus: 0, admin: 10_000 }, "không nguồn nào âm");
  });
});
