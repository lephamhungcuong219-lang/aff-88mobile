#!/usr/bin/env python3
"""Cho run lỗi chạy tiếp (từ bước lỗi), bằng tài khoản của chính user giả đó, như người dùng bấm "Chạy tiếp".

    python3 resume.py A=13 B=14 C=15

In ra id run mới (run chạy tiếp mang id mới; analyze.py --extra-runs nhận các id đó).
Dùng khi run lỗi vì lý do ngoài máy chủ (key hết tiền, mạng) và đã khắc phục, để đợt đo vẫn đủ 10 link.
"""

import sys

from driver import client


def main() -> None:
    new_ids = []
    for arg in sys.argv[1:]:
        name, run_id = arg.split("=")
        call = client("http://127.0.0.1:4000")
        status, _ = call("POST", "/api/auth/dev", {"email": f"perf-{name}@example.com"})
        assert status == 200, f"đăng nhập {name}: {status}"
        status, body = call("POST", f"/api/runs/{run_id}/resume", {})
        print(name, run_id, "→", status, (body or {}).get("id"), (body or {}).get("status"))
        if status == 201:
            new_ids.append(str(body["id"]))
    print("--extra-runs", ",".join(new_ids))


if __name__ == "__main__":
    main()
