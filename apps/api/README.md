# apps/api

Backend NestJS thay cho n8n: bấm Execute thì chạy lần lượt các bước trong `post_process/`, lưu lịch sử chạy
vào Postgres (schema `media` trên Supabase) và đẩy tiến độ realtime qua SSE.

Danh sách bước và tham số form nằm ở [`packages/shared`](../../packages/shared/src) (dùng chung với giao diện web).

## Chạy local

```bash
pnpm --dir packages/shared install
pnpm --dir apps/api install
pnpm --dir apps/api build
pnpm --dir apps/api start        # http://localhost:4000/api
```

- Đọc `.env` ở thư mục gốc repo (cùng file với docker compose), cần `APP_SECRET` và kết nối DB (xem `.env.example`).
- Key API (Apify token, Gemini API key) nằm trong profile (bảng `profiles`, mã hoá AES-256-GCM bằng `APP_SECRET`), quản lý ở trang `/profile` của web.
  Lần đầu khởi động, `APIFY_TOKEN` / `GEMINI_API_KEY` còn trong `.env` được chuyển vào profile.
- Chạy script bằng Python trong `.venv` của repo (`uv sync`); đổi bằng `PYTHON_BIN`.
- File job ở `<repo>/media/jobs/run-<id>-<6 ký tự ngẫu nhiên>/` (chạy tiếp từ một bước thì dùng lại thư mục của run gốc), log từng bước ở `logs/<runId>-<NN>-<bước>.log` trong thư mục đó.
- Khi khởi động, các bảng được tạo tự động (`src/db/migrations.ts`).

## API

| Method | Đường dẫn | |
|---|---|---|
| GET | `/api/params` | định nghĩa form: tham số, nhóm, giá trị mặc định (từ `.env`) |
| POST | `/api/runs` | `{ sourceUrl, params? }` tạo run và cho vào hàng đợi |
| GET | `/api/runs?status=&limit=&offset=` | lịch sử |
| GET | `/api/runs/:id` | chi tiết: tham số, từng bước, thời gian, lỗi, kết quả |
| GET | `/api/runs/:id/events` | SSE: `snapshot`, rồi `run` / `step` / `log` |
| GET | `/api/events` | SSE: thay đổi trạng thái của mọi run (trang lịch sử) |
| GET | `/api/runs/:id/steps/:key/log` | log đầy đủ của một bước |
| POST | `/api/runs/:id/cancel` | huỷ run đang chờ / đang chạy |
| POST | `/api/runs/:id/resume` | `{ fromStep?, params? }` chạy tiếp từ bước lỗi, dùng lại kết quả các bước trước |
| POST | `/api/runs/:id/rerun` | `{ params? }` chạy lại từ đầu với cùng link |
| GET | `/api/runs/:id/videos` | video trong output/final kèm tiêu đề, lời thoại, cảnh báo (đọc từ stats.txt) |
| GET | `/api/runs/:id/storage` | dung lượng thư mục job, phần sẽ được dọn, các run dùng chung thư mục |
| POST | `/api/runs/:id/clean` | dọn dữ liệu: chỉ giữ output/final và logs; mọi run dùng chung thư mục bị đánh dấu đã dọn (không chạy tiếp từ giữa được nữa) |
| DELETE | `/api/runs/:id` | xoá hẳn: bản ghi run và cả thư mục job (kể cả final); thư mục còn run khác dùng thì chỉ xoá log của run này |
| GET | `/api/videos/lookup?url=` | link là video nào (awemeId), đã có trong kho chưa, thời lượng, cấu hình được người khác chấm cao cho video đó |
| GET | `/api/runs/:id/suggestion` | run lỗi: cấu hình người khác đã chạy cùng video thành công (khác cấu hình của run này), hoặc `null` |
| GET | `/api/profile` | profile hiện tại: key nào đã có (chỉ 4 ký tự cuối) |
| PUT | `/api/profile/keys/:key` | `{ value }` thêm / sửa key (`apifyToken`, `geminiApiKey`) |
| DELETE | `/api/profile/keys/:key` | xoá key |

## Kho video và gợi ý cấu hình (`src/videos/`)

- Video tải về được giữ lâu dài ở `<media>/library/<awemeId>.mp4|.mp3` (không bị dọn theo hạn lưu của run).
  Link dạng `douyin.com/video/<awemeId>` (hoặc `?modal_id=`) mà video đã có trong kho thì bước "Lấy thông tin video" không
  gọi Apify; link khác thì chờ Apify trả awemeId. Có trong kho thì bước "Tải video" chỉ chép file vào `input/` của run.
- Bảng `videos` (một dòng mỗi awemeId) và `runs.aweme_id`: cùng một video, các bộ tham số người dùng đã thử
  (`SUGGEST_PARAM_KEYS`, không tính giọng đọc / nhạc / phụ đề) được chấm điểm từ sao người dùng chấm sau run (bảng
  `feedback`, `ratings.result`), run thành công chưa chấm, và run lỗi ở bước AI vì kế hoạch / lời thoại không đạt
  (`suggestions.ts`). Bộ điểm cao nhất được gợi ý ở hộp thoại Cài đặt xử lý và khi run lỗi vì tham số không hợp video.
- Admin → Kho video: danh sách video, các bộ tham số kèm điểm, xoá file khỏi kho.

## Tiến độ trong một bước

Script ghi một dòng stderr dạng `progress:<đã xong>/<tổng> <mô tả>` thì giao diện hiện thanh tiến độ cho bước đó.
Các dòng stderr khác là log; mã lỗi lấy từ dòng `[script] E_CODE: nội dung` như trong [PIPELINE.md](../../docs/PIPELINE.md).

## Trạng thái

- Run: `queued`, `running`, `success`, `failed`, `cancelled`, `interrupted` (server khởi động lại giữa chừng).
- Bước: `pending`, `running`, `success`, `failed`, `cancelled`, `reused` (lấy kết quả của run trước khi chạy tiếp),
  `skipped` (không chạy vì bước trước lỗi / bị huỷ).
