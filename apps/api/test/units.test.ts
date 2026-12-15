import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { PARAMS, STEPS, type ParamValues, type StepKey } from "@media/shared";
import { parseReport } from "../src/runs/final-report.js";
import { cleanableEntries, removeAll, sizeOf } from "../src/runs/job-files.js";
import { jobPaths, paramEnv, scriptCommand } from "../src/pipeline/step-commands.js";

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
    assert.equal(v1!.sourceOverlapS, 2.83);
    assert.deepEqual(v1!.videoOverlaps, [{ index: 2, seconds: 1.5 }], "dòng không đọc được số bị bỏ qua");
    assert.deepEqual(v1!.warnings, ["Đoạn giống hệt video gốc dài 7 giây."]);
    assert.equal(v2!.index, 2);
    assert.equal(v2!.file, null, "(chưa có file) = không có file");
    assert.equal(v2!.durationText, null, "trường trống = null");
    assert.equal(v2!.transcript, null);
    assert.equal(v2!.sourceOverlapS, null);
    assert.deepEqual(v2!.warnings, []);
  });

  it("văn bản không có khối VIDEO: không có video", () => {
    assert.deepEqual(parseReport(""), []);
    assert.deepEqual(parseReport("chỉ có chữ"), []);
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
