#!/usr/bin/env python3
"""Tổng hợp một đợt đo: thời gian mỗi run, mỗi bước, thời gian chờ suất, số bước chạy cùng lúc, thông số máy.

    python3 analyze.py <phase_dir> [--extra-runs 23,24,25]

--extra-runs: run chạy tiếp (resume) của run lỗi trong đợt, để tính thời gian xong thật của các link đó.
Ghi <phase_dir>/report.json (dữ liệu thô) và <phase_dir>/summary.json (số chính, để so giữa các lần đo).
"""

import argparse
import csv
import json
import os
import subprocess
from datetime import datetime

# bước → nhóm suất (apps/api/src/pipeline: stepResource)
RESOURCE = {
    "split_video": "cpu", "compress_clips": "cpu", "remove_captions": "cpu", "render_videos": "cpu",
    "compose_videos": "cpu", "gemini_reorder": "gemini", "gemini_voiceover": "gemini", "gemini_tts": "gemini",
    "fetch_info": "apify", "download_media": "download",
}
CPU_FIELDS = ["user", "nice", "system", "idle", "iowait", "irq", "softirq", "steal"]


def ts(value: str | None) -> float | None:
    return datetime.fromisoformat(value.replace("Z", "+00:00")).timestamp() if value else None


def median(values: list[float]) -> float:
    s = sorted(values)
    return s[len(s) // 2]


def report(ids: list[int]) -> list[dict]:
    out = subprocess.run(
        ["docker", "exec", "-w", "/app/apps/api", "acme-api", "node", "runs-report.mjs", ",".join(map(str, ids))],
        capture_output=True, text=True, check=True,
    ).stdout
    return json.loads(out)


def cpu_busy(rows: list[dict], a: float, b: float) -> tuple[float, float] | None:
    """Tỉ lệ CPU bận và steal trong [a, b] (từ hiệu số /proc/stat)."""
    w = [r for r in rows if a <= int(r["ts"]) <= b]
    if len(w) < 2:
        return None
    d = {k: int(w[-1][k]) - int(w[0][k]) for k in CPU_FIELDS}
    total = sum(d.values()) or 1
    return (total - d["idle"] - d["iowait"]) / total, d["steal"] / total


def machine(phase: str, t0: float, t1: float) -> dict:
    rows = [r for r in csv.DictReader(open(f"{phase}/metrics.csv")) if t0 - 2 <= int(r["ts"]) <= t1 + 2]
    rows.sort(key=lambda r: int(r["ts"]))
    util, steal, load = [], [], []
    for a, b in zip(rows, rows[1:]):
        d = {k: int(b[k]) - int(a[k]) for k in CPU_FIELDS}
        total = sum(d.values())
        if total <= 0:
            continue
        util.append(100 * (total - d["idle"] - d["iowait"]) / total)
        steal.append(100 * d["steal"] / total)
        load.append(float(b["load1"]))
    mem = [(int(r["mem_total_kb"]) - int(r["mem_avail_kb"])) / 1048576 for r in rows]
    first, last = rows[0], rows[-1]
    # số nhân của máy được đo (sampler.sh ghi), không phải máy chạy phân tích
    cores = int(open(f"{phase}/cores").read()) if os.path.exists(f"{phase}/cores") else (os.cpu_count() or 1)
    return {
        "cores": cores,
        "cpu_util_avg": round(sum(util) / len(util), 1),
        "cpu_util_p50": round(median(util), 1),
        "cpu_time_ge90pct": round(100 * sum(u >= 90 for u in util) / len(util), 1),
        "steal_avg": round(sum(steal) / len(steal), 2),
        "load1_avg": round(sum(load) / len(load), 2),
        "load1_max": max(load),
        "mem_used_gb_max": round(max(mem), 2),
        "disk_written_gb": round((int(last["disk_wr_sect"]) - int(first["disk_wr_sect"])) * 512 / 1e9, 2),
        "net_rx_gb": round((int(last["net_rx"]) - int(first["net_rx"])) / 1e9, 2),
        "net_tx_gb": round((int(last["net_tx"]) - int(first["net_tx"])) / 1e9, 2),
        "ffmpeg_max": max(int(r["ffmpeg"]) for r in rows),
    }


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("phase")
    ap.add_argument("--extra-runs", default="", help="run chạy tiếp của các run lỗi, ví dụ 23,24,25")
    ap.add_argument("--cached", action="store_true", help="dùng report.json đã có (không cần container acme-api)")
    args = ap.parse_args()

    meta = json.load(open(f"{args.phase}/runs.json"))
    user_of = {r["id"]: r["user"] for r in meta["runs"]}
    if args.cached:
        saved = json.load(open(f"{args.phase}/report.json"))
        runs, extra = (saved, []) if isinstance(saved, list) else (saved["runs"], saved["extra"])
    else:
        runs = report([r["id"] for r in meta["runs"]])
        extra = report([int(x) for x in args.extra_runs.split(",") if x]) if args.extra_runs else []
    if args.cached and args.extra_runs and not extra:
        raise SystemExit("--cached: report.json không có run chạy tiếp; chạy lại không --cached")
    json.dump({"runs": runs, "extra": extra}, open(f"{args.phase}/report.json", "w"), indent=1, default=str)

    # thời gian xong thật của mỗi link: run chạy tiếp thay cho run lỗi
    finished = {r["id"]: ts(r["finished"]) for r in runs}
    succeeded = {r["id"]: r["status"] == "success" for r in runs}
    for e in extra:
        if e.get("resumedFrom") in finished and e["status"] == "success":
            finished[e["resumedFrom"]], succeeded[e["resumedFrom"]] = ts(e["finished"]), True
    t_first = min(ts(r["created"]) for r in runs)
    t_last = max(v for v in finished.values() if v)
    wall = t_last - t_first

    print(f"== {os.path.basename(os.path.abspath(args.phase))}: {len(runs)} run, CPU slots {meta['slots']}")
    print(f"{'id':>4} {'user':>4} {'status':<9} {'done_min':>8} {'work_s':>7}  error")
    latencies = []
    for r in runs:
        work = sum(s["dur"] or 0 for s in r["steps"] if s["status"] == "success")
        done = (finished[r["id"]] - ts(r["created"])) / 60 if finished[r["id"]] else None
        if done is not None and succeeded[r["id"]]:
            latencies.append(done)
        resumed = " (xong nhờ chạy tiếp)" if r["status"] != "success" and succeeded[r["id"]] else ""
        print(f"{r['id']:>4} {user_of[r['id']]:>4} {r['status']:<9} {done or 0:8.1f} {work:7.0f}  "
              f"{r['error'] or '-'} {r['failedStep'] or ''}{resumed}")

    steps: dict[str, list[tuple[float, float]]] = {}
    for r in runs + extra:
        for s in r["steps"]:
            if s["status"] == "success" and s["dur"] is not None:
                steps.setdefault(s["key"], []).append((s["dur"], s["wait"] or 0))
    print(f"\n{'step':<18}{'n':>3}{'med_s':>8}{'max_s':>8}{'wait_med':>10}{'wait_max':>10}")
    for key, v in steps.items():
        d, w = [a for a, _ in v], [b for _, b in v]
        print(f"{key:<18}{len(v):>3}{median(d):8.1f}{max(d):8.1f}{median(w):10.1f}{max(w):10.1f}")

    events = []
    for r in runs + extra:
        for s in r["steps"]:
            if s["start"] and s["end"] and s["status"] == "success":
                res = RESOURCE.get(s["key"], "other")
                events += [(ts(s["start"]), 1, res), (ts(s["end"]), -1, res)]
    events.sort()
    now: dict[str, int] = {}
    peak: dict[str, int] = {}
    for _, delta, res in events:
        now[res] = now.get(res, 0) + delta
        peak[res] = max(peak.get(res, 0), now[res])
    print("\npeak steps running at once:", peak)

    m = machine(args.phase, t_first, t_last)
    if len(runs) == 1:  # một run riêng: mỗi bước dùng bao nhiêu nhân
        rows = list(csv.DictReader(open(f"{args.phase}/metrics.csv")))
        print("\nCPU while each step ran (single run):")
        for s in runs[0]["steps"]:
            busy = cpu_busy(rows, ts(s["start"]) or 0, ts(s["end"]) or 0) if s["start"] and s["end"] else None
            if busy:
                print(f"  {s['key']:<18}{s['dur']:7.1f}s  cpu {100 * busy[0]:5.1f}%  ≈ {m['cores'] * busy[0]:.2f} cores  steal {100 * busy[1]:4.1f}%")

    summary = {
        "phase": os.path.basename(os.path.abspath(args.phase)),
        "slots": meta["slots"],
        "runs": len(runs),
        "succeeded": sum(succeeded.values()),
        "wall_min": round(wall / 60, 1),
        "runs_per_hour": round(len(runs) * 3600 / wall, 1),
        "latency_min": {"min": round(min(latencies), 1), "median": round(median(latencies), 1), "max": round(max(latencies), 1)} if latencies else None,
        "step_median_s": {k: round(median([a for a, _ in v]), 1) for k, v in steps.items()},
        "peak": peak,
        "machine": m,
    }
    json.dump(summary, open(f"{args.phase}/summary.json", "w"), indent=1)
    print("\nsummary:", json.dumps(summary, indent=1))


if __name__ == "__main__":
    main()
