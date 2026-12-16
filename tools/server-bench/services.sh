#!/bin/bash
# Dừng mọi thứ đang chạy trên máy chủ (trừ dịch vụ hệ thống) trước khi đo, và bật lại đúng như cũ sau khi đo.
#   ./services.sh stop      ghi lại hiện trạng vào /root/perf-baseline rồi dừng
#   ./services.sh restore   bật lại các dịch vụ / container đã dừng, so với hiện trạng đã ghi
#
# Dịch vụ systemd bị dừng: mọi service đang chạy, trừ danh sách hệ thống KEEP dưới đây (ssh, docker, mạng, log...).
# Container Docker bị dừng: mọi container đang chạy, trừ acme-api của bài đo (deploy.sh bật / tắt riêng).
set -euo pipefail
BASE=/root/perf-baseline
KEEP='^(ssh|sshd|docker|containerd|systemd-.*|dbus|cron|rsyslog|polkit|chrony|getty@.*|serial-getty@.*|qemu-guest-agent|networkd-dispatcher|unattended-upgrades|fail2ban|user@.*|snapd|multipathd|irqbalance|ModemManager|udisks2|packagekit)\.service$'

case "${1:-}" in
stop)
  if [ -f "$BASE/stopped-units.txt" ] && [ ! -f "$BASE/restored" ]; then
    echo "Đã dừng từ lần trước mà chưa restore ($BASE): chạy ./services.sh restore trước" >&2
    exit 1
  fi
  rm -rf "$BASE"; mkdir -p "$BASE"
  date -u > "$BASE/taken_at.txt"
  systemctl list-units --type=service --state=running --no-legend --plain | awk '{print $1}' > "$BASE/services-running.txt"
  ss -tlnp > "$BASE/ports.txt"
  ps -eo pid,user,%cpu,%mem,etime,args --sort=-%cpu | head -40 > "$BASE/ps.txt"
  grep -vE "$KEEP" "$BASE/services-running.txt" > "$BASE/stopped-units.txt" || true
  docker ps --format '{{.Names}}' | { grep -vx acme-api || true; } > "$BASE/stopped-containers.txt"
  echo "Dừng dịch vụ: $(paste -sd' ' "$BASE/stopped-units.txt")"
  echo "Dừng container: $(paste -sd' ' "$BASE/stopped-containers.txt")"
  [ -s "$BASE/stopped-units.txt" ] && xargs -r systemctl stop < "$BASE/stopped-units.txt"
  [ -s "$BASE/stopped-containers.txt" ] && xargs -r docker stop < "$BASE/stopped-containers.txt" > /dev/null
  sleep 3
  echo "Cổng còn mở: $(ss -tlnH | awk '{print $4}' | sort -u | paste -sd' ')"
  ;;
restore)
  [ -f "$BASE/stopped-units.txt" ] || { echo "Chưa có $BASE/stopped-units.txt (chưa chạy stop)" >&2; exit 1; }
  while read -r c; do docker start "$c" > /dev/null || echo "Không bật được container $c" >&2; done < "$BASE/stopped-containers.txt"
  # dịch vụ thoát bằng SIGTERM lúc dừng có thể bị ghi "failed": xoá trạng thái đó rồi bật lại
  xargs -r systemctl reset-failed < "$BASE/stopped-units.txt" 2>/dev/null || true
  [ -s "$BASE/stopped-units.txt" ] && xargs -r systemctl start < "$BASE/stopped-units.txt"
  sleep 20
  while read -r u; do echo "$u $(systemctl is-active "$u")"; done < "$BASE/stopped-units.txt"
  docker ps --format '{{.Names}} {{.Status}}'
  if diff <(sort "$BASE/services-running.txt") \
          <(systemctl list-units --type=service --state=running --no-legend --plain | awk '{print $1}' | sort); then
    echo "OK: các service đang chạy giống hệt lúc trước khi đo"
    touch "$BASE/restored"
  else
    echo "KHÁC so với lúc trước khi đo (xem diff ở trên)" >&2
    exit 1
  fi
  ;;
*)
  echo "dùng: $0 stop | restore" >&2
  exit 1
  ;;
esac
