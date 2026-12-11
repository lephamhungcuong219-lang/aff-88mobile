# apps/web

Giao diện Next.js cho [apps/api](../api/README.md):

- `/`: form chạy mới (link Douyin + tham số, mặc định lấy từ `.env` của server), có ước lượng số video theo thời lượng video gốc.
  - `/?from=<id>`: điền sẵn link và tham số của một run cũ.
  - `/?from=<id>&resume=<bước>`: chạy tiếp run đó từ bước này với tham số đã chỉnh.
- `/runs`: lịch sử chạy, lọc theo trạng thái, cập nhật realtime.
- `/runs/<id>`: các bước dạng canvas như n8n (trạng thái, thời gian, tiến độ), log realtime của từng bước, lỗi + gợi ý xử lý,
  video kết quả, tham số đã dùng; huỷ / chạy tiếp từ bước lỗi / chạy lại / xoá.

Trình duyệt chỉ gọi `/api/*` của web; Next chuyển tiếp sang backend ở `API_URL` (mặc định `http://localhost:4000`).

```bash
pnpm --dir apps/web install
pnpm --dir apps/web build
pnpm --dir apps/web start     # http://localhost:3001 (cần apps/api đang chạy)
pnpm --dir apps/web dev       # chế độ dev
```
