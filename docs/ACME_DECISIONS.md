# Acme — Quyết định sản phẩm & backlog

Cập nhật: 03/12/2026 · Bản gốc (có thể chỉnh sửa): https://claude.ai/artifact/6LhvDvtimSDgvJd3FoUprx

## Mô hình kinh doanh đã chốt

Người dùng tự trả tiền Apify và Gemini bằng key của họ; Acme chỉ thu phí dịch vụ 5.000đ cho mỗi video đầu ra và phí lưu trữ.

| Khoản | Cách thu |
| --- | --- |
| Apify, Gemini | Người dùng gắn key riêng (BYOK), tự kiểm soát chi phí |
| Phí dịch vụ | 5.000đ / video đầu ra, chỉ khi run thành công (cộng ~1.000đ Gemini người dùng tự trả ≈ 6.000đ, rẻ hơn ~40% so với 10.000đ/video làm thủ công) |
| Lưu trữ | 200MB miễn phí, mỗi video lưu 7 ngày; mua thêm dung lượng bất kỳ lúc nào |

- Tên khoản phí: "phí dịch vụ" (không dùng "phí sở hữu trí tuệ").
- Không lo người dùng đặt tối đa 10 video: luật chống reup của TikTok/Douyin giới hạn số video thực tế theo độ dài video gốc (video ~20s chỉ ra được 2 video 15s hoặc 1 video 20s).

**Tài khoản & thanh toán (đã chốt 03/12):**

- Tài khoản mới: 200MB lưu trữ miễn phí, mỗi video tự xoá sau 7 ngày.
- Credit miễn phí 50.000đ mỗi tuần (~10 video), reset về mức cố định, không cộng dồn.
- Mọi tài khoản trả cùng một giá mỗi video; không có hạng tài khoản trong Payment package.
- Nạp trước, chạy sau. Luôn cho nạp thêm credit và mua thêm dung lượng. Giai đoạn đầu chỉ nhận VietQR và MoMo; thẻ quốc tế qua Stripe để sau. 10 video miễn phí tuần đầu tính vào 200MB lưu trữ miễn phí.
- Payment package: một lần nạp gộp được cả credit chạy và dung lượng lưu trữ.

**Disclaimer bản quyền (đã chốt 03/12):** Acme chỉ là hệ thống được thiết kế để hỗ trợ người dùng chỉnh sửa video. Người dùng tự chịu hoàn toàn trách nhiệm về quyền sử dụng và bản quyền của nội dung họ đưa vào, chỉnh sửa và đăng tải; Acme không chịu trách nhiệm pháp lý về bất kỳ vấn đề bản quyền nào phát sinh từ nội dung đó.

## Quy tắc tính phí

Chỉ tính phí khi run chạy qua hết 11 bước và có video trong output/final; số tiền = 5.000đ × số video đầu ra.

| Tình huống | Tính phí? |
| --- | --- |
| Run lỗi hoặc bị huỷ giữa chừng | Không |
| Chạy tiếp (resume) một run đang lỗi, lần này pass hết | Có, một lần cho chuỗi đó |
| Run đã pass, người dùng chạy lại từ đầu (rerun) | Có, tính là run mới |
| Run đã pass, người dùng chạy lại từ một bước bất kỳ | Có, tính là run mới |

- Server khởi động lại giữa chừng (trạng thái interrupted) được xử lý như run lỗi: không tính phí.

## Việc cần làm trong thiết kế Figma

Trang Docs trở thành hướng dẫn thiết lập thật sự, vì người dùng phải tự lấy key Apify và Gemini trước khi chạy được.

- [ ] Docs: hướng dẫn từng bước tạo tài khoản và lấy Apify API token
- [ ] Docs: hướng dẫn từng bước lấy Gemini API key (Google AI Studio), gồm bật thanh toán và tier
- [ ] Docs: hướng dẫn dán key vào trang Profile của Acme
- [ ] Mỗi bước có chỗ đặt ảnh minh hoạ (screenshot có chú thích)
- [ ] Chỗ đặt video hướng dẫn (video player placeholder)
- [ ] Viết lại First steps theo 4 bước: Paste a link → Adjust settings → Execute → Review and download

**Để sau (chưa thiết kế ở giai đoạn này):** disclaimer bản quyền (Acme chỉ hỗ trợ chỉnh sửa video, không chịu trách nhiệm pháp lý về bản quyền nội dung) khi Execute lần đầu hoặc khi đồng ý điều khoản; hiển thị phí dự kiến trước khi Execute; màn hình Profile (nhập key), Run progress, Results, nạp tiền / Payment package.

## Việc cần sửa trong code (n8n-media)

Chưa sửa gì, và code hiện chưa có bất kỳ cơ chế tính phí nào; đây là danh sách để làm khi bắt đầu phần code. Tiền đề lớn nhất: app hiện chỉ có một profile dùng chung, chưa có tài khoản người dùng.

