# Bài đo máy chủ chuẩn (server bench)

Bài đo dùng mỗi khi cần đánh giá một máy chủ: máy mới, đổi gói VPS, đổi số suất CPU, hoặc sau khi sửa pipeline
mà có thể ảnh hưởng tốc độ. Chạy **run thật** (Apify, Gemini, ffmpeg thật, không mock), trên chính máy cần đo,
để trả lời:

- Một user dùng một mình thì một run mất bao lâu?
- Cùng lúc nhiều người dùng thì máy làm được bao nhiêu run mỗi giờ, mỗi người phải chờ bao lâu?
- Nên đặt bao nhiêu suất CPU (Admin → Hệ thống)?
- Nút thắt là gì (CPU, RAM, ổ đĩa, mạng, Gemini)?

Giữ nguyên bài đo (10 link trong `links.txt`, 3 user, 2 đợt) để các lần đo so được với nhau.

## Bài đo gồm gì

| Đợt | Lệnh | Run | Mục đích |
|---|---|---|---|
| P0 (tham chiếu) | `./bench.sh p0-single 1 1` | 1 run, 1 user, máy trống | Thời gian một run khi máy vắng; mỗi bước dùng bao nhiêu nhân |
| **P1 (chuẩn)** | `./bench.sh p1-2slots 2` | 10 link, 3 user (A 4, B 3, C 3) tạo cùng lúc, **2 suất CPU** | Công suất và thời gian chờ khi đông người |
| **P2 (chuẩn)** | `./bench.sh p2-1slot 1` | Như P1, **1 suất CPU** | So sánh số suất CPU |

- Trước mỗi đợt kho video được xoá: run nào cũng phải gọi Apify và tải video lại, như người dùng mới.
- Driver chờ tới khi **mọi run kết thúc**, không dừng giữa chừng.
- Máy có nhiều nhân hơn (KVM 8…): chạy thêm một đợt với số suất cao hơn (ví dụ `./bench.sh p3-4slots 4`), và nếu
  CPU chưa bận kín thì tăng số link (`--count` chỉ lấy tối đa 10 link của `links.txt`: thêm link vào cuối file).

**Chi phí thật:** mỗi run gọi Apify 1 lần và Gemini 3 lần bằng key Acme. Cả bài (P0 + P1 + P2) là 21 run.
Kiểm tra credit Gemini (AI Studio, prepaid) và Apify trước khi chạy: hết credit giữa chừng thì run lỗi ở bước Gemini
(`E_QUOTA`); nạp xong dùng `resume.py` để các run đó chạy tiếp, rồi `analyze.py --extra-runs`.

**Thời gian:** trên KVM 4 cả bài mất khoảng 3,5 giờ (P0 18 phút, P1 78 phút, P2 117 phút).

## Các file

| File | Chạy ở | Việc |
|---|---|---|
| `deploy.sh` | máy dev | Đưa bản HEAD lên `/opt/acme-perf` của máy chủ, build và bật `acme-api` với schema DB `perf`, chép key Acme |
| `services.sh` | máy chủ | `stop`: ghi hiện trạng vào `/root/perf-baseline` rồi dừng mọi dịch vụ / container của ứng dụng; `restore`: bật lại đúng như cũ và so sánh |
| `bench.sh` | máy chủ | Một đợt: xoá kho video, ghi thông số máy, tạo run, chờ xong, phân tích |
| `driver.py` | máy chủ | Tạo user giả và run qua API như người dùng thật, chờ tới khi xong |
| `sampler.sh` | máy chủ | Thông số máy mỗi 2 giây (CPU, steal, load, RAM, ổ đĩa, mạng, số ffmpeg) |
| `analyze.py` | máy chủ (hoặc máy dev với `--cached`) | Bảng thời gian từng run, từng bước, thời gian chờ suất, `summary.json` |
| `runs-report.mjs`, `db-tools.mjs` | trong container `acme-api` | Đọc thời gian bước từ DB; chép key, xoá kho video (chỉ schema test, không bao giờ `media`) |
| `resume.py` | máy chủ | Cho run lỗi (do key hết tiền, mạng) chạy tiếp bằng tài khoản user giả của nó |

## Cách chạy

Điều kiện: SSH bằng key vào `root@<ip>`, máy chủ có Docker; `.env` của máy dev có `DATABASE_URL` (Supabase,
Session pooler), `APP_SECRET`, `ADMIN_TOKEN`; trong schema `media` có key Acme Gemini và Apify đang dùng được.
Code phải được **commit** trước (deploy.sh dùng `git archive HEAD`).
deploy.sh từ chối chạy nếu máy chủ đã có container `acme-api` không phải của bài đo (bản chạy thật): bài đo dùng
cùng tên container và cổng 4000, nên không đo được trên máy đang chạy ứng dụng thật mà không đổi tên trước.

