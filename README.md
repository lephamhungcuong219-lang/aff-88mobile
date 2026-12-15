# n8n-media

App Acme (`apps/api`, `apps/web`): xem "Deploy app Acme" bên dưới.

n8n (kèm ffmpeg, bật Execute Command) chạy bằng Docker, dùng Supabase PostgreSQL làm database.
Trên VPS có Caddy làm reverse proxy và tự cấp HTTPS (Let's Encrypt).

```
Internet ──443──> Caddy ─── <N8N_HOST> ──> n8n:5678 ──SSL──> Supabase Postgres (schema n8n)
                                              │
                                              ├── ./n8n_data  -> /home/node/.n8n
                                              └── ./media     -> /data/media   (file cho ffmpeg)
```

Xem, tải và xoá video thành phẩm: trang Results / Run của `apps/web` (người dùng) và `/acmeemca/kratos` (dev).

## Deploy app Acme (api + web) bằng Docker

```
Internet ──443──> Caddy ── <APP_HOST> ──> web:3000 (Next.js) ──/api──> api:4000 (NestJS + Python/ffmpeg) ──SSL──> Supabase (schema media)
                                                                         └── ./media -> /data/media (video của các run)
```

Image: `apps/api/Dockerfile` (API + post_process + ffmpeg + OpenCV), `apps/web/Dockerfile` (Next.js standalone).
Cả hai build từ thư mục gốc repo; `docker compose` làm việc này.

1. VPS: xem phần "Deploy lên VPS" bên dưới (Docker, firewall, A record về IP của VPS).
2. `.env`:
   - `APP_HOST`, `COMPOSE_PROFILES=proxy`
   - `DATABASE_URL`, `APP_SECRET`, `ADMIN_TOKEN`, `SEPAY_WEBHOOK_APIKEY`
   - **để trống `STAGING_TOOLS`** (bật thì ai cũng đăng nhập dev và mô phỏng thanh toán được)
   - kênh cảnh báo: `TELEGRAM_BOT_TOKEN` + `TELEGRAM_CHAT_ID` hoặc `ALERT_WEBHOOK_URL`
   - số task CPU cùng lúc `PIPELINE_CONCURRENCY` (xem "Cỡ máy")
3. Migration (API cũng tự chạy lúc khởi động; chạy trước để thấy kết quả):
   ```bash
   docker compose build api
   docker compose run --rm --no-deps api node apps/api/dist/db/migrate.js --dry-run
   docker compose run --rm --no-deps api node apps/api/dist/db/migrate.js
   ```
4. `docker compose up -d --build` rồi `docker compose ps` (api và web phải `healthy`).
5. Cập nhật code: `git pull && docker compose up -d --build`.
   Run đang chạy được dừng và đưa về hàng đợi (`stop_grace_period: 60s`), server mới chạy tiếp từ bước đang dở.

**Khởi động lại / server sập.** Hàng đợi nằm trong database. Run đang chờ vẫn chờ. Run đang chạy khi server sập được
chạy tiếp từ bước dở, tối đa `PIPELINE_MAX_AUTO_RESUME` (2) lần; quá số lần đó thì đánh dấu gián đoạn (không trừ tiền)
và báo admin. Chỉ một server giữ hàng đợi (khoá trong Postgres); server thứ hai chỉ phục vụ API.

**Xếp lịch theo task.** Hàng đợi không giữ CPU cho cả run. Mỗi bước (task) xin suất của tài nguyên nó cần, rồi trả
ngay khi xong:
- bước CPU (cắt cảnh, nén, dò caption, ghép video, ghép thoại: ffmpeg / OpenCV) dùng suất CPU = `PIPELINE_CONCURRENCY`;
- bước chờ mạng dùng suất riêng của dịch vụ, không chiếm CPU: Gemini (`GEMINI_CONCURRENCY`), Apify
  (`APIFY_CONCURRENCY`), tải video (`DOWNLOAD_CONCURRENCY`). Video HEVC được mã hoá lại ở bước cắt cảnh, nên bước
  tải chỉ chờ mạng.
- Suất cấp xoay vòng giữa người dùng. Ai đang giữ ít suất hơn hoặc lâu chưa được cấp thì đi trước. Ví dụ 1 suất,
  A gửi 3 task rồi B gửi 1: thứ tự chạy A1 B1 A2 A3. Trong một người, run cũ hơn chạy trước.
- Server nhận tối đa `PIPELINE_MAX_RUNS` run cùng lúc. Người dùng thấy "Chờ CPU · vị trí N" ở bước đang chờ. Admin →
  Hệ thống liệt kê task đang chạy và đang chờ của từng suất.
- Suất nằm trong bộ nhớ của server giữ hàng đợi: các bước của một run chạy trên server đó. Chưa chia task CPU cho
  nhiều máy. Vị trí chờ từng bước và bảng suất ở admin chỉ có trên server giữ hàng đợi: nếu chạy thêm server chỉ
  phục vụ API, cho trang web gọi API của server giữ hàng đợi.

**Cỡ máy.** Một task CPU dùng hết số lõi được chia khi mã hoá video và cần ~2,5 GB RAM lúc ghép video 4K. Số task
CPU cùng lúc gợi ý = min(RAM ÷ 2,5 GB ; số lõi ÷ 4), ví dụ 8 lõi / 16 GB → 2. Đổi ngay ở admin → Hệ thống (0 = tạm
dừng). Mỗi task được chia `số lõi ÷ số task CPU cùng lúc` luồng ffmpeg (`FFMPEG_THREADS` để đặt cố định).

**Theo dõi lỗi.**
- Admin → Hệ thống liệt kê sự cố: lỗi API 5xx, run lỗi do hệ thống, ổ đĩa sắp đầy, hàng đợi chờ quá
  `ALERT_QUEUE_WAIT_MIN` phút, chạm 80% / 100% trần chi phí key Acme, mất kết nối database. Cùng sự cố gộp làm một;
  cảnh báo gửi lại sau 30 phút nếu còn.
- Telegram: tạo bot bằng @BotFather, nhắn bot một tin, lấy chat id ở `https://api.telegram.org/bot<token>/getUpdates`.
- Theo dõi từ bên ngoài (server chết hẳn thì không tự báo được): UptimeRobot / Better Stack gọi
  `https://<APP_HOST>/api/health` mỗi 1–5 phút. Trả 503 khi mất database.

**Test.**
- API: `cd apps/api && pnpm test` (tự dựng Postgres trong Docker).
- Giao diện: `cd apps/web && node e2e/build.ts && pnpm exec playwright test`.

n8n cũ vẫn chạy được: thêm `n8n` vào `COMPOSE_PROFILES` và bỏ comment khối `{$N8N_HOST}` trong `Caddyfile`.

## Chạy local (n8n cũ)

```bash
cp .env.example .env   # điền Supabase + encryption key, dùng khối "Local"
COMPOSE_PROFILES=n8n docker compose up -d --build n8n   # n8n nằm trong profile "n8n"
docker compose logs -f n8n
```

Mở http://localhost:5678

## Deploy lên VPS (Ubuntu/Debian)

### 1. Chuẩn bị
- VPS tối thiểu 2 vCPU / 2 GB RAM (ffmpeg cần thêm).
- Trỏ **A record** của domain (ví dụ `n8n.example.com`) về IP của VPS. Caddy tự lấy chứng chỉ.
- Nên chọn VPS ở **cùng region với Supabase** (hiện tại là `eu-west-1`, Ireland) để giảm độ trễ DB.

### 2. Cài Docker và mở firewall
```bash
curl -fsSL https://get.docker.com | sh
sudo usermod -aG docker $USER   # đăng xuất / đăng nhập lại
sudo ufw allow OpenSSH && sudo ufw allow 80/tcp && sudo ufw allow 443/tcp && sudo ufw allow 443/udp && sudo ufw enable
sudo timedatectl set-ntp true
```

### 3. Đưa code lên VPS
```bash
git clone <repo-url> ~/n8n-media    # hoặc scp/rsync thư mục này (không cần node_modules)
cd ~/n8n-media
```
Không cần tự tạo `n8n_data/`, `media/`: mỗi lần `docker compose up`, service `init-dirs` tạo `media/jobs` và
`n8n_data` nếu chưa có và giao cho user `node` (uid 1000) của container, trước khi n8n khởi động.
Nếu `n8n_data/` được copy từ máy khác (có sẵn file bên trong), chown cả thư mục một lần:
`sudo chown -R 1000:1000 n8n_data`.

### 4. Tạo `.env`
```bash
cp .env.example .env && nano .env
```
- `COMPOSE_PROFILES=proxy,n8n` (n8n giờ nằm trong profile `n8n`)
- Điền thông tin Supabase.
- `N8N_ENCRYPTION_KEY` **phải giống** key đang dùng ở local (DB đã mã hoá credentials bằng key đó).
- Dùng khối "VPS": `N8N_HOST`, `N8N_WEBHOOK_URL`, `N8N_EDITOR_BASE_URL` = domain của bạn.

### 5. Chạy
```bash
docker compose up -d --build
docker compose ps
docker compose logs -f n8n caddy
```
Mở `https://<domain>`. Lần đầu Caddy cần ~30 giây để lấy chứng chỉ.

### Cập nhật n8n
Đổi `N8N_VERSION` trong `.env`, rồi:
```bash
docker compose up -d --build
```

## Lưu ý quan trọng

- **Không chạy local và VPS cùng lúc** trên cùng một Supabase DB: cả hai đều là "leader",
  workflow có Schedule/Trigger sẽ chạy hai lần. Tắt local (`docker compose down`) khi VPS đã chạy.
- Local và VPS phải dùng **cùng `N8N_VERSION`** vì n8n tự migrate schema DB khi khởi động.
- Lỗi `timeout exceeded when trying to connect` / `Cannot use a pool after calling end on the pool`:
  do kết nối tới Supabase chậm (~1,7s/kết nối từ VN tới eu-west-1). Đã tăng pool qua các biến
  `DB_POSTGRESDB_*` trong `docker-compose.yml`; có thể chỉnh thêm trong `.env`. Supabase Session
  pooler giới hạn số kết nối, đừng đặt `DB_POSTGRESDB_POOL_SIZE` quá ~10.
- Backup: `n8n_data/` (chứa `config` có encryption key) và `media/`. Workflow/credentials nằm trong Supabase.
- Dọn job cũ: chỉ xoá bên trong `media/jobs/` (`rm -rf media/jobs/*`), **đừng xoá `media/`** khi container đang
  chạy: mount `/data/media` bị hỏng và mọi job báo lỗi cho tới khi tạo lại thư mục hoặc `docker compose up -d`.