| Phần | Việc cần làm | Chỗ liên quan |
| --- | --- | --- |
| Tài khoản | Thêm đăng ký / đăng nhập; mỗi tài khoản một profile key riêng | apps/api (profiles), apps/web |
| Tính phí | Ghi nhận phí khi run chuyển sang success: số video × 5.000đ, chỉ một lần cho mỗi chuỗi run lỗi → resume | runs.service.ts, db/migrations.ts |
| Rerun / chạy từ bước bất kỳ | Nếu run gốc đã success thì run mới được tính phí riêng (hiện có trường resumedFrom để biết chuỗi) | runs.service.ts, runs.controller.ts |
| Form chạy mới | Hiện phí dự kiến theo số video tối đa / gợi ý | RunForm.tsx |
| Lịch sử & chi tiết run | Hiện số tiền đã tính cho từng run | RunHistory.tsx, RunView.tsx |
| Lưu trữ | Đưa output/final lên cloud storage; đo dung lượng theo tài khoản; xoá file tạm sau khi run xong | runs/job-files.ts, chức năng Dọn dữ liệu |
| Disclaimer | Lưu thời điểm người dùng đồng ý điều khoản (gồm nội dung Acme không chịu trách nhiệm pháp lý về bản quyền nội dung); chặn Execute nếu chưa đồng ý | apps/api + RunForm.tsx |
| media-viewer | Đã bỏ (04/12/2026): xem / tải / xoá video nằm ở apps/web (Results, Run) và /acmeemca/kratos, có đăng nhập | apps/web, apps/api/admin |

### Kiểm tra cơ chế "xem như run mới" (đọc code 03/12)

Code đã tạo bản ghi run mới cho mọi lần chạy lại, nên phần đếm "run mới" gần như có sẵn; rủi ro nằm ở thư mục dùng chung khi chạy lại từ một bước.

| Thao tác | Code hiện tại | Đã khớp mô hình? |
| --- | --- | --- |
| Chạy lại từ đầu (rerun) | Tạo run mới, id mới, thư mục job mới | Khớp |
| Chạy tiếp từ bước lỗi (resume) | Tạo run mới, ghi resumedFrom = run cũ, dùng chung thư mục job | Khớp; cần phân biệt run gốc lỗi hay đã pass khi tính phí |
| Chạy lại từ một bước sau khi đã pass | Được phép (resume với fromStep); tạo run mới, dùng chung thư mục job | Đếm được là run mới, nhưng ghi đè video final của run đã trả phí |

- Vấn đề 1: resume từ một bước ghi vào cùng output/final của run cũ, nên video người dùng đã trả tiền bị thay thế. Nên cho run mới một thư mục final riêng.
- Vấn đề 2 (cần kiểm tra): nếu run mới ra ít video hơn run cũ (ví dụ 4 → 2), file video_3, video_4 cũ có thể còn lại trong final và bị đếm vào run mới.
- Vấn đề 3: run đã "Dọn dữ liệu" không resume được, chỉ rerun từ đầu (tốn thêm phí Apify/Gemini của người dùng). Cần nói rõ trên giao diện.

## Giới hạn chạy lại các bước gọi Gemini (chốt 04/12)

Rủi ro: người dùng bấm chạy tiếp một bước Gemini đang lỗi nhiều lần liền, usage Gemini (key của Acme hoặc của họ) tăng vọt mà không ra video. Code: `packages/shared/src/retry.ts` (`RETRY_LIMITS`, `AI_OUTPUT_ERRORS`), tự chạy lại ở `PipelineService.execute`, kiểm tra ở `RunsService.resume / rerun / create`, mang kết quả sang lần sau ở `post_process/continuation.py`.

- Bước gọi Gemini: "Plan short videos" (`gemini_reorder`), "Write voiceover" (`gemini_voiceover`), "Record voiceover" (`gemini_tts`, giọng đọc Gemini TTS).
- **Một lần chạy bước = một lần gọi Gemini** (bước viết / đọc lời thoại: một lần cho mỗi video). App đặt `GEMINI_ANSWER_ATTEMPTS=1` nên script không tự hỏi lại trong cùng lần chạy; ô nhập `REORDER_MAX_ATTEMPTS` đã bỏ khỏi form (biến này chỉ còn cho người chạy script bằng tay).
- **Lần chạy sau mang theo kết quả lần trước** (`--continue`), không làm lại từ đầu, miễn là cấu hình và dữ liệu vào không đổi:
  - Plan: gửi lại các lỗi của kế hoạch vừa rồi trong cùng cuộc trò chuyện (`reorder_continue.json`).
  - Viết lời thoại: giữ các video đã đạt, video chưa đạt được sửa tiếp trên câu trả lời của nó (`voiceover_continue.json`); một video sai không chặn các video khác.
  - Đọc lời thoại: giữ các giọng đã làm xong, video lỗi được đọc lại bằng đúng giọng cũ; video quá dài được đọc nhanh hơn ngay ở lần sau (`tts_continue.json`).
  - Run thành công rồi chạy lại từ một bước = làm lại từ đầu.
