import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { STEPS } from "@media/shared";

/** Python của repo (.venv) hoặc của máy. */
export function python(): string {
  const repo = path.resolve(import.meta.dirname, "../../../..");
  for (const p of [path.join(repo, ".venv/Scripts/python.exe"), path.join(repo, ".venv/bin/python")]) if (existsSync(p)) return p;
  return process.platform === "win32" ? "python" : "python3";
}

/** Hành vi của một bước giả (FAKE_PLAN = { [step]: StepPlan }). */
export interface StepPlan {
  /** Ngủ bấy nhiêu giây (+ extra[jobId]). */
  sleep?: number;
  extra?: Record<string, number>;
  /** Mã thoát (mặc định 0). */
  exit?: number;
  /** Dòng ghi ra stderr (progress:, error:, "[script] E_X: ..."). */
  stderr?: string[];
  /** Lỗi `failTimes` lần đầu (exit 1 kèm `stderr`), từ lần sau chạy được. */
  failTimes?: number;
  /** download_media: ghi <awemeId>.mp4 và .mp3 vào thư mục input (tham số thứ 4), như bước tải thật. */
  files?: boolean;
  /** compose_videos: ghi `videos` file mp4 + stats.txt vào thư mục final (tham số thứ 3). */
  videos?: number;
  /** split_video / compress_clips / remove_captions: ghi file kết quả như bước thật (để kho bước lưu được). */
  outputs?: boolean;
  /** Bước Gemini: ghi file kết quả (reorder.json / voiceover.json / tts.json) có `planned` video, như bước thật. */
  planned?: number;
}

/**
 * Gói post_process giả: mỗi bước ghi "start"/"end" kèm job vào FAKE_LOG rồi làm theo FAKE_PLAN.
 */
export function fakePostProcess(): { root: string; log: string } {
  const root = mkdtempSync(path.join(tmpdir(), "acme-fake-pp-"));
  const pkg = path.join(root, "post_process");
  mkdirSync(pkg);
  writeFileSync(path.join(pkg, "__init__.py"), "");
  writeFileSync(
    path.join(pkg, "_fake.py"),
    [
      "import json, os, re, sys, time",
      "def note(text):",
      "    with open(os.environ['FAKE_LOG'], 'a') as f: f.write(text + '\\n')",
      "def run(step):",
      "    job = next((m.group(1) for a in sys.argv[1:] for m in [re.search(r'jobs[\\\\/]([^\\\\/]+)', a)] if m), '?')",
      "    plan = json.loads(os.environ.get('FAKE_PLAN', '{}')).get(step, {})",
      "    note(f'{time.time():.3f} start {step} {job} {\" \".join(a for a in sys.argv[1:] if a.startswith(\"--\"))}')",
      "    time.sleep(plan.get('sleep', 0) + plan.get('extra', {}).get(job, 0))",
      "    code = plan.get('exit', 0)",
      "    if 'failTimes' in plan:",
      "        counter = os.path.join(os.path.dirname(os.environ['FAKE_LOG']), f'{job}-{step}.count')",
      "        n = int(open(counter).read()) if os.path.exists(counter) else 0",
      "        open(counter, 'w').write(str(n + 1))",
      "        code = 1 if n < plan['failTimes'] else 0",
      "    if code != 0 or 'failTimes' not in plan:",
      "        for line in plan.get('stderr', []):",
      "            print(line, file=sys.stderr, flush=True)",
      "    if code == 0 and step == 'download_media' and plan.get('files'):",
      "        os.makedirs(sys.argv[4], exist_ok=True)",
      "        for ext in ('mp4', 'mp3'): open(os.path.join(sys.argv[4], f'{sys.argv[1]}.{ext}'), 'wb').write(ext.encode() * 50)",
    "    out_line = 'done'",
      "    if code == 0 and plan.get('outputs') and step in ('split_video', 'compress_clips', 'remove_captions'):",
      "        out = sys.argv[2]",
      "        os.makedirs(out, exist_ok=True)",
      "        if step == 'remove_captions': open(os.path.join(out, 'captions.json'), 'w').write('{}')",
      "        else: open(os.path.join(out, '1.mp4'), 'wb').write(step.encode() * 20)",
      "        if step == 'split_video': open(os.path.join(os.path.dirname(out), 'scenelog.json'), 'w').write(json.dumps({'job': job}))",
      "        out_line = f'dir:{os.path.abspath(out)}'",
    "    if code == 0 and 'planned' in plan:",
      "        out = sys.argv[3] if step == 'gemini_reorder' else os.path.join(os.path.dirname(sys.argv[1]), {'gemini_voiceover': 'voiceover.json', 'gemini_tts': 'tts.json'}[step])",
      "        os.makedirs(os.path.dirname(out), exist_ok=True)",
      "        open(out, 'w', encoding='utf-8').write(json.dumps({'videos': [{'video_index': i + 1} for i in range(plan['planned'])]}))",
    "    if code == 0 and plan.get('videos'):",
      "        final = sys.argv[3]",
      "        os.makedirs(final, exist_ok=True)",
      "        report = []",
      "        for i in range(1, plan['videos'] + 1):",
      "            open(os.path.join(final, f'7400_video_{i}.mp4'), 'wb').write(b'x' * 100)",
      "            report += ['=' * 60, f'VIDEO {i}', '=' * 60, f'File: 7400_video_{i}.mp4', f'Thời lượng: {14 + i},5 giây, 6 cảnh', '']",
      "        open(os.path.join(final, 'stats.txt'), 'w', encoding='utf-8').write('\\n'.join(report))",
      "    note(f'{time.time():.3f} end {step} {job}')",
      "    print(out_line if code == 0 else 'fail', flush=True)",
      "    sys.exit(code)",
      "",
    ].join("\n"),
  );
  for (const s of STEPS) {
    if (s.key === "fetch_info") continue;
    writeFileSync(path.join(pkg, `${s.key}.py`), `from post_process._fake import run\nrun(${JSON.stringify(s.key)})\n`);
  }
  const log = path.join(root, "events.log");
  writeFileSync(log, "");
  return { root, log };
}

export interface Ev {
  t: number;
  kind: "start" | "end";
  step: string;
  job: string;
  /** Cờ "--…" của lần chạy (chỉ có ở dòng start). */
  flags: string[];
}

export const events = (log: string): Ev[] =>
  readFileSync(log, "utf8")
    .split(/\r?\n/)
    .filter(Boolean)
    .map((l) => {
      const [t, kind, step, job, ...flags] = l.split(" ");
      return { t: Number(t), kind: kind as Ev["kind"], step: step!, job: job!, flags: flags.filter(Boolean) };
    });
