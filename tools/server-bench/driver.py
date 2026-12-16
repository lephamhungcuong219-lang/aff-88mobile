#!/usr/bin/env python3
"""Tạo run thật qua API như người dùng thật, rồi chờ tới khi mọi run kết thúc (không dừng giữa chừng).

    python3 driver.py <phase_dir> --slots 2 [--count 10] [--users A,B,C] [--links links.txt]

- Đặt số suất CPU (Admin → Hệ thống) = --slots trước khi tạo run.
- Mỗi user giả (perf-<tên>@example.com) đăng nhập dev, được cộng credit và gói dung lượng 8 GB
  (quota miễn phí 200 MB chỉ đủ khoảng 1 run).
- Link thứ i giao cho user thứ (i mod số user): 10 link, 3 user → A 4 run, B 3 run, C 3 run, tạo gần như cùng lúc.
- Ghi <phase_dir>/runs.json, driver.log; khi xong tạo <phase_dir>/DONE.

Cần: API ở http://127.0.0.1:4000 với STAGING_TOOLS=1, ADMIN_TOKEN trong file --env.
"""

import argparse
import http.cookiejar
import json
import os
import time
import urllib.error
import urllib.request

DONE_STATUSES = {"success", "failed", "cancelled", "interrupted"}
HERE = os.path.dirname(os.path.abspath(__file__))


def client(base: str):
    """Một phiên trình duyệt (cookie riêng). Trả về call(method, path, body) -> (status, json)."""
    opener = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()))

    def call(method: str, path: str, body: object = None):
        data = None if body is None else json.dumps(body).encode()
        req = urllib.request.Request(base + path, method=method, data=data, headers={"content-type": "application/json"})
        try:
            with opener.open(req, timeout=60) as r:
                raw = r.read()
                return r.status, (json.loads(raw) if raw else None)
        except urllib.error.HTTPError as e:
            raw = e.read()
            try:
                return e.code, (json.loads(raw) if raw else None)
            except ValueError:
                return e.code, {"raw": raw[:300].decode(errors="replace")}

    return call


def read_env(path: str) -> dict[str, str]:
    env = {}
    for line in open(path, encoding="utf-8"):
        if "=" in line and not line.lstrip().startswith("#"):
            k, v = line.split("=", 1)
            env[k.strip()] = v.strip().strip('"')
    return env


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("out")
    ap.add_argument("--slots", type=int, required=True, help="số suất CPU cho đợt này")
    ap.add_argument("--count", type=int, default=10, help="số run (lấy N link đầu)")
    ap.add_argument("--users", default="A,B,C")
    ap.add_argument("--links", default=os.path.join(HERE, "links.txt"))
    ap.add_argument("--env", default="/opt/acme-perf/.env")
    ap.add_argument("--base", default="http://127.0.0.1:4000")
    ap.add_argument("--poll", type=int, default=15)
    args = ap.parse_args()

    os.makedirs(args.out, exist_ok=True)
    log_file = open(os.path.join(args.out, "driver.log"), "a", buffering=1, encoding="utf-8")

    def say(*parts: object) -> None:
        line = time.strftime("%H:%M:%S ") + " ".join(str(p) for p in parts)
        print(line, flush=True)
        log_file.write(line + "\n")

    links = [l.strip() for l in open(args.links, encoding="utf-8") if l.strip() and not l.startswith("#")][: args.count]
    names = args.users.split(",")
    jobs = [(names[i % len(names)], link) for i, link in enumerate(links)]

    admin = client(args.base)
    token = read_env(args.env)["ADMIN_TOKEN"]
    assert admin("POST", "/api/acmeemca/kratos/login", {"token": token})[0] == 200, "đăng nhập admin thất bại"
    status, _ = admin("PUT", "/api/acmeemca/kratos/settings", {"pipelineConcurrency": args.slots})
    assert status == 200, f"đặt số suất CPU thất bại: {status}"
    say("cpu slots", args.slots)

    users: dict[str, tuple] = {}
    for name in dict.fromkeys(n for n, _ in jobs):
        call = client(args.base)
        status, body = call("POST", "/api/auth/dev", {"email": f"perf-{name}@example.com"})
        assert status == 200, (status, body)
        uid = int(body["user"]["id"])
        admin("PATCH", f"/api/acmeemca/kratos/users/{uid}", {"termsAccepted": True})
        wallet = admin("GET", f"/api/acmeemca/kratos/users/{uid}")[1]["wallet"]
        if wallet["paid"] < 200_000:
            admin("POST", f"/api/acmeemca/kratos/users/{uid}/credits", {"pool": "paid", "amount": 300_000, "note": "server bench"})
        admin("POST", f"/api/acmeemca/kratos/users/{uid}/storage-pack", {"plan": "8gb", "days": 30})
        users[name] = (call, uid)
        say("user", name, uid)

    t0 = time.time()
    runs = []
    for name, link in jobs:
        call = users[name][0]
        for _ in range(30):
            status, body = call("POST", "/api/runs", {"sourceUrl": link, "keyMode": "acme", "params": {}})
            if status == 201:
                break
            say("create failed", name, link, status, json.dumps(body)[:200])
            time.sleep(5)
        else:
            raise SystemExit(f"không tạo được run cho {link}")
        runs.append({"id": body["id"], "user": name, "link": link, "created": time.time()})
        say("run", body["id"], name, link)

    def save(extra: dict) -> None:
        with open(os.path.join(args.out, "runs.json"), "w", encoding="utf-8") as f:
            json.dump({"t0": t0, "slots": args.slots, "runs": runs, **extra}, f, indent=1)

    save({})
    while True:
        for r in runs:
            status, body = users[r["user"]][0]("GET", f"/api/runs/{r['id']}")
            r["status"] = (body or {}).get("status", "?")
            r["step"] = (body or {}).get("currentStep")
        say("progress", " ".join(f"{r['id']}:{r['status'][:4]}:{r['step'] or '-'}" for r in runs))
        if all(r["status"] in DONE_STATUSES for r in runs):
            break
        time.sleep(args.poll)

    counts = {}
    for r in runs:
        counts[r["status"]] = counts.get(r["status"], 0) + 1
    say("ALL DONE in", round(time.time() - t0), "s", counts)
    save({"t_end": time.time()})
    open(os.path.join(args.out, "DONE"), "w").write("ok")


if __name__ == "__main__":
    main()