- Mỗi bước Gemini chạy tối đa **3 lần** (= 3 lần gọi Gemini, mỗi video) trong một **chuỗi chạy tiếp** (run gốc + các lần "Chạy tiếp" / "Chạy lại từ bước này" sau khi lỗi + các lần app tự chạy lại), tính cả lần đầu. Đếm theo cột `run_steps.attempts`.
- **Công tắc "Tự chạy lại khi AI trả lời sai"** (`AI_AUTO_RETRY`, mặc định bật) thay cho ô số `REORDER_MAX_ATTEMPTS`: bật = lỗi do câu trả lời của AI (`E_INVALID_ANSWER`, `E_NO_OUTPUT`, `E_TOO_LONG`) thì app tự chạy lại bước đó ngay tới khi đạt hoặc hết lượt; tắt = bước dừng lại, người dùng xem lỗi rồi tự bấm "Chạy tiếp". Lỗi mạng / key / hạn mức không tự chạy lại theo công tắc này (đã có cơ chế thử lại và đổi key riêng). Đổi công tắc không tính là "cấu hình khác".
- Chỉ chạy tiếp được khi run đã kết thúc mà chưa thành công (lỗi / huỷ / server khởi động lại) và không có lần chạy tiếp nào khác của chuỗi đang chạy. Run **thành công** rồi chạy lại từ một bước bất kỳ = chuỗi mới, đếm lại từ đầu (đã trả phí như một run mới).
- Bước Gemini lỗi mà còn lượt: banner gợi ý chạy tiếp (Gemini sửa tiếp trên kết quả vừa rồi) hoặc chỉnh cấu hình nhẹ hơn; nút hiện số lần còn lại; chi tiết bước ghi số lần app đã tự chạy lại.
- Hết lượt: chuỗi bị khoá (không chạy tiếp / chạy lại cùng cấu hình), hộp thoại buộc về trang chủ; trang chủ điền sẵn link và **cấu hình nhẹ hơn** (`lighterParams`): bớt 1 video và nới đúng quy tắc của bước lỗi (Plan: không bắt dùng hết cảnh, cho đổi chủ đề tới 60%; lời thoại / giọng đọc: lời ngắn hơn 0,4 âm tiết/giây, tăng tốc tới 1,25×). Người dùng vẫn sửa được trước khi chạy.
- **Tiếp tục với các video đạt (salvage, chốt 04/12):** hết lượt mà lần lỗi cuối vẫn có video đạt (script báo dòng `salvage:{"good":N,"total":M}` trên stderr), hộp thoại và đầu trang có nút chính "Tiếp tục với N/M video đạt", nút về trang chủ thành nút phụ. Bấm = run mới (`resume` với `salvage: true`, cột `runs.salvage_step`) chạy lại bước bị khoá với `--salvage`: **không gọi Gemini**, chỉ giữ các video đạt từ kết quả các lần trước (kế hoạch cuối, lời thoại đã duyệt, giọng đã đọc) rồi chạy tiếp các bước sau với cấu hình cũ. Lần salvage không tính vào 3 lượt (`attempts = 0`), chỉ tính phí theo số video thành phẩm. Áp dụng cho cả 3 bước Gemini; cần ít nhất 1 video đạt, không có thì `E_NO_GOOD_VIDEOS`.
- **Chạy lại từ đầu luôn được phép (chốt 17/12):** chuỗi bị khoá chỉ chặn "Chạy tiếp" / "Chạy lại từ bước" của chính chuỗi đó. Chạy lại link từ trang chủ, kể cả với đúng cấu hình cũ, là một chuỗi mới đủ 3 lượt; server không chặn nữa (bỏ `E_RETRY_SAME_CONFIG`). Trang chủ vẫn điền sẵn cấu hình nhẹ hơn làm gợi ý.
- **VIP (chưa có cơ chế):** khi có hạng VIP (đã nạp / tiêu đủ nhiều để không lỗ), nới con số 3 này cho VIP (ví dụ 5 lần). Chỗ sửa: `RETRY_LIMITS` → hàm theo tài khoản (`retryLimitsFor(user)`), dùng ở `RunsRepository.get` và `PipelineService.execute`.
- Còn mở: hạn mức tổng theo ngày cho mỗi tài khoản (người dùng vẫn có thể đổi cấu hình liên tục để chạy tiếp), theo dõi tỉ lệ lỗi `E_INVALID_ANSWER` để chỉnh con số 3.

