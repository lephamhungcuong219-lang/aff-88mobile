import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { runProcess } from "../src/pipeline/process-runner.js";
import { python } from "./fake-post-process.js";

const alive = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

/**
 * Huỷ run khi bước đang chạy: script post_process gọi ffmpeg là tiến trình con (subprocess.run). Huỷ phải giết cả
 * tiến trình con, và chỉ trả kết quả (rồi trả suất CPU) khi cả cây đã dừng.
 */
describe("runProcess: huỷ giết cả cây tiến trình", () => {
  it("huỷ khi script đang chờ tiến trình con: tiến trình con cũng dừng trước khi trả kết quả", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "acme-kill-"));
    const pidFile = path.join(dir, "child.pid");
    // tiến trình con "ffmpeg" giả: ghi pid rồi chạy 60 giây
    const grandchild = `import os, time; open(${JSON.stringify(pidFile)}, "w").write(str(os.getpid())); time.sleep(60)`;
    const script = `import subprocess, sys; subprocess.run([sys.executable, "-c", ${JSON.stringify(grandchild)}])`;
    const controller = new AbortController();
    const started = Date.now();
    const done = runProcess({
      command: python(),
      args: ["-c", script],
      cwd: dir,
      env: process.env,
      logFile: path.join(dir, "step.log"),
      signal: controller.signal,
      onLine: () => undefined,
      onProgress: () => undefined,
    });
    while (!existsSync(pidFile) || !readFileSync(pidFile, "utf8")) {
      assert.ok(Date.now() - started < 15_000, "tiến trình con không chạy");
      await new Promise((r) => setTimeout(r, 50));
    }
    const pid = Number(readFileSync(pidFile, "utf8"));
    assert.ok(alive(pid));

    controller.abort();
    const result = await done;
    assert.equal(result.cancelled, true);
    assert.equal(alive(pid), false, "tiến trình con (ffmpeg) phải dừng trước khi runProcess trả kết quả");
    assert.ok(Date.now() - started < 30_000, "không phải đợi tiến trình con chạy hết 60 giây");
  });
});
