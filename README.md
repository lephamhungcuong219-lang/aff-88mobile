# Acme: dựng lại video Douyin thành video ngắn tiếng Việt

Người dùng dán link Douyin. Acme tải video, cắt cảnh, nhờ Gemini lên kế hoạch nhiều video ngắn, che caption tiếng Trung,
viết và đọc lời thoại tiếng Việt, rồi trả về các video hoàn chỉnh kèm phụ đề.

```
Internet ──443──> Caddy ── <APP_HOST> ──> web:3000 (Next.js) ──/api──> api:4000 (NestJS + Python/ffmpeg) ──SSL──> Supabase Postgres (schema media)
                                                                          │
                                                                          ├── ./media -> /data/media   (video của các run, kho video)
                                                                          └── gọi ra ngoài: Apify (thông tin video), Gemini (kế hoạch, lời thoại, giọng đọc)
```

| Thư mục | Nội dung |
|---|---|
| [`apps/api`](apps/api/README.md) | Backend NestJS: tài khoản, ví, hàng đợi run, chạy từng bước xử lý, API cho web |
| [`apps/web`](apps/web/README.md) | Giao diện Next.js cho người dùng và admin |
| `packages/shared` | Kiểu dữ liệu, danh sách bước và tham số form, dùng chung cho api và web |
| `post_process/` | Script Python xử lý video (ffmpeg, OpenCV, Gemini): mô tả ở [docs/PIPELINE.md](docs/PIPELINE.md) |
| `tools/server-bench` | Bài đo chuẩn khi đánh giá máy chủ: [README](tools/server-bench/README.md) |
| `docs/` | Pipeline, quyết định sản phẩm, mô hình kinh doanh, thanh toán staging |
| `payments/staging` | Bộ request Postman để thử thanh toán ở staging ([docs/PAYMENT_STAGING.md](docs/PAYMENT_STAGING.md)) |

Dữ liệu nằm ở hai nơi:
- **Supabase (Postgres, schema `media`)**: tài khoản, ví, giao dịch, run và hàng đợi, key API (mã hoá bằng `APP_SECRET`).
  Không nằm trên VPS.
- **Thư mục `./media` trên VPS**: file của từng run (`media/jobs/`) và kho video gốc đã tải (`media/library/`).

## Chạy local

### Cách nhanh: một lệnh Docker

Chỉ cần Docker. Dựng `api` + `web` giống hệt bản trên VPS, không có Caddy:

```bash
cp .env.example .env            # điền APP_SECRET, DATABASE_URL; giữ STAGING_TOOLS=1; thêm COOKIE_SECURE=0
docker compose up -d --build    # .env KHÔNG có COMPOSE_PROFILES=proxy
```

Mở http://localhost:3000 (API ở http://localhost:4000/api). Xem log: `docker compose logs -f api`.
Tắt: `docker compose down`. File video nằm ở `./media` như khi chạy trên VPS.

- `COOKIE_SECURE=0`: compose mặc định bật cookie chỉ gửi qua HTTPS; chạy `http://localhost` thì tắt đi để đăng nhập ổn định.
- Sửa code thì chạy lại `docker compose up -d --build` (build lại image, mất vài phút). Khi đang sửa code nhiều, dùng cách dưới.

### Cách để sửa code: chạy trực tiếp