## Cấp tài khoản & xếp lịch chạy

Cấp VIP tự động theo credit đã tiêu trong 30 ngày gần nhất; VIP Pro (luồng riêng) mở sau dưới dạng gói 30 ngày trả trước. Payment package chỉ là combo nạp (credit + dung lượng), không nâng cấp.

**Giai đoạn MVP (chốt 04/12): chưa làm VIP và hàng đợi ưu tiên.** Mọi người dùng như nhau và được xử lý như nhau. Thiết kế VIP bên dưới giữ nguyên, chỉ triển khai khi đã chứng minh được traffic và nhu cầu người dùng.

- Lý do: phải sau ít nhất 30 ngày có người trả tiền thì mới có ai đạt ngưỡng VIP; VIP cần tài khoản, ví credit và cơ chế tính phí, mà code chưa có; cam kết thời gian chờ ~2 phút chưa có số liệu đo trên máy chủ thật; khi còn ít người dùng thì hàng đợi gần như trống nên ưu tiên không đem lại gì.
- MVP làm phần xếp lịch không phụ thuộc VIP: hai hàng đợi (mạng/API và CPU), chia lượt xoay vòng theo user ở hàng đợi CPU, giới hạn số run cùng lúc của mỗi user ở bước CPU, lưu hàng đợi trong database, ghi số liệu thời gian chờ và mức bận của từng luồng.
- Hàng đợi CPU nhận tham số "nhóm" (MVP chỉ có một nhóm) để sau này thêm nhóm VIP mà không phải viết lại.
- Số luồng CPU lúc đầu khoảng (số nhân ÷ 2), hoặc giới hạn số luồng của mỗi ffmpeg; không đặt bằng số nhân máy vì ffmpeg đã tự chạy nhiều luồng, và cần chừa tài nguyên cho API, database và SSE. Tăng dần theo số liệu đo được.
- [ ] **Điều kiện bật VIP:** số liệu cho thấy user thường phải chờ lâu ở giờ cao điểm (ví dụ mức chờ 95% trước bước CPU vượt ~5 phút nhiều ngày liền) **và** đã có người dùng chạm hoặc gần chạm ngưỡng 300.000đ credit trả phí trong 30 ngày.

### Giới hạn chạy cùng lúc, VIP và Enterprise (15/12)

**Đã làm:**

- Mỗi tài khoản có tối đa **2 lần chạy chưa xong** (đang chờ + đang chạy) cùng lúc. Đổi mặc định bằng `MAX_ACTIVE_RUNS_PER_USER`. Lần thứ 3 bị từ chối với lỗi `E_TOO_MANY_RUNS`, không giữ chỗ credit.
- Mức riêng cho từng tài khoản: cột `users.max_active_runs`, đặt ở admin → Người dùng → "Số lần chạy cùng lúc" (1–50). Để trống thì dùng mặc định. Đây là chỗ cấu hình cho khách VIP / Enterprise khi bật.
- Hàng đợi chung chia lượt công bằng: run của tài khoản đang có ít run chạy nhất được nhận trước, rồi đến run tạo sớm hơn.
- **Xếp lịch theo task (15/12):** suất máy giữ cho từng bước, không giữ cho cả run. Bước CPU (ffmpeg / OpenCV) dùng suất CPU. Bước chờ mạng (Gemini, Apify, tải video) dùng giới hạn riêng của từng dịch vụ và không chiếm CPU. Suất CPU cấp xoay vòng theo người dùng: 1 suất, A gửi 3 task rồi B gửi 1 thì chạy A1 B1 A2 A3. Video HEVC được mã hoá lại ở bước cắt cảnh, không ở bước tải.
- Số task CPU cùng lúc của cả server đổi được ngay ở admin → Hệ thống (0 = tạm dừng). Gợi ý theo máy: min(RAM ÷ 2,5 GB ; số lõi ÷ 4).
- Rate limit cơ bản theo IP: OTP 5 lần / 10 phút, đăng nhập admin 10 lần / 15 phút, tạo run 20 lần / 10 phút, mọi request 600 / phút. Vượt thì trả `E_TOO_MANY_REQUESTS`.

**Kế hoạch mở rộng (chưa làm):**