```bash
# 1. Máy dev: dựng backend thật trên máy chủ (schema perf, STAGING_TOOLS=1 cho user giả)
tools/server-bench/deploy.sh root@<ip>

# 2. Máy chủ: dừng mọi thứ khác để đo đúng máy trống
ssh root@<ip>
cd /opt/acme-perf/tools/server-bench
./services.sh stop          # acme-api của bài đo được giữ nguyên

# 3. Chạy 3 đợt, lần lượt (mỗi đợt dùng tmux / nohup vì chạy lâu)
nohup ./bench.sh p0-single 1 1 > /root/perf/p0.log 2>&1; tail -40 /root/perf/p0.log
nohup ./bench.sh p1-2slots 2   > /root/perf/p1.log 2>&1; tail -60 /root/perf/p1.log
nohup ./bench.sh p2-1slot 1    > /root/perf/p2.log 2>&1; tail -60 /root/perf/p2.log

# 4. Tắt backend đo, bật lại các dịch vụ như cũ
exit
tools/server-bench/deploy.sh root@<ip> down
ssh root@<ip> /opt/acme-perf/tools/server-bench/services.sh restore
```

Kết quả nằm ở `/root/perf/<ngày>/<đợt>/` trên máy chủ: `summary.json` (số chính), `report.json` (từng bước),
`metrics.csv`, `driver.log`. Tải về để lưu: `scp -r root@<ip>:/root/perf/<ngày> .`

## Đọc kết quả

- `runs_per_hour`: công suất khi máy bận kín. `latency_min`: thời gian từ lúc tạo run tới lúc xong mà mỗi user thấy.
- `wait_med` / `wait_max` của từng bước: thời gian chờ suất trước bước đó. Chờ lâu ở bước CPU, CPU bận ≥ 90% phần
  lớn thời gian → CPU là nút thắt. Chờ ở bước Gemini → nâng `GEMINI_CONCURRENCY` hoặc thêm key.
- P0 "CPU while each step ran": số nhân một bước CPU dùng được. Số suất CPU hợp lý ≈ số nhân ÷ số nhân một bước dùng
  (KVM 4: 4 ÷ ~2,5 → 2 suất).
- `steal_avg` cao (> 10%): máy ảo bị máy khác chung host chiếm CPU, số đo kém tin cậy; đo lại lúc khác.

## Kết quả chuẩn

### Hostinger KVM 4 (AMD EPYC 9355P, 4 vCPU, 16 GB, Kuala Lumpur) — 16/12/2026, bản `7423368`

| | P0: 1 run riêng | P2: 10 run, 1 suất CPU | **P1: 10 run, 2 suất CPU** |
|---|---|---|---|
| Thành công | 1/1 | 10/10 (3 run nhờ chạy tiếp sau khi Gemini hết credit) | **10/10** |
| Cả đợt | 18 phút | 117 phút | **77,5 phút** |
| Run mỗi giờ | 3,4 | 5,1 | **7,7** |
| Mỗi user chờ một run | 18 phút | 78–117 phút | **45–78 phút** (trung vị 62) |
| CPU bận trung bình | 45% | 63% | 89% (≥ 90% trong 73% thời gian) |
| Steal trung bình | 2,2% | 4,7% | 2,4% |
| RAM cao nhất | 3,3 GB | 3,6 GB | 5,5 GB / 16 GB |
| Ổ đĩa ghi | 0,55 GB | 4,8 GB | 4,45 GB |

Thời gian từng bước (trung vị, giây, không tính chờ suất):

| Bước | P0 | P2 (1 suất) | P1 (2 suất) | Nhân CPU dùng (P0) |
|---|---|---|---|---|
| split_video | 354 | 391 | 517 | 2,4 |
| compress_clips | 28 | 29 | 41 | 3,0 |
| remove_captions | 34 | 38 | 50 | 2,2 |
| render_videos | 190 | 190 | 236 | 2,6 |
| compose_videos | 152 | 147 | 195 | 2,7 |
| gemini_reorder + voiceover + tts | 281 | 368 | 371 | ~0 |
| fetch_info + download_media | 28 | 21 | 22 | ~0 |

Kết luận cho KVM 4:
- CPU là nút thắt duy nhất; RAM, ổ đĩa, mạng, Gemini còn dư nhiều.
- Đặt **2 suất CPU**: công suất gấp 1,5 lần 1 suất (mỗi bước chậm đi 30–45% vì hai bước chia CPU, nhưng tổng làm
  được nhiều hơn). 3 suất không có lợi: CPU đã bận kín với 2.
- Khoảng 70% thời gian một run là bước CPU, nên với 2 suất máy chạy song song 2–3 run gần như không phải chờ; công suất
  tối đa khoảng 170–185 run/ngày; muốn người dùng chờ ít thì giữ khoảng 3–4 run/giờ.
- Một run trên máy này chậm gần gấp đôi máy dev (18 so với khoảng 10 phút).

Lỗi tìm ra trong lần đo này (đã sửa sau đó): tải video không tự thử lại khi lỗi DNS tạm thời; Gemini hết credit
(HTTP 402) bị báo `E_BAD_REQUEST`; run chạy tiếp bị xếp cuối hàng chờ suất CPU.

## Lịch sử

| Ngày | Máy | Bản code | Ghi chú |
|---|---|---|---|
| 16/12/2026 | Hostinger KVM 4 | `7423368` | Lần đo đầu, đặt chuẩn bài đo (kết quả ở trên) |
