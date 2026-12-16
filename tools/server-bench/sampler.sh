#!/bin/bash
# Ghi thông số máy vào <dir>/metrics.csv mỗi 2 giây và docker stats vào <dir>/docker.csv mỗi 10 giây.
# Dừng: xoá <dir>/sampling (bench.sh làm việc này khi đợt chạy xong).
#   ./sampler.sh /root/perf/p1-2slots &
set -u
out=$1
mkdir -p "$out"
touch "$out/sampling"
nproc > "$out/cores"
disk=$(lsblk -dno NAME,TYPE | awk '$2=="disk"{print $1; exit}')
nic=$(ip route show default | awk '{print $5; exit}')
echo "ts,user,nice,system,idle,iowait,irq,softirq,steal,load1,mem_total_kb,mem_avail_kb,disk_rd_sect,disk_wr_sect,net_rx,net_tx,ffmpeg,post_process" > "$out/metrics.csv"
echo "ts,name,cpu,mem" > "$out/docker.csv"
i=0
while [ -f "$out/sampling" ]; do
  read -r _ u n s id io irq sirq st _ < /proc/stat
  l1=$(cut -d" " -f1 /proc/loadavg)
  mt=$(awk '/MemTotal/{print $2}' /proc/meminfo)
  ma=$(awk '/MemAvailable/{print $2}' /proc/meminfo)
  read -r rd wr < <(awk -v d="$disk" '$3==d{print $6, $10}' /proc/diskstats)
  read -r rx tx < <(awk -v n="$nic:" '$1==n{print $2, $10}' /proc/net/dev)
  ff=$(pgrep -c -x ffmpeg)
  py=$(pgrep -c -f "post_process\.")
  echo "$(date +%s),$u,$n,$s,$id,$io,$irq,$sirq,$st,$l1,$mt,$ma,$rd,$wr,$rx,$tx,$ff,$py" >> "$out/metrics.csv"
  if [ $((i % 5)) -eq 0 ]; then
    docker stats --no-stream --format "{{.Name}},{{.CPUPerc}},{{.MemUsage}}" | sed "s/^/$(date +%s),/" >> "$out/docker.csv"
  fi
  i=$((i + 1))
  sleep 2
done
