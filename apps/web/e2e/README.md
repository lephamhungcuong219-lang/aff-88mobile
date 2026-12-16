# Test e2e (Playwright)

Test chạy trên trình duyệt thật (Chromium), với một backend giả có trạng thái (`fake-api.ts`) thay cho `apps/api`:
không cần API, DB, Apify hay Gemini, không tốn credit, và không đụng dữ liệu thật.

## Chạy

```sh
pnpm e2e:build      # build web vào .next-test (cổng 3011). Build lại sau mỗi lần sửa code web
pnpm test:e2e       # chạy mọi test, tự mở `next start` ở cổng 3011 nếu chưa chạy
pnpm e2e:ui         # giao diện Playwright: chọn test, chạy từng bước, xem trình duyệt
pnpm e2e:report     # mở báo cáo lần chạy gần nhất: video, ảnh chụp, trace của từng test
```

Chạy một file / một test: `pnpm test:e2e guide-tour` hoặc `pnpm test:e2e -g "đóng trình duyệt"`.

## Bản ghi thao tác

Mỗi lần chạy ghi lại toàn bộ thao tác của mọi test, kể cả test qua:

- `test-results/<test>/video.webm` và `videos/*.webm`: video trình duyệt (mỗi lần "mở lại trình duyệt" một file)
- `test-results/<test>/trace.zip`: từng bước bấm / gõ, DOM trước sau, request mạng. Xem bằng
  `pnpm exec playwright show-trace <file>` hoặc trong `pnpm e2e:report`
- `playwright-report/`: báo cáo HTML gộp tất cả

Bản ghi chính là các file `*.spec.ts`: chạy lại `pnpm test:e2e` là lặp lại đúng các thao tác đó.
Ghi một quy trình mới bằng tay: `pnpm e2e:record` (Playwright codegen) mở trình duyệt, ghi các thao tác của bạn
thành code, rồi dán vào một file `e2e/*.spec.ts` (dùng `test` / `expect` từ `./support.ts` để có backend giả).

## Xem bằng mắt với backend giả chạy thật

Dùng khi cần đóng / mở lại trình duyệt bằng tay (ví dụ hướng dẫn bắt buộc):

```sh
node e2e/fake-api-server.ts                 # API giả ở cổng 4012 (POST /__fake/reset để về như mới)
pnpm e2e:demo                               # build web vào .next-e2e, gọi API ở cổng 4012
NEXT_DIST_DIR=.next-e2e pnpm exec next start -p 3012
```

Mở http://localhost:3012/runs/101/videos. Các run có sẵn:

| Run | Dữ liệu |
| --- | --- |
| 101 | Video 1 vượt cả hai mức: trùng video gốc 4,25 giây, trùng Video 3 4,10 giây |
| 102 | Chỉ Video 3 vượt mức trùng video gốc (5,50 giây) |
| 103 | Video 1 vượt mức trùng video gốc (3,80 giây) |
| 104 | Không vi phạm |
| 105 | Lỗi ở bước 6 (Nấu các cảnh) |
| 106 | Đang chạy |
| 107 | Video 2 có trong báo cáo nhưng không có file (banner, hướng dẫn 2 bước, form phản hồi mở sẵn, sự cố tự ghi) |
| 108 | Lỗi do người dùng (key Gemini của họ bị từ chối): không có hướng dẫn mời báo lỗi |

Server demo có sẵn vài phản hồi mẫu cho trang admin: http://localhost:3012/acmeemca/kratos#ux (Trải nghiệm người
dùng) và `#feedback` (hộp thư Phản hồi). Run 105 là run lỗi do hệ thống (hướng dẫn báo lỗi 2 bước), run 104 hiện thẻ
chấm sao sau khi bấm phát video.

Đăng nhập OTP: số `0912345678`, mã `123456`.

## Các quy trình có test

| File | Quy trình |
| --- | --- |
| `auth.spec.ts` | Đăng ký phải đồng ý điều khoản; số điện thoại sai; OTP sai / đúng; trang cần đăng nhập; đăng xuất |
| `runs.spec.ts` | Tạo lần chạy (link sai, link đúng, lần chạy đầu phải đồng ý miễn trừ, chưa đăng nhập); Lịch sử và lọc; huỷ; chạy tiếp; xem video |
| `results.spec.ts` | Chuyển video; nút video trùng; cảnh báo chỉ bằng màu đỏ; tab Cài đặt đã dùng; dọn; xoá |
| `guide-tour.spec.ts` | Hướng dẫn bắt buộc: chặn trang; đóng trình duyệt / tab rồi mở lại; tự chuyển tới video vi phạm; run khác cùng cảnh báo; server lỗi khi lưu |
| `feedback-cta.spec.ts` | Phản hồi theo kịch bản: run lỗi hệ thống (hướng dẫn node lỗi → nút báo lỗi, form tự điền bước / mã lỗi, Để sau); run lỗi người dùng (không hướng dẫn); chấm sao nhanh (chỉ sau khi xem, 5 sao một chạm, 1–3 sao hỏi thêm, Để sau); vượt ngưỡng trùng (bước cuối mở form); thiếu file (banner, tự chuyển video, sự cố tự ghi); Acme trả lời; admin (link Trải nghiệm người dùng, playbook 5 kịch bản, lọc hộp thư, trả lời, xử lý sự cố) |
| `feedback.spec.ts` | Video không có file: dấu chấm hỏi, không cảnh báo chữ, không tải được; form phản hồi (sao, vấn đề, lời nhắn, liên hệ, bàn phím); chặn gửi trống / quá dài; server lỗi; video có file mở form từ một dòng |
| `community.spec.ts` | Gợi ý cấu hình từ cộng đồng: link video đã có trên Acme (điền thời lượng gốc, gợi ý, áp dụng, số video ước tính); link mới không gợi ý; run lỗi vì kế hoạch không đạt (gợi ý, về trang chủ điền sẵn); lỗi hệ thống không hỏi gợi ý |
| `billing.spec.ts` | Số dư và giao dịch; nạp tiền (dưới mức tối thiểu, nhận tiền, hết hạn); mua gói lưu trữ; không đủ credit |
| `profile-docs.spec.ts` | Thêm / xoá key API; trang Miễn trừ trách nhiệm |

Chưa có test: phần còn lại của trang admin (`/acmeemca/kratos`, ngoài Phản hồi / Trải nghiệm người dùng), luồng Google thật (chỉ có test trang chuyển hướng và trang lỗi; luồng OAuth có test ở apps/api), nạp qua MoMo, sửa cài đặt xử lý trong panel.
Test này kiểm tra web; phần `apps/api` (lưu `guides_seen`, trừ tiền thật...) cần test riêng với DB.