Cần Node 24, pnpm, [uv](https://docs.astral.sh/uv/) (Python), ffmpeg trong `PATH`.

```bash
cp .env.example .env            # điền APP_SECRET, DATABASE_URL; giữ STAGING_TOOLS=1
uv sync                         # Python cho post_process (.venv của repo)
pnpm --dir packages/shared install && pnpm --dir packages/shared build
pnpm --dir apps/api install && pnpm --dir apps/api build
pnpm --dir apps/web install && pnpm --dir apps/web build
pnpm --dir apps/api start       # http://localhost:4000/api
pnpm --dir apps/web start       # http://localhost:3001
```

- `STAGING_TOOLS=1`: đăng nhập bằng email (thay Google), OTP hiện trên màn hình (thay SMS), có nút giả lập thanh toán.
- Key Acme (Gemini, Apify) nhập ở `/acmeemca/kratos` (mật khẩu `ADMIN_TOKEN`); key riêng của người dùng nhập ở trang Profile.
- Không chạy local và VPS cùng lúc trên **cùng một database**: hai server tranh nhau giữ hàng đợi, run có thể chạy trên
  máy local và file nằm ở máy local. Dùng database hoặc schema riêng cho local (`DB_SCHEMA`), hoặc đặt `PIPELINE_WORKER=0`.

## Deploy lên VPS (Ubuntu/Debian) bằng Docker

Image: `apps/api/Dockerfile` (API + `post_process` + ffmpeg + OpenCV), `apps/web/Dockerfile` (Next.js standalone).
Cả hai build từ thư mục gốc repo; `docker compose` làm việc này.

### 1. Chuẩn bị máy

- Chọn cỡ máy theo mục [Cỡ máy](#cỡ-máy-và-số-suất-cpu). Tối thiểu 4 vCPU / 8 GB RAM / 80 GB NVMe.
- Trỏ **A record** của domain app (ví dụ `app.example.com`) về IP của VPS. Caddy tự lấy chứng chỉ HTTPS.

```bash
curl -fsSL https://get.docker.com | sh
sudo usermod -aG docker $USER   # đăng xuất / đăng nhập lại
sudo ufw allow OpenSSH && sudo ufw allow 80/tcp && sudo ufw allow 443/tcp && sudo ufw allow 443/udp && sudo ufw enable
sudo timedatectl set-ntp true
```

### 2. Đưa code lên và tạo `.env`

```bash
git clone <repo-url> ~/acme && cd ~/acme
cp .env.example .env && nano .env
```

- `APP_HOST=<domain>`, `COMPOSE_PROFILES=proxy` (bật Caddy).
- `DATABASE_URL` (Supabase → Connect → Session pooler), `APP_SECRET`, `ADMIN_TOKEN`, `SEPAY_WEBHOOK_APIKEY`.
- **Để trống `STAGING_TOOLS`**: bật ở production thì ai cũng đăng nhập dev và giả lập thanh toán được.
- Kênh cảnh báo: `TELEGRAM_BOT_TOKEN` + `TELEGRAM_CHAT_ID`, hoặc `ALERT_WEBHOOK_URL`.
- `PIPELINE_CONCURRENCY`: số suất CPU, xem [Cỡ máy](#cỡ-máy-và-số-suất-cpu). Đổi được sau ở Admin → Hệ thống.
- `APP_SECRET` phải **giống** máy đang chạy (nếu có): key API trong DB được mã hoá bằng nó; đổi thì mọi người phải nhập lại key.

Không cần tự tạo `media/`: service `init-dirs` tạo `media/jobs` và giao cho user của container (uid 1000) mỗi lần
`docker compose up`. Nếu chép `media/` từ máy khác sang, chown một lần: `sudo chown -R 1000:1000 media`.

### 3. Migration và chạy

API tự chạy migration lúc khởi động. Chạy trước để thấy kết quả:

```bash
docker compose build api
docker compose run --rm --no-deps api node apps/api/dist/db/migrate.js --dry-run
docker compose run --rm --no-deps api node apps/api/dist/db/migrate.js
docker compose up -d --build
docker compose ps               # api và web phải "healthy"
docker compose logs -f api caddy
```

Mở `https://<APP_HOST>`. Lần đầu Caddy cần khoảng 30 giây để lấy chứng chỉ.

### 4. Cập nhật code

```bash
git pull && docker compose up -d --build
```

Run đang chạy dừng bước hiện tại và quay về hàng đợi (`stop_grace_period: 60s`); API mới lên chạy tiếp từ chính bước đó.
Người dùng chỉ thấy run đứng yên một lúc.

## Vận hành

### Hàng đợi và suất xử lý

- Hàng đợi nằm trong database. Khởi động lại thì run đang chờ vẫn chờ. Run đang chạy khi server sập được chạy tiếp
  từ bước dở, tối đa `PIPELINE_MAX_AUTO_RESUME` (2) lần; quá số lần đó thì đánh dấu gián đoạn (không trừ tiền) và báo admin.
- Chỉ **một** server chạy run (giữ khoá advisory trong Postgres). Server khác cùng database chỉ phục vụ API; khi server
  đang giữ khoá tắt, server còn lại tự nhận hàng đợi.
- Hàng đợi không giữ CPU cho cả run. Mỗi bước xin suất của tài nguyên nó cần rồi trả ngay khi xong:
  - bước CPU (cắt cảnh, nén, dò caption, ghép video, ghép thoại) dùng **suất CPU** = `PIPELINE_CONCURRENCY`;
  - bước chờ mạng dùng suất riêng, không chiếm CPU: Gemini (`GEMINI_CONCURRENCY`), Apify (`APIFY_CONCURRENCY`),
    tải video (`DOWNLOAD_CONCURRENCY`).
- Suất cấp xoay vòng giữa người dùng: ai đang giữ ít suất hơn hoặc lâu chưa được cấp thì đi trước. Ví dụ 1 suất,
  A gửi 3 task rồi B gửi 1: thứ tự chạy A1 B1 A2 A3. Trong một người, run cũ hơn chạy trước.
- Server nhận tối đa `PIPELINE_MAX_RUNS` run cùng lúc. Người dùng thấy "Chờ CPU · vị trí N" ở bước đang chờ.
  Admin → Hệ thống liệt kê task đang chạy và đang chờ của từng suất, và đổi được số suất ngay (0 = tạm dừng).

### Cỡ máy và số suất CPU

Đo bằng bài đo chuẩn [tools/server-bench](tools/server-bench/README.md) (Hostinger KVM 4: 4 vCPU EPYC, 16 GB):

- CPU là nút thắt duy nhất. Một run tốn khoảng **31 phút-nhân CPU**; mỗi bước CPU chỉ dùng được khoảng **2,5 nhân**.
- Một run chạy một mình mất khoảng 18 phút (12–13 phút bước CPU, khoảng 5 phút chờ Gemini và tải video).
- RAM khoảng 2–2,5 GB mỗi suất CPU đang chạy; ghi đĩa khoảng 0,5 GB mỗi run.
- **Số suất CPU ≈ số nhân ÷ 2,5** (KVM 4 → 2 suất, 7,7 run/giờ). Thêm suất khi CPU đã bận kín không làm nhanh hơn.
- Thêm nhân giúp **nhiều run chạy song song**, không làm một run nhanh hơn. Muốn một run nhanh hơn thì cần nhân nhanh hơn
  (xung nhịp cao, CPU riêng không chia với máy khác).
- Mỗi task được chia `số nhân ÷ số suất CPU` luồng ffmpeg (`FFMPEG_THREADS` để đặt cố định).

Đổi máy, đổi gói hay sửa pipeline có thể ảnh hưởng tốc độ thì chạy lại bài đo chuẩn trước khi mở cho người dùng.

### Theo dõi lỗi

- Admin → Hệ thống liệt kê sự cố: lỗi API 5xx, run lỗi do hệ thống, ổ đĩa sắp đầy, hàng đợi chờ quá
  `ALERT_QUEUE_WAIT_MIN` phút, chạm 80% / 100% trần chi phí key Acme, mất kết nối database. Cùng sự cố gộp làm một;
  cảnh báo gửi lại sau 30 phút nếu còn.
- Telegram: tạo bot bằng @BotFather, nhắn bot một tin, lấy chat id ở `https://api.telegram.org/bot<token>/getUpdates`.
- Theo dõi từ bên ngoài (server chết hẳn thì không tự báo được): UptimeRobot / Better Stack gọi
  `https://<APP_HOST>/api/health` mỗi 1–5 phút. Trả 503 khi mất database.

### Sao lưu

- **Database**: bật backup của Supabase (PITR nếu dùng gói trả phí). Đây là dữ liệu quan trọng nhất (ví, giao dịch).
- **`media/`**: chỉ nằm trên ổ VPS. Bật snapshot / backup của VPS, hoặc `rsync` định kỳ sang nơi khác.
  `media/library/` (kho video gốc) tải lại được; `media/jobs/*/output/final/` (video đã giao người dùng) thì không.
- **`.env`**: giữ một bản ngoài VPS (trình quản lý mật khẩu). Mất `APP_SECRET` thì mọi key API trong DB không giải mã được.

### Chuyển sang máy chủ khác mà không tắt web

Hàng đợi và dữ liệu nằm trong database, nên hai máy chạy song song được. Chỉ phải chép `media/` và chứng chỉ Caddy.

1. Một ngày trước: hạ TTL bản ghi DNS xuống 60 giây (domain qua Cloudflare proxy thì chỉ cần đổi IP origin).
2. Máy mới: cài Docker, chép code, `.env` (cùng `DATABASE_URL`, `APP_SECRET`), thêm `PIPELINE_WORKER=0`.
3. Chép volume `caddy_data` của máy cũ sang (tên đầy đủ xem `docker volume ls`), để Caddy không phải xin chứng chỉ mới lúc đổi DNS.
4. `rsync -a` thư mục `media/` từ máy cũ sang (lần đầu có thể lâu, máy cũ vẫn chạy bình thường).
5. Máy mới: `docker compose up -d --build`. Kiểm tra bằng cách sửa file hosts trên máy mình trỏ domain về IP mới.
6. Đổi DNS sang IP mới. Trong lúc DNS lan, cả hai máy cùng phục vụ trên một database.
7. Máy cũ: `docker compose stop api` (run đang chạy quay về hàng đợi).
8. `rsync` thêm một lần để lấy file mới phát sinh.
9. Máy mới: bỏ `PIPELINE_WORKER=0`, `docker compose up -d api`. Máy mới giữ hàng đợi và chạy tiếp các run.
10. Admin → Hệ thống: đặt số suất CPU cho máy mới. Giữ máy cũ vài ngày rồi mới huỷ.

Từ bước 7 đến bước 9 run đứng yên vài phút; web không tắt lúc nào. Nâng gói ngay trên cùng VPS (ví dụ KVM 4 → KVM 8)
thì không cần các bước này, nhưng máy khởi động lại, web tắt khoảng 5–10 phút; run tự chạy tiếp sau đó.

### Lưu ý

- Dọn file thủ công: chỉ xoá bên trong `media/jobs/`, **đừng xoá cả `media/`** khi container đang chạy: mount `/data/media`
  bị hỏng và mọi run báo lỗi cho tới khi tạo lại thư mục hoặc `docker compose up -d`. Bình thường không cần dọn tay:
  file thành phần được dọn tự động sau vài ngày, video hết hạn lưu được xoá khi `RETENTION_SWEEP=1`.
- Đổi biến trong `.env` thì phải tạo lại container: `docker compose up -d --force-recreate api`.
- Kết nối tới Supabase ở xa chậm: nên chọn VPS gần region của Supabase.

## Test

- API: `cd apps/api && pnpm test` (tự dựng Postgres trong Docker).
- Giao diện: `cd apps/web && node e2e/build.ts && pnpm exec playwright test`.
- Python: `uv run python -m unittest discover -s post_process/tests -t .`

## n8n cũ

Trước khi có `apps/api`, pipeline chạy bằng workflow n8n (`flows/*.json`, image ở `Dockerfile` gốc, `package.json` gốc).
App không còn dùng n8n. Service `n8n` vẫn còn trong `docker-compose.yml` sau profile `n8n` (thêm `n8n` vào
`COMPOSE_PROFILES` và bỏ comment khối `{$N8N_HOST}` trong `Caddyfile` để bật lại), chỉ để mở xem workflow cũ.
