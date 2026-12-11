# Thanh toán — môi trường staging (VietQR, MoMo)

Cập nhật: 04/12/2026. Chỉ là môi trường thử nghiệm, không có tiền thật. Chưa có code tích hợp trong `apps/`; phần này
chỉ chuẩn bị tài khoản test, biến môi trường và bộ kiểm tra bằng Postman CLI.

Thiết kế màn hình nạp tiền nằm ở Figma, trang "🖥 Giai đoạn 1 — MVP", section "Billing — Ví credit, lưu trữ, giao dịch (MVP)".

## Tổng quan

| Phương thức | Nhà cung cấp staging | Cách xác nhận đã trả tiền | Trạng thái |
| --- | --- | --- | --- |
| VietQR (chuyển khoản ngân hàng) | SePay Test mode | SePay gửi webhook khi có giao dịch khớp nội dung chuyển khoản | Tạo ảnh QR: chạy được. Webhook: cần tài khoản SePay (bạn tự tạo) |
| Ví MoMo | MoMo sandbox (`test-payment.momo.vn`) | MoMo gọi IPN về `ipnUrl`; có API query trạng thái đơn | Bộ kiểm tra đã sẵn sàng, nhưng sandbox trả 403 với thông tin test công khai (xem bên dưới) |

Bộ kiểm tra: [`payments/staging/`](../payments/staging)

```powershell
postman collection run payments/staging/acme-payments-staging.postman_collection.json -e payments/staging/staging.postman_environment.json
```

## VietQR qua SePay Test mode

SePay Test mode là môi trường tách biệt trong dashboard SePay, có tài khoản ngân hàng giả, mô phỏng chuyển khoản và
webhook giống hệt môi trường thật.

**Việc bạn cần làm (cần tài khoản của bạn, Claude không tạo hộ):**

1. Đăng ký / đăng nhập https://my.sepay.vn, bật **Test mode** ở thanh bên (biểu tượng ống nghiệm).
2. Test mode → Tài khoản ngân hàng → Thêm tài khoản → Tạo thủ công (ví dụ MBBank). Ghi số tài khoản vào
   `vietqrAccount` trong file environment (hoặc `SEPAY_TEST_ACCOUNT` trong `.env`).
3. Test mode → API Access → Add API → copy token (chỉ hiện một lần) vào `sepaySandboxToken` / `SEPAY_SANDBOX_TOKEN`.
4. Test mode → Tích hợp Webhook → Thêm webhook:
   - URL: endpoint staging của apps/api khi có (tạm thời dùng webhook.site hoặc SePay CLI `sepay webhook listen`;
     SePay không nhận localhost).
   - Sự kiện: Tiền vào. Định dạng: JSON. Xác thực: HMAC-SHA256 (header `X-SePay-Signature`) hoặc API Key
     (header `Authorization: Apikey <key>`).
   - Bật "Chỉ gửi khi có mã thanh toán" để chỉ nhận giao dịch có mã `ACME…`.
5. Thử: Test mode → Mô phỏng giao dịch (hoặc Mô phỏng tạo mã VietQR → Mô phỏng chuyển khoản), số tiền 100.000,
   nội dung `ACME STG001`. Webhook phải nhận được payload.

**Quy ước cho Acme:**

- Nội dung chuyển khoản: `ACME <mã đơn>` (ví dụ `ACME 8F3K2Q`), khớp với màn "Top up — Pay with VietQR".
- Ảnh QR: `https://vietqr.app/img?acc=<số TK>&bank=<ngân hàng>&amount=<số tiền>&des=ACME%20<mã>&template=compact`.
- Webhook payload (JSON): `gateway, transactionDate, accountNumber, subAccount, code, content, transferType,
  description, transferAmount, referenceCode, accumulated, id`. Giao dịch mô phỏng có `referenceCode` bắt đầu bằng `SB`.
- Endpoint nhận webhook phải trả HTTP 200/201 với `{"success": true}`; nếu không, SePay thử lại tối đa 7 lần.
- API sandbox: `https://userapi-sandbox.sepay.vn` (token test không dùng được ở môi trường thật và ngược lại).
- Giới hạn Test mode: 500 giao dịch mô phỏng/ngày, 50 webhook, 50 token.

## MoMo sandbox

- Base URL: `https://test-payment.momo.vn`. Tạo đơn: `POST /v2/gateway/api/create` với `requestType: captureWallet`
  (trả về `payUrl`, `qrCodeUrl`). Kiểm tra đơn: `POST /v2/gateway/api/query`.
- Chữ ký tạo đơn (HMAC-SHA256 bằng secretKey, đúng thứ tự):
  `accessKey=…&amount=…&extraData=…&ipnUrl=…&orderId=…&orderInfo=…&partnerCode=…&redirectUrl=…&requestId=…&requestType=…`
- Chữ ký query: `accessKey=…&orderId=…&partnerCode=…&requestId=…`
- Thông tin test mẫu công khai trong repo chính thức của MoMo (https://github.com/momo-wallet/payment):
  `partnerCode=MOMO`, `accessKey=F8BBA842ECF85`, `secretKey=K951B6PE1waDMi640xX08PD3vg6EkVlz`. Đã điền sẵn trong
  file environment.
- Ứng dụng MoMo bản test để quét QR / thanh toán thử: https://test-payment.momo.vn/download/

**Kết quả chạy thử (04/12/2026):** request tới `test-payment.momo.vn` trả **HTTP 403** (trang HTML, không phải JSON),
cả tạo đơn lẫn query. Trang tài liệu developers.momo.vn cũng trả 403 với trình duyệt tự động. Nhiều khả năng MoMo chặn
theo IP hoặc thông tin test công khai không còn dùng được; chưa xác nhận được nguyên nhân.

**Việc bạn cần làm:**

1. Đăng ký tài khoản doanh nghiệp MoMo (M4B, https://business.momo.vn) và lấy **thông tin test riêng của Acme**
   (partnerCode, accessKey, secretKey cho môi trường test).
2. Thay 3 giá trị `momoPartnerCode`, `momoAccessKey`, `momoSecretKey` trong file environment (hoặc `.env`), rồi chạy lại
   lệnh Postman ở trên. Kết quả mong đợi: tạo đơn `resultCode = 0`, query đơn chưa trả `resultCode = 1000`.
3. Nếu vẫn 403: thử từ máy/mạng khác (VPS staging), hoặc liên hệ MoMo hỗ trợ tích hợp.

## Biến môi trường

Đã thêm khối "Thanh toán — staging" vào `.env.example`. Giá trị thật (token, secret) chỉ để trong `.env`, không commit.

## Chưa làm (để giai đoạn code)

- Endpoint nhận webhook SePay và IPN MoMo trong apps/api, kiểm tra chữ ký, cộng credit + thưởng nạp lần đầu.
- Đối soát: đơn hết hạn (màn "Payment not completed"), chuyển khoản đến muộn vẫn cộng credit.
- Lên production: tài khoản ngân hàng thật trên SePay Live, thông tin MoMo production sau khi MoMo duyệt.
