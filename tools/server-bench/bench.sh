#!/bin/bash
# Chạy TRÊN MÁY CHỦ (sau deploy.sh). Một đợt đo: xoá kho video, bật ghi thông số máy, tạo run, chờ tới khi
# mọi run kết thúc (không dừng giữa chừng), tắt ghi thông số, in kết quả.
#   cd /opt/acme-perf/tools/server-bench
#   ./bench.sh p0-single 1 1      # 1 run riêng (tham chiếu), 1 suất CPU
#   ./bench.sh p1-2slots 2        # bài chuẩn, đợt 1: 10 run, 3 user, 2 suất CPU
#   ./bench.sh p2-1slot 1         # bài chuẩn, đợt 2: 10 run, 3 user, 1 suất CPU
# Kết quả: /root/perf/<ngày>/<tên đợt>/ (summary.json, report.json, metrics.csv, driver.log).
set -euo pipefail
NAME=${1:?tên đợt}
SLOTS=${2:?số suất CPU}
COUNT=${3:-10}
HERE=$(cd "$(dirname "$0")" && pwd)
OUT=/root/perf/$(date -u +%F)/$NAME
[ -e "$OUT" ] && { echo "$OUT đã có: đặt tên đợt khác" >&2; exit 1; }
mkdir -p "$OUT"

docker exec -w /app/apps/api acme-api node db-tools.mjs reset-library
"$HERE/sampler.sh" "$OUT" > /dev/null 2>&1 &
sleep 4
trap 'rm -f "$OUT/sampling"' EXIT
python3 "$HERE/driver.py" "$OUT" --slots "$SLOTS" --count "$COUNT" | tee "$OUT/driver.out" | grep -E "cpu slots|^.{9}(user|run|create failed|ALL DONE)"
rm -f "$OUT/sampling"
sleep 3
python3 "$HERE/analyze.py" "$OUT"
echo "Kết quả: $OUT"