- **VIP** (theo mục trên): khi bật, tăng `max_active_runs` (ví dụ 3–5) và thêm trọng số / nhóm suất riêng trong bộ xếp lịch task (`apps/api/src/pipeline/fair-slots.ts`, đang xoay vòng đều giữa người dùng).
- **Enterprise: liên hệ riêng, không tự đăng ký.** Mỗi hợp đồng cấu hình hạ tầng theo mức dùng thực của khách: số video mỗi ngày, giờ cao điểm, thời gian chờ cam kết.
  - Đặt `max_active_runs` theo hợp đồng.
  - Thêm máy xử lý riêng cho khách (một server worker với `PIPELINE_WORKER=1`, hoặc nhóm suất máy riêng khi hàng đợi có "nhóm").
  - Có thể dùng key Gemini / Apify riêng của khách để không chung hạn mức với kho key của Acme.
  - Báo giá phải gồm chi phí máy giữ sẵn. Mỗi suất xử lý ~4 lõi + ~2,5 GB RAM (đo trên run 4K), làm được ~40 video/giờ nếu chạy liên tục (~1,5 phút CPU / video).
- Cần làm thêm trước khi bán Enterprise: chia hàng đợi theo nhóm (một server có thể chỉ nhận run của một nhóm), báo cáo mức dùng theo tài khoản, và trang liên hệ / form yêu cầu báo giá.

| | Payment package | Hạng tài khoản (VIP…) |
| --- | --- | --- |
| Mua để làm gì | Nạp credit chạy + dung lượng cùng lúc | Nâng cấp tài khoản |
| Thanh toán | Một lần, nạp trước | VIP: không trả riêng (theo chi tiêu); VIP Pro: gói 30 ngày |
| Quyền lợi | Credit, GB | Ưu tiên xếp lịch, lưu lâu hơn, perk khác |

**Xếp lịch (hướng đã đồng ý):**

- Xen kẽ theo từng bước giữa các run, chỉ đổi lượt ở ranh giới giữa các bước.
- Hai hàng đợi: bước chờ mạng/API (Gemini, Apify, tải video) chạy song song nhiều user; bước dùng CPU (ffmpeg, OpenCV) qua các luồng giới hạn. Run-7: ~72% thời gian là chờ mạng.
- Luồng CPU chia theo cấp: user thường dùng chung một hoặc vài luồng; VIP có nhóm luồng riêng, số VIP mỗi luồng tính theo thời gian chờ (xem bên dưới).
- Hàng đợi lưu trong database để chạy tiếp khi server khởi động lại.

**Đã đồng ý (03/12):**

- VIP: không cố định số người mỗi luồng; cam kết VIP chờ tối đa ~2 phút ở bước CPU, bắt đầu ~10 VIP một luồng (sửa 03/12, thay cho 2–3 VIP một luồng). Gói cao hơn (ví dụ VIP Pro, nếu có): mỗi người một luồng riêng.
- Luồng VIP rảnh thì nhận việc của user thường; khi có việc VIP thì ưu tiên VIP ở bước kế tiếp.
- Mỗi nhóm có luồng riêng nên không cần cơ chế "tuổi chờ"; trong mỗi nhóm chia lượt xoay vòng theo user.
- Mỗi luồng là một suất CPU; số luồng tính theo số nhân máy, giá subscription phải bù được phần máy giữ sẵn cho VIP.

**Cách lên hạng (đã chốt 03/12, thay cho hướng "chỉ subscription mới nâng cấp"):**

| Hạng | Cách lên hạng | Luồng CPU |
| --- | --- | --- |
| Thường | Mặc định | Chung một hoặc vài luồng |
| VIP | Tự động khi credit đã tiêu trong 30 ngày đạt ngưỡng X | Nhóm luồng VIP, ~10 VIP một luồng lúc đầu |
| VIP Pro (mở sau) | Mua gói 30 ngày trả trước, không tự gia hạn | Mỗi người một luồng |

- Tính theo credit đã tiêu, không theo tiền đã nạp, để không giữ VIP bằng cách nạp một lần.
- Ngưỡng X = 300.000đ credit trả phí đã tiêu trong 30 ngày (≈ 60 video), đã chốt 03/12; quyền lợi VIP: lưu 60 ngày + tặng 1GB.

**Việc phải quan sát trước khi quyết định thuê thêm máy:**

- [ ] Đo lại thời gian CPU mỗi video trên máy chủ thật (số ~1,5 phút/video lấy từ run-7 chạy trên máy cá nhân).
- [ ] Thời gian chờ trước bước CPU của VIP và user thường (trung bình và mức 95%), chia theo giờ trong ngày.
- [ ] Mức bận của từng luồng CPU trong giờ cao điểm.
- [ ] Số VIP đang hoạt động và số video mỗi VIP mỗi ngày.
- [ ] Quy tắc thuê thêm: chỉ khi mức chờ 95% của VIP vượt ~2 phút trong giờ cao điểm nhiều ngày liền (ví dụ 3 ngày), hoặc user thường chờ lâu bất thường.

## Key của Acme

Từ khi có tuần đầu miễn phí và lựa chọn "key của Acme", credit miễn phí tốn tiền AI thật của Acme, nên chống lạm dụng phải có ngay từ ngày đầu.

