#!/bin/bash
# Chạy TRÊN MÁY DEV, ở gốc repo. Dựng backend thật (bản HEAD đã commit) trên máy chủ cần đo, dùng schema DB riêng.
#   tools/server-bench/deploy.sh root@<ip>          dựng / cập nhật và bật acme-api ở /opt/acme-perf
#   tools/server-bench/deploy.sh root@<ip> down     tắt và xoá container acme-api (sau khi đo xong)
#
# - Code: `git archive HEAD` (chỉ những gì đã commit), cùng thư mục tools/server-bench.
# - .env: lấy từ .env của máy dev (DATABASE_URL, APP_SECRET, ADMIN_TOKEN...), ghi đè các biến của bài đo:
#   DB_SCHEMA=perf (không đụng dữ liệu media), STAGING_TOOLS=1 (đăng nhập dev cho user giả), COOKIE_SECURE=0,
#   MAX_ACTIVE_RUNS_PER_USER=4 (A có 4 run cùng lúc), RETENTION_SWEEP=0, ALERT_ENV=perf-test.
# - Key Gemini / Apify: chép key Acme đang dùng được từ schema media sang schema perf (db-tools.mjs copy-keys).
#   Bài đo gọi Gemini và Apify THẬT: tốn tiền thật (khoảng 21 run cho cả bài).
set -euo pipefail
HOST=${1:?dùng: deploy.sh root@<ip> [down]}
DIR=/opt/acme-perf
SSH=(ssh -o BatchMode=yes "$HOST")

if [ "${2:-}" = "down" ]; then
  "${SSH[@]}" "cd $DIR && docker compose down"
  exit 0
fi

cd "$(git rev-parse --show-toplevel)"
echo "Code: $(git log --oneline -1)"
[ -z "$(git status --porcelain -- apps packages post_process)" ] || echo "Cảnh báo: có thay đổi chưa commit, sẽ KHÔNG được đưa lên" >&2

# acme-api là tên container của cả bản chạy thật: không bao giờ ghi đè container không phải của bài đo
owner=$("${SSH[@]}" "docker inspect -f '{{index .Config.Labels \"com.docker.compose.project.working_dir\"}}' acme-api 2>/dev/null || true")
if [ -n "$owner" ] && [ "$owner" != "$DIR" ]; then
  echo "Máy chủ đã có container acme-api của $owner (không phải bài đo): dừng lại, không ghi đè." >&2
  echo "Đo trên máy đang chạy thật: cần đổi tên container / cổng của bài đo trước." >&2
  exit 1
fi

"${SSH[@]}" "mkdir -p $DIR"
git archive --format=tar HEAD | "${SSH[@]}" "tar -x -C $DIR"
grep -vE '^(DB_SCHEMA|STAGING_TOOLS|COOKIE_SECURE|MAX_ACTIVE_RUNS_PER_USER|ALERT_ENV|RETENTION_SWEEP)=' .env |
  "${SSH[@]}" "umask 077; cat > $DIR/.env; cat >> $DIR/.env" <<'EOF'
DB_SCHEMA=perf
STAGING_TOOLS=1
COOKIE_SECURE=0
MAX_ACTIVE_RUNS_PER_USER=4
ALERT_ENV=perf-test
RETENTION_SWEEP=0
EOF

"${SSH[@]}" bash -s <<EOF
set -euo pipefail
cd $DIR
docker compose build api 2>&1 | tail -3
docker compose up -d api
for i in \$(seq 1 60); do
  [ "\$(docker inspect -f '{{.State.Health.Status}}' acme-api)" = healthy ] && break
  sleep 3
done
echo "acme-api: \$(docker inspect -f '{{.State.Health.Status}}' acme-api)"
for f in runs-report.mjs db-tools.mjs; do docker cp tools/server-bench/\$f acme-api:/app/apps/api/\$f; done
docker exec -w /app/apps/api acme-api node db-tools.mjs copy-keys
chmod +x tools/server-bench/*.sh
EOF