- Tuần đầu của mỗi tài khoản: 10 video miễn phí bằng key của Acme (không trừ credit) + 50.000đ credit miễn phí.
- Lựa chọn "key của Acme" cho mọi tài khoản: không cần cài đặt, giá đề xuất 7.000đ/video, đã gồm chi phí AI.
- [ ] **ƯU TIÊN, làm từ ngày đầu:** xác minh tài khoản bằng số điện thoại (OTP) hoặc đăng nhập Google trước khi nhận 10 video tuần đầu và credit miễn phí.
- [ ] Chốt giá "key của Acme": đề xuất 7.000đ/video (Apify chỉ ~$0,004 mỗi run ≈ 100đ, Gemini ~1.000đ/video).

**Để sau (khi lượng người dùng tăng cao):** xử lý nghẽn hạn mức Gemini khi dùng key của Acme — tăng key/project hay nâng tier, chia project theo mục đích, theo dõi lỗi 429, xin nâng hạn mức. Lưu ý đã tra: hạn mức Gemini tính theo project, không theo key; dùng nhiều project cần kiểm tra điều khoản trước.

**Backlog tính năng sau:**

- [ ] Hoàn tiền credit chưa dùng: ra mắt khi hệ thống vượt 10.000 người dùng, như một đợt ra mắt gây chú ý.
- [ ] Thanh toán bằng thẻ quốc tế (Stripe).

**Backlog chất lượng video:**

- [x] **Các phần của một cảnh quay liền bị xen kẽ trong cùng video (ghi 12/12/2026; đã làm 12/12: bước 1-4 và công tắc
  `REORDER_ONE_BLOCK_PER_SHOT`; bước 5 không cần vì kế hoạch vi phạm không bao giờ được chấp nhận, video vi phạm bị bỏ).**
  - *Vấn đề:* cảnh quay liền dài hơn `SCENE_MAX_S` được chia đều thành nhiều phần (`split_video.py` → `scene_cuts.split_long`),
    mỗi phần là một cảnh riêng, đánh số liền nhau. Gemini (bước `gemini_reorder`) lại chọn nhiều phần của cùng cảnh quay đó
    cho một video và xen cảnh khác vào giữa, kiểu A _ C _ D _ F. Người xem thấy cùng một khung cảnh hiện đi hiện lại,
    như nội dung cũ bị lặp, không mạch lạc và không mới.
  - *Ví dụ (run 28, thư mục `run-27-4119f5`, video gốc 7529440433760947456):* cảnh quay liền 41,2-54,4s (13,2s, tai nghe đặt
    cạnh bàn phím chơi game) được chia thành 9 phần, cảnh 42-50 (~1,46s mỗi phần).
    - Video 5: `61 11 [47] 7 [48] 8 [49] 38 [50] 4 …`. Bốn phần liền nhau 47-50 bị xen bởi 7, 8, 38 (0:02-0:10 của video).
    - Video 4: `5 35 14 74 [42] 39 [43] 40 [44] 58 [45] 57 [46] 15 …`, cùng kiểu xen kẽ.
  - *Nguyên nhân (giả thuyết):* luật "đoạn giống video gốc" (`REORDER_SOURCE_RUN_MAX_S` = 3s) cấm đặt liền nhau các cảnh có
    số liền nhau quá 3s, tức tối đa 2 phần (2 × 1,5s). Muốn dùng nhiều hơn 2 phần, Gemini xen cảnh khác vào để lách luật. Luật
    tránh giật hình (`jump_cuts.json`) chỉ cấm *đặt sát nhau* hai phần không liền nhau, không cấm xen kẽ.
  - *Hướng sửa đề xuất: luật "một cảnh quay liền = một khối" trong `gemini_reorder.py`.*
    1. **Nhận diện nhóm.** Đọc `stats.json` → `scene_detection.long_shots_split` (đã có sẵn trước bước sắp cảnh, cùng chỗ đọc
       `jump_cuts.json`). Mỗi phần tử là một nhóm, ví dụ nhóm 42-50.
    2. **Nói rõ cho Gemini trong prompt.** Thêm một luật kèm danh sách nhóm: "Các scene 42-50 là CÙNG MỘT cảnh quay liền, chia
       nhỏ cho dễ cắt. Trong một video, chỉ được chọn MỘT khối liền, đúng thứ tự (ví dụ 47, 48), không quá
       `REORDER_SOURCE_RUN_MAX_S` giây. Không rải các phần khác của nhóm ra chỗ khác trong video; các phần còn lại để cho video
       khác." Hiện Gemini chỉ thấy các phần như cảnh riêng có mô tả khác nhau, nên không biết chúng là cùng một khung cảnh.
    3. **Kiểm tra kế hoạch.** Trong phần kiểm tra (cạnh luật đoạn giống video gốc và luật giật hình): với mỗi video và mỗi
       nhóm, lấy các vị trí của phần thuộc nhóm; nếu chúng không nằm thành một khối liền thì báo lỗi, ví dụ "Video 5: cảnh quay
       liền 42-50 bị rải ra 4 chỗ (47, 48, 49, 50). Chỉ giữ một khối liền, thay các phần còn lại bằng scene khác cùng chủ
       đề." Gemini sửa lại như các luật khác (cùng cuộc trò chuyện, tính vào lượt chạy lại).
    4. **Không để luật mâu thuẫn với "Use all scenes".** 9 phần × tối đa 2 phần mỗi video cần ít nhất 5 video mới dùng hết;
       run 4 video thì không thể. Đề xuất: với luật dùng hết cảnh, một nhóm được tính là đã dùng khi có ít nhất một phần của
       nó được dùng; các phần còn lại không bắt buộc. Báo cáo vẫn ghi phần nào không dùng.
    5. **Thêm vào `stats.txt` / review.** Ghi trong báo cáo từng video nếu kế hoạch cuối (sau khi hết lượt sửa) vẫn còn nhóm
       bị rải, để người dùng thấy khi xem lại.
  - *Lưu ý:* nên bật bằng công tắc mới (ví dụ `REORDER_ONE_BLOCK_PER_SHOT`, mặc định bật) để so sánh trước / sau. Thử lại trên
    video gốc 7529440433760947456: video 4 và 5 mỗi video chỉ còn một khối 1-2 phần của nhóm 42-50.

## Chi phí AI thật và thu chi (chốt 17/12)

- **Đo thật, không ước tính:** mỗi câu trả lời Gemini (kể cả trả lời sai luật, run lỗi, lần tự chạy lại) ghi số token vào bảng `gemini_usage`, kèm run, bước, lần chạy thứ mấy trong chuỗi, key Acme đã dùng. Chi phí = token × giá của model **tại ngày gọi** × tỉ giá. Không chờ số dư Google cập nhật (trễ nhiều giờ, không tách được từng run).
- **Bảng giá có ngày hiệu lực** (admin → Chi phí & thu chi AI). Mặc định theo trang giá Google ngày 17/12/2026: gemini-3.8-flash $0.75 / $3.75 (token suy nghĩ tính như output), gemini-3.8-flash-tts $0.50 / $9 (âm thanh); **từ 1/1/2027 gấp đôi**. Tỉ giá mặc định 26.000đ/USD, admin sửa được.
- **Google đổi giá:** admin thêm một mốc giá cùng model với ngày hiệu lực. Lần gọi trước ngày đó vẫn tính giá cũ; phần Thu chi báo trước chi phí và lãi mỗi video sau ngày đổi giá; trang Hệ thống tự cảnh báo khi lãi mỗi video key Acme (30 ngày, gồm cả run lỗi) dưới 1.000đ, hoặc sẽ dưới mức đó sau mốc giá sắp tới. Khi đó chỉnh giá bán (`PRICE_ACME_KEYS`), giới hạn token suy nghĩ, hoặc số lần chạy lại.
- **Thu chi theo chuỗi chạy tiếp:** thu = tiền trừ ví của mọi run trong chuỗi; chi = Gemini đo thật của cả chuỗi. Xem được: lãi mỗi video theo loại key, tiền đốt ở chuỗi không ra video, chi phí trung bình của lần chạy 1 / 2 / 3 mỗi bước, chuỗi lỗ nhiều nhất. Key người dùng: Gemini do người dùng trả, chỉ để so sánh.
- **Ai thấy chi phí:** chỉ admin và tài khoản **Dev** (`users.role = 'dev'`, admin cấp ở chi tiết người dùng). Người dùng thường chỉ thấy số tiền bị trừ; API không gửi chi phí AI cho họ.
- **Run đo chi phí:** tài khoản Dev bật "Run đo chi phí (Dev)" trong hộp Cài đặt xử lý: dùng key Acme, không giữ chỗ, không trừ tiền, số liệu tách riêng ở trang admin. Chạy tiếp từ run đo chi phí vẫn là run đo chi phí.
- **Mức suy nghĩ của Gemini (17/12):** bước Nấu các cảnh ghi rõ mức `medium` và thêm danh sách tự kiểm tra vào prompt. Chỉ tài khoản Dev chọn được mức khác (low / medium / high) để kiểm thử; người dùng thường không thấy ô này, gửi lên cũng bị API đưa về medium.
- **Tạm không đề xuất cấu hình (17/12):** bỏ gợi ý cấu hình của người khác ở hộp Cài đặt xử lý và ở trang run lỗi. Run bị khoá vẫn có nút "Chạy lại với tham số khác có tỉ lệ thành công cao hơn" (tự đổi tham số ở đúng bước lỗi, `lighterParams`), không gọi là "cấu hình nhẹ hơn" nữa.

## Ghi chú cho Sales

Người đã vào đọc hướng dẫn setup Apify và Gemini là khách hàng tiềm năng: Sales chủ động liên hệ, không để họ tự bơi rồi hoặc tự làm tiếp, hoặc bỏ cuộc.

- Tín hiệu: tài khoản đã đăng nhập mở trang hướng dẫn lấy key Apify/Gemini, nhưng sau một khoảng (ví dụ 24 giờ) vẫn chưa gắn đủ key.
- Mục tiêu cuộc liên hệ: gỡ vướng ở bước lấy key và bật thanh toán Gemini, giới thiệu Payment package.
- Cần: ghi nhận sự kiện "đã xem hướng dẫn setup" theo tài khoản và báo về cho Sales; nêu trong chính sách quyền riêng tư rằng Acme có thể liên hệ hỗ trợ dựa trên hoạt động trong ứng dụng.

## Chỉ số đo độ hiệu quả của MVP (16/12)

Xem ở admin → Chỉ số MVP. Mọi chỉ số tính theo người đăng ký trong khoảng đã chọn (30 ngày, 90 ngày, từ trước tới nay) và chia theo tuần đăng ký (thứ Hai, giờ Việt Nam). Tài khoản nội bộ hoặc tài khoản thử (admin → Người dùng → chi tiết → "Tài khoản nội bộ") không được tính.

| Chỉ số | Cách tính | Mục tiêu |
|---|---|---|
| Kích hoạt | Người có ít nhất 1 video làm xong trong 7 ngày đầu / người đăng ký đã đủ 7 ngày | trên 50% |
| Quay lại | Người có tạo run trong ngày 8–14 / người đã chạy trong 7 ngày đầu và đã đủ 14 ngày | trên 30% |
| Trả tiền (quan trọng nhất) | Người đã nạp tiền thành công / người đã hết miễn phí. Credit admin cấp tay không tính | 10–15% trở lên |
| Kết quả thật | Ghi chép sau khi gọi điện hoặc nhắn Zalo: lượt xem cao nhất, số đơn, kênh có bị phạt không. Mỗi câu lấy câu trả lời gần nhất của từng người | hỏi 5–10 người |

- "Hết miễn phí" là thời điểm **đầu tiên** người dùng không đủ credit miễn phí cho thêm một video. Có hai trường hợp:
  - bị từ chối tạo run vì thiếu credit;
  - sau khi tính phí một run, đã hết lượt miễn phí tuần đầu và credit miễn phí còn lại ít hơn giá một video.

  Thời điểm này được ghi ở `users.free_exhausted_at`. Với dữ liệu có từ trước, thời điểm được suy ra từ sổ giao dịch: run làm số dư miễn phí xuống dưới giá một video, hoặc run đã phải trừ vào credit đã nạp.
- Credit miễn phí được cấp lại mỗi tuần, nên một người có thể hết miễn phí nhiều lần. Chỉ số này chỉ dùng lần đầu, tức lần đầu người dùng phải quyết định có trả tiền hay không.
- Mẫu dưới 20 người thì trang ghi "Mẫu còn nhỏ": con số dao động mạnh, chưa nên kết luận.
- Danh sách "Nên hỏi trực tiếp" xếp người dùng theo số video đã làm. Trang cũng cho biết họ đã nạp tiền chưa và đã đồng ý cho liên hệ trong form phản hồi chưa.

## Câu hỏi còn mở

- [x] ĐÃ DUYỆT 03/12 — các đề xuất trong tài liệu "Acme — Mô hình kinh doanh": ngưỡng VIP 300.000đ credit trả phí/30 ngày, quyền lợi VIP (lưu 60 ngày + 1GB), giá dung lượng 15.000đ/49.000đ/149.000đ mỗi 30 ngày, 5 mức Payment package, cách chống lạm dụng credit miễn phí
- [ ] Giá gói VIP Pro (để sau, khi đã chứng minh nhu cầu)
- [ ] Bật VIP và hàng đợi ưu tiên: để sau MVP, khi đã chứng minh được traffic và nhu cầu người dùng (xem điều kiện ở mục "Cấp tài khoản & xếp lịch chạy")
- [ ] Cách gọi và hạch toán phí dịch vụ, điều khoản sử dụng (bạn phụ trách)

Đã chốt (03/12): 200MB miễn phí + lưu 7 ngày; nạp trước chạy sau; mọi tài khoản cùng giá; có Payment package gộp credit + dung lượng; VIP theo chi tiêu 30 ngày, VIP Pro là gói 30 ngày trả trước.

Đã chốt (04/12): MVP chưa có VIP; mọi người dùng được xử lý như nhau, VIP bật sau khi chứng minh được traffic và nhu cầu.
