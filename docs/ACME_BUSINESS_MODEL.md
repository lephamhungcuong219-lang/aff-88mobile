# Acme — Mô hình kinh doanh

Cập nhật: 04/12/2026 · Bản gốc (có thể chỉnh sửa): https://claude.ai/artifact/11PYSaVsvpi4MYyNJWiSVL

Acme để người dùng tự trả tiền AI bằng key của họ và chỉ thu phí dịch vụ 5.000đ cho mỗi video thành phẩm (hoặc dùng key của Acme với giá cao hơn, không cần cài đặt), cộng phí lưu trữ khi dùng vượt mức miễn phí.

## Các mô hình đã cân nhắc

Năm hướng được so sánh; hướng BYOK + phí theo video được chọn vì không gánh rủi ro chi phí AI và tách hạn mức API theo từng người dùng.

| Mô hình | Cách thu | Điểm mạnh | Điểm yếu | Kết luận |
| --- | --- | --- | --- | --- |
| Bán lại quota Gemini/Apify theo usage | Gộp chi phí AI + lời, thu theo lượng dùng | Người dùng không cần tự lấy key | Acme gánh rủi ro chi phí dao động và run lỗi; mọi người chung một hạn mức API (TTS chỉ ~10 request/phút ở Tier 1) nên dễ nghẽn | Loại |
| Phí cố định mỗi run, Acme trả AI | Một mức giá cho mỗi lần chạy | Dễ hiểu | Chi phí AI mỗi run khác nhau nên lời/lỗ không đoán được; vẫn chung hạn mức API | Loại |
| BYOK + phí cố định mỗi run | Người dùng tự trả AI; Acme thu phí mỗi run | Không rủi ro chi phí AI; hạn mức tách riêng | Một run ra 1–10 video, giá trị mỗi run chênh lệch lớn | Cân nhắc, thay bằng hướng dưới |
| BYOK + phí theo video đầu ra | Người dùng tự trả AI; Acme thu theo số video thành phẩm | Như trên, và giá gắn đúng với giá trị nhận được | Người dùng phải tự tạo tài khoản Apify, Google AI Studio | **Chọn** |
| Chỉ thu phí lưu trữ | Miễn phí chạy, thu tiền lưu video | Rào cản thấp nhất | Không bù được chi phí máy chạy; người dùng tải về rồi xoá là không trả gì | Chỉ là nguồn thu phụ |

## Mô hình được chọn

Người dùng trả chi phí AI trực tiếp cho nhà cung cấp; Acme thu tiền cho quy trình xử lý và cho việc lưu video.

| Khoản | Ai trả cho ai | Cách thu |
| --- | --- | --- |
| Apify (lấy thông tin video) | Người dùng → Apify, qua key riêng | Theo bảng giá của Apify |
| Gemini (lên kế hoạch, viết thoại, đọc thoại) | Người dùng → Google, qua key riêng | Theo bảng giá của Google |
| Phí dịch vụ | Người dùng → Acme | 5.000đ mỗi video thành phẩm, trừ từ credit đã nạp |
| Lưu trữ vượt mức miễn phí | Người dùng → Acme | Mua thêm dung lượng |
| Hạng VIP Pro (mở sau) | Người dùng → Acme | Gói 30 ngày trả trước |

- Khoản thu chính gọi là **phí dịch vụ**: người dùng trả cho một quy trình dựng video đã được đúc kết và tối ưu, không trả cho lượng AI đã dùng.
- Người dùng tự kiểm soát phần chi phí họ có thể kiểm soát (AI); Acme giữ phí của mình ở mức thấp và cố định.

**Vai trò của Acme về bản quyền:** Acme chỉ là hệ thống được thiết kế để hỗ trợ người dùng chỉnh sửa video. Người dùng tự chịu hoàn toàn trách nhiệm về quyền sử dụng và bản quyền của nội dung họ đưa vào, chỉnh sửa và đăng tải; Acme không chịu trách nhiệm pháp lý về bất kỳ vấn đề bản quyền nào phát sinh từ nội dung đó. Người dùng đồng ý điều này trong điều khoản sử dụng và được nhắc lại trước lần chạy đầu tiên.

## Giá và giá trị cho khách hàng

Tổng chi phí của khách khoảng 6.000đ mỗi video, rẻ hơn khoảng 40% so với 10.000đ/video khi làm thủ công.

| Khoản mỗi video | Làm thủ công | Dùng Acme |
| --- | --- | --- |
| Phí dựng / phí dịch vụ | 10.000đ | 5.000đ |
| Gemini (khách tự trả, ước tính) | — | ~1.000đ |
| **Tổng** | **10.000đ** | **~6.000đ** |

**Vì sao 5.000đ thay vì 2.000đ:** vẫn rẻ rõ so với làm thủ công; giảm giá về sau dễ hơn tăng giá; còn đủ biên để thưởng khi nạp gói lớn và cấp credit miễn phí.

**Chi phí vận hành của Acme mỗi video rất nhỏ so với giá bán:**

- Lưu trữ: Google Cloud Storage Standard ở Singapore khoảng $0,020/GB/tháng; một video 4K 15 giây nặng ~12MB, lưu 7 ngày tốn chưa tới 2đ.
- Tải về: khoảng $0,12/GiB ra internet tới châu Á, tức ~3.100đ/GB (giả định 1 USD ≈ 26.000đ); mỗi lần tải một video ~40đ. Đây là khoản lớn hơn lưu trữ.
- Máy xử lý: một run mẫu (2 video) mất ~11 phút, trong đó ~3 phút dùng CPU (ffmpeg, OpenCV) và ~8 phút chờ API. Chi phí máy phụ thuộc gói VPS, cần tính khi chọn hạ tầng.

Nguồn giá: [Cloud Storage pricing](https://cloud.google.com/storage/pricing).

## Quy tắc tính phí

Chỉ tính phí khi một lần chạy hoàn tất mọi bước và có video thành phẩm; số tiền = 5.000đ × số video đầu ra.

| Tình huống | Tính phí? |
| --- | --- |
| Lần chạy lỗi hoặc bị gián đoạn do server | Không |
| Người dùng huỷ trước khi bước AI (Gemini) nào của lần chạy đó xong, chạy bằng key của chính họ, hoặc admin huỷ | Không |
| Người dùng huỷ run dùng key của Acme sau khi có bước AI xong | Phí huỷ 1.500đ × số bước AI đã xong lúc bấm (tối đa 3 bước = 4.500đ); mỗi tuần 2 lần huỷ như vậy được miễn phí (chốt 17/12). Nút "Huỷ lần chạy" hiện trước số tiền sẽ mất |
| Chạy tiếp một lần chạy đang lỗi, lần này hoàn tất | Có, một lần cho cả chuỗi đó |
| Lần chạy đã hoàn tất, người dùng chạy lại từ đầu | Có, tính là lần chạy mới |
| Lần chạy đã hoàn tất, người dùng chạy lại từ một bước bất kỳ | Có, tính là lần chạy mới |
| Lần chạy hoàn tất nhưng người dùng thấy video ra không ưng | Có; chỉ cần chạy thành công là tính phí, không xét chất lượng (chốt 04/12) |

- Người dùng không bị thu phí dịch vụ cho lần chạy lỗi, dù họ đã tốn tiền AI của riêng họ; điều này giữ lòng tin khi dùng key của chính họ.
- Số video đầu ra tự nhiên bị giới hạn bởi độ dài video gốc và luật chống reup của TikTok/Douyin (video gốc ~20 giây chỉ ra được khoảng 2 video 15 giây hoặc 1 video 20 giây), nên thu theo video không khuyến khích đặt số video tối đa một cách vô lý.

## Miễn phí, nạp tiền và lưu trữ

Mỗi tài khoản mới có 200MB lưu trữ miễn phí với hạn 7 ngày mỗi video; mọi khoản thu đi qua ví credit nạp trước.

| Hạng mục | Quy định |
| --- | --- |
| Lưu trữ miễn phí | 200MB, mỗi video tự xoá sau 7 ngày (~16 video 4K 15 giây); 10 video miễn phí tuần đầu cũng tính vào 200MB |
| Credit miễn phí | 50.000đ mỗi tuần (~10 video), reset về mức cố định, không cộng dồn |
| Thanh toán | Nạp trước, chạy sau; luôn cho nạp thêm. Giai đoạn đầu chỉ nhận VietQR và MoMo; thẻ quốc tế (Stripe) để sau |
| Thứ tự trừ tiền | Credit miễn phí trước, credit đã nạp sau; credit đã nạp không hết hạn |
| Nạp credit (MVP) | Nạp tự do từ 20.000đ, có nút chọn nhanh 50k / 100k / 200k / 500k; tặng 20% cho 100.000đ nạp đầu tiên (tối đa 20.000đ). Chưa có Payment package (xem mục 3 bên dưới) |
| Giá mỗi video | Như nhau cho mọi tài khoản, mọi hạng |

- **Hoàn tiền credit chưa dùng:** sẽ có, nhưng chỉ ra mắt khi hệ thống vượt 10.000 người dùng, như một đợt ra mắt gây chú ý; trước đó chưa hỗ trợ.

**Chu kỳ credit theo tuần** khớp với hạn lưu 7 ngày: mỗi tuần credit hồi lại và video cũ được dọn, tạo thói quen quay lại hằng tuần và trông ít "tham" hơn cấp theo tháng.

**Tuần đầu và lựa chọn "key của Acme" (đã đồng ý 03/12):** mục tiêu là người dùng chạy được ngay trong vài giây đầu, không phải cấu hình Apify hay Gemini.

| | Key của Acme | Key của bạn |
| --- | --- | --- |
| Cài đặt | Không cần | Tự lấy key Apify và Gemini |
| Giá mỗi video | 7.000đ (chốt 04/12), đã gồm chi phí AI: Gemini ~1.000đ + Apify ~100đ (~$0,004/run) | 5.000đ, AI tự trả riêng |
| Dùng credit miễn phí 50.000đ/tuần | Được (≈ 7 video/tuần) | Được (≈ 10 video/tuần) |
| Dành cho | Mọi tài khoản, miễn phí hay trả phí | Mọi tài khoản |

- Tuần đầu của mỗi tài khoản (7 ngày tính từ lúc tài khoản được tạo, không phải tuần app ra mắt): 10 video miễn phí bằng key của Acme, không trừ vào credit, cộng với 50.000đ credit miễn phí (tổng khoảng 17–20 video tuần đầu). Giữ nguyên cả hai quyền lợi trong MVP (chốt 04/12).
- Từ tuần thứ hai: dùng credit miễn phí với key của Acme hoặc key riêng; người dùng miễn phí không bị buộc nạp tiền vào Gemini, nên có lý do quay lại hằng tuần.
- Chi phí AI Acme bỏ ra cho mỗi người dùng miễn phí có trần, vì bị giới hạn bởi 50.000đ credit mỗi tuần.

**Trần chi phí key của Acme (chốt 04/12):** chưa biết tuần ra mắt sẽ có bao nhiêu người dùng, và lượng người dùng khó tăng vọt ngay một lần, nên vẫn giữ key của Acme cho mọi tài khoản và đặt trần cho toàn hệ thống thay vì cắt quyền lợi.

- Tháng đầu sau khi app ra mắt: tổng chi phí AI (Gemini + Apify) chạy bằng key của Acme tối đa **500.000đ**, tính chung cho mọi người dùng, gồm cả video miễn phí tuần đầu, video trả bằng credit miễn phí và video trả phí 7.000đ.
- Nâng trần dần theo từng tháng, dựa trên chi phí thực tế và lượng người dùng thu thập được.
- Ước tính để đối chiếu: một tài khoản mới dùng hết quyền lợi tốn khoảng 19.000đ AI tuần đầu (~17 video), sau đó khoảng 33.000đ mỗi tháng nếu dùng hết credit miễn phí bằng key của Acme (~7 video/tuần). Trần 500.000đ tương đương khoảng 450 video, hay khoảng 25 tài khoản mới dùng hết tuần đầu.

**Mua thêm dung lượng:** bán theo gói, mỗi gói cộng thêm dung lượng trong thời hạn của gói (chốt 13/12). Mua nhiều gói thì dung lượng cộng dồn, mỗi gói hết hạn riêng và chỉ trừ đúng dung lượng của gói đó:

| Gói | Dung lượng | Thời hạn | Giá |
| --- | --- | --- | --- |
| Chóng phai | +1GB | 30 ngày | 15.000đ |
| Mặn nồng | +3,5GB | 90 ngày | 39.000đ |
| Gắn bó | +8GB | 180 ngày | 79.000đ |

Hạn lưu video được chốt lúc video làm xong: 30 ngày nếu lúc đó còn ít nhất một gói, 7 ngày nếu không. Mua hay hết gói sau đó không đổi hạn đã chốt. Gói hết hạn mà dung lượng đang dùng vượt mức còn lại: không xoá video vì lý do đó, chỉ chặn tạo video mới cho tới khi người dùng xoá bớt hoặc mua thêm gói.

**File thành phần (chốt 12/12):** mọi thứ của một run ngoài video final và log (video gốc, clip từng cảnh, file tạm, video
trung gian) chỉ được giữ tối đa **7 ngày** sau khi run xong, áp dụng cho mọi tài khoản, kể cả khi có gói dung lượng hay
hạn lưu admin đặt (`KEEP_DAYS_PARTS`). Hết hạn thì tự "Dọn dữ liệu" (mỗi giờ một lần): run vẫn xem và tải video final
được theo hạn lưu của nó, nhưng không chạy tiếp từ giữa được nữa, chỉ chạy lại từ đầu.

## Hạng tài khoản

VIP đến tự động từ mức chi tiêu, không phải mua; chỉ hạng cao nhất (VIP Pro, mở sau) mới bán dưới dạng gói 30 ngày trả trước.

**Giai đoạn MVP (chốt 04/12): chưa có hạng VIP.** Mọi người dùng như nhau và được xử lý như nhau; thiết kế hạng tài khoản bên dưới giữ nguyên, chỉ bật khi đã chứng minh được traffic và nhu cầu người dùng.

- Vì sao để sau: phải sau ít nhất 30 ngày có người trả tiền thì mới có ai đạt ngưỡng VIP; chưa có số liệu thời gian chờ trên máy chủ thật để giữ cam kết ~2 phút; khi còn ít người dùng thì hàng đợi gần như trống nên ưu tiên không đem lại gì, trong khi giữ sẵn suất máy cho VIP làm giảm biên lợi nhuận.
- Trong MVP, công bằng giữa người dùng đến từ việc chia lượt xoay vòng theo từng người ở phần dựng video dùng CPU, không theo mức nạp.
- Điều kiện bật VIP: người dùng thường phải chờ lâu ở giờ cao điểm (ví dụ mức chờ 95% trước bước CPU vượt ~5 phút nhiều ngày liền) **và** đã có người dùng chạm hoặc gần chạm ngưỡng 300.000đ credit trả phí trong 30 ngày.

| Hạng | Cách lên hạng | Ưu tiên xử lý | Hạn lưu video |
| --- | --- | --- | --- |
| Thường | Mặc định | Dùng chung nhóm máy xử lý của user thường | 7 ngày (30 ngày nếu mua dung lượng) |
| VIP | Tự động khi credit trả phí đã tiêu trong 30 ngày gần nhất ≥ 300.000đ | Nhóm suất máy riêng cho VIP, cam kết chờ tối đa ~2 phút | 60 ngày + tặng 1GB |
| VIP Pro (mở sau) | Mua gói 30 ngày trả trước, không tự gia hạn | Mỗi người một suất máy riêng | Dài nhất |
| Enterprise (liên hệ) | Hợp đồng riêng, liên hệ sales | Hạ tầng cấu hình theo mức dùng của khách (máy xử lý riêng, số lần chạy cùng lúc theo hợp đồng) | Theo hợp đồng |

Hiện tại mọi tài khoản chạy tối đa 2 lần cùng lúc; admin đặt được mức riêng cho từng tài khoản (dùng cho VIP / Enterprise khi mở). Chi tiết: docs/ACME_DECISIONS.md, "Giới hạn chạy cùng lúc, VIP và Enterprise".

**Vì sao xếp hạng theo chi tiêu thay vì subscription:**

- Mọi khoản thu đi qua một ví credit; không cần luồng thanh toán định kỳ, vốn khó tự gia hạn với chuyển khoản / ví điện tử.
- Tránh cảm giác "thu hai lần" (đã trả theo video lại trả thêm phí tháng).
- VIP là người dùng nhiều thật; doanh thu 30 ngày của họ bù được phần máy giữ sẵn.
- Tính theo credit đã tiêu (không theo tiền đã nạp) để không giữ VIP bằng một lần nạp lớn.

**Quyền lợi ưu tiên xử lý:** các bước chờ AI chạy song song cho mọi người; ưu tiên chỉ áp dụng ở phần dựng video dùng CPU. Mỗi nhóm có suất máy riêng nên user thường không bao giờ bị chen mất lượt, chỉ chạy chậm hơn; suất VIP đang rảnh thì nhận việc của user thường.

**Giới hạn chạy lại bước Gemini (chưa áp dụng vì chưa có VIP):** mỗi lần chạy một bước Gemini chỉ gọi Gemini 1 lần (mỗi video), lần sau sửa tiếp trên kết quả lần trước; người dùng thường được chạy mỗi bước Gemini tối đa 3 lần cho một link (kể cả các lần app tự chạy lại). VIP đã tiêu đủ nhiều để Acme không lỗ khi họ dùng nhiều request hơn, nên sẽ được nới con số này (xem docs/ACME_DECISIONS.md, "Giới hạn chạy lại các bước gọi Gemini").

**Số VIP mỗi suất máy không cố định.** Mỗi video tốn ~1,5 phút CPU, một VIP ~100 video/tháng chỉ cần ~5 phút CPU mỗi ngày, nên một suất phục vụ được 10–20 VIP. Bắt đầu khoảng 10 VIP mỗi suất và giữ cam kết thời gian chờ; mỗi 10 VIP mang về ít nhất ~3 triệu đồng/tháng, đủ trả thêm một suất máy khi cần. Chỉ thuê thêm máy sau khi số liệu theo dõi cho thấy thời gian chờ vượt cam kết.

## Rủi ro và cách giảm

Rủi ro lớn nhất của BYOK là người dùng bỏ cuộc ở bước tự lấy key.

| Rủi ro | Ảnh hưởng | Cách giảm |
| --- | --- | --- |
| Người dùng phải tự tạo tài khoản Apify, Google AI Studio và gắn thanh toán | Người không rành kỹ thuật bỏ cuộc trước lần chạy đầu | Hướng dẫn từng bước có ảnh và video; tuần đầu chạy bằng key của Acme; lựa chọn "key của Acme" cho mọi người với giá cao hơn; Sales liên hệ người đã đọc hướng dẫn setup |
| Lần chạy lỗi vẫn tốn tiền AI của người dùng | Mất lòng tin | Không thu phí dịch vụ khi lỗi; cho chạy tiếp từ bước lỗi để không tốn lại AI |
| Lạm dụng credit miễn phí bằng nhiều tài khoản | Mất chi phí máy xử lý | Xác minh khi tạo tài khoản; rủi ro thấp vì AI do người dùng tự trả |
| Bản quyền nội dung gốc (video Douyin của người khác) | Trách nhiệm pháp lý | Điều khoản và disclaimer nêu rõ Acme chỉ là công cụ hỗ trợ chỉnh sửa video, không chịu trách nhiệm pháp lý về bản quyền nội dung; người dùng tự chịu trách nhiệm về nội dung họ đưa vào và đăng tải |
| Cách gọi và hạch toán khoản thu | Thuế, hợp đồng | Gọi là "phí dịch vụ"; hỏi kế toán/luật sư trước khi ra mắt |
| Người dùng bấm chạy lại một bước Gemini đang lỗi quá nhiều lần | Usage Gemini (key của Acme) tăng vọt mà không ra video | Mỗi lần chạy bước Gemini = 1 request (mỗi video), lần sau mang theo kết quả lần trước; mỗi bước tối đa 3 lần cho một link, kể cả tự chạy lại (≤ 3 request mỗi video); hết lượt thì buộc chạy lại với cấu hình nhẹ hơn (docs/ACME_DECISIONS.md). VIP sau này được nới con số này |
| Chi phí máy giữ sẵn cho VIP | Biên lợi nhuận giảm khi VIP ít chạy | Bắt đầu ~10 VIP một suất, chỉ thêm máy khi thời gian chờ vượt cam kết; suất rảnh nhận việc của user thường |
| Chi phí tải video ra ngoài | Lớn hơn chi phí lưu trữ | Hạn lưu ngắn ở gói miễn phí; giá dung lượng đã tính cả phần tải về |
| Key của Acme đưa chi phí AI và hạn mức API chung quay lại (điều mà BYOK định tránh), vì mọi tài khoản mới đều chạy trên key của Acme | Chi phí AI của Acme tăng theo số người dùng; nghẽn hạn mức Gemini khi nhiều người chạy cùng lúc | Trần 500.000đ cho tháng đầu, nâng dần; theo dõi chi phí và lỗi hạn mức hằng ngày |

## Quyết định bổ sung và điểm còn mở

Đã chốt thêm (03/12): credit miễn phí 50.000đ mỗi tuần. Giá gói VIP Pro để sau, khi đã chứng minh được nhu cầu.

Đã chốt thêm (04/12): MVP chưa có hạng VIP; mọi người dùng được xử lý như nhau, VIP bật sau khi chứng minh được traffic và nhu cầu (xem mục "Hạng tài khoản").

### Đã chốt cho MVP (04/12)

- Giá key của Acme: 7.000đ/video.
- Giữ key của Acme cho mọi tài khoản; trần chi phí AI bằng key của Acme là 500.000đ trong tháng đầu sau ra mắt, nâng dần.
- "Tuần đầu" là 7 ngày đầu của từng tài khoản, khác với tuần ra mắt app. Giữ cả 10 video miễn phí tuần đầu và 50.000đ credit miễn phí mỗi tuần.
- Tính phí khi lần chạy thành công, không xét video ra đẹp hay xấu.
- Nạp tiền: chỉ nạp tự do (từ 20.000đ, nút chọn nhanh 50k / 100k / 200k / 500k), chưa có Payment package; tặng 20% cho 100.000đ nạp đầu tiên, tối đa 20.000đ, tính dồn qua nhiều lần nạp. Dung lượng: một gói +1GB.
- Thu thập dữ liệu trước; ngưỡng phần trăm để "chứng minh nhu cầu" quyết định sau, dựa trên dữ liệu đã thu.

### Dữ liệu thu thập trong MVP

Chưa đặt ngưỡng, nhưng ghi nhận từ ngày đầu để không mất dữ liệu:

| Nhóm | Dữ liệu |
| --- | --- |
| Kích hoạt | Đăng ký; chạy xong video đầu tiên; thời gian từ đăng ký đến video đầu tiên |
| Key | Dùng key của Acme hay key riêng; mở trang hướng dẫn lấy key; gắn key riêng thành công |
| Thanh toán | Lần nạp đầu tiên; số tiền mỗi lần nạp; chọn nút nhanh nào hay tự nhập số; credit thưởng nạp lần đầu đã cấp; mua gói +1GB |
| Sử dụng | Số video mỗi người mỗi tuần; credit miễn phí đã dùng hết hay chưa; quay lại ở tuần thứ 2, thứ 4 |
| Chi phí | Chi phí AI bằng key của Acme theo ngày (so với trần 500.000đ); số request Gemini mỗi video; lỗi hạn mức Gemini |
| Vận hành | Thời gian chờ trước bước CPU; số run lỗi và mã lỗi; dung lượng lưu trữ mỗi tài khoản |

### Đã duyệt (03/12)

**1. Ngưỡng lên VIP: 300.000đ credit trả phí đã tiêu trong 30 ngày gần nhất.**

- Chỉ tính credit trả phí (gồm cả credit thưởng khi nạp gói), không tính credit miễn phí. Nếu tính cả credit miễn phí, ai dùng hết 50.000đ/tuần cũng đạt ~200.000đ/tháng mà không trả đồng nào.
- 300.000đ ≈ 60 video trả phí; cộng ~40 video miễn phí là ~100 video/tháng (~3 video/ngày): đúng nhóm làm affiliate thường xuyên.
- Xét lại mỗi ngày theo cửa sổ 30 ngày. Rơi xuống dưới ngưỡng thì giữ VIP thêm 7 ngày ân hạn, kèm thông báo còn thiếu bao nhiêu.
- Quyền lợi VIP: ưu tiên xử lý (chờ tối đa ~2 phút ở bước dùng CPU), hạn lưu 60 ngày, tặng 1GB dung lượng trong thời gian là VIP.

**2. Dung lượng mua thêm: bán theo GB, gói 30 ngày, kèm hạn lưu 30 ngày.**

- Giá (chốt 13/12, thay cho giá 04/12): Chóng phai +1GB / 30 ngày 15.000đ, Mặn nồng +3,5GB / 90 ngày 39.000đ, Gắn bó +8GB / 180 ngày 79.000đ. Các gói cộng dồn, mỗi gói hết hạn riêng.
- Hạn lưu chốt theo từng video lúc làm xong (30 ngày khi còn gói, 7 ngày khi không). Gói hết hạn mà dùng vượt dung lượng còn lại: không xoá video, chỉ chặn tạo video mới cho tới khi xoá bớt hoặc mua thêm gói.

**3. Payment package: thưởng tăng dần theo mệnh giá, gói lớn kèm dung lượng.**

| Gói | Trả | Nhận credit | Thưởng | Kèm dung lượng | Giá thực mỗi video |
| --- | --- | --- | --- | --- | --- |
| Nạp tự do | Từ 20.000đ | Bằng số nạp | — | — | 5.000đ |
| Cơ bản | 100.000đ | 100.000đ | — | — | 5.000đ |
| Tiêu chuẩn | 200.000đ | 210.000đ | +5% | — | ~4.760đ |
| Chuyên nghiệp | 500.000đ | 550.000đ | +10% | +1GB / 30 ngày | ~4.550đ |
| Doanh nghiệp | 1.000.000đ | 1.150.000đ | +15% | +5GB / 30 ngày | ~4.350đ |

- Credit đã nạp (kể cả thưởng) không hết hạn; gói 500.000đ đủ để một người lên VIP trong tháng nếu dùng hết.
- **MVP (chốt 04/12): chưa có Payment package**, bảng trên để sau, khi biết người dùng thường nạp bao nhiêu. MVP chỉ có nạp tự do và ưu đãi nạp lần đầu:
  - Nạp tự do: mọi mức từ 20.000đ; giao diện có nút chọn nhanh 50.000đ, 100.000đ, 200.000đ, 500.000đ (chỉ để chọn nhanh, không phải gói) và ô nhập số bất kỳ.
  - Ưu đãi nạp lần đầu: tặng 20% cho **100.000đ nạp đầu tiên** của mỗi tài khoản, tối đa 20.000đ credit thưởng. Tính dồn qua nhiều lần nạp cho tới khi đủ 100.000đ, sau đó không tặng thêm.

  | Ví dụ | Credit thưởng |
  | --- | --- |
  | Nạp 100.000đ một lần | +20.000đ |
  | Nạp 500.000đ một lần | +20.000đ (chỉ tính trên 100.000đ đầu) |
  | Nạp 50.000đ, sau đó nạp thêm 50.000đ | +10.000đ mỗi lần, tổng +20.000đ |
  | Nạp 50.000đ, sau đó nạp 200.000đ | +10.000đ, rồi +10.000đ (phần còn lại của 100.000đ đầu) |

**4. Chống lạm dụng credit miễn phí: xác minh trước khi nhận credit.**

- Đăng nhập bằng Google hoặc xác minh số điện thoại (OTP); mỗi số điện thoại chỉ gắn với một tài khoản nhận credit miễn phí.
- Tận dụng BYOK: cùng một Apify token hoặc Gemini key xuất hiện ở nhiều tài khoản thì chỉ một tài khoản được credit miễn phí (so bằng dấu vân tay của key, không lưu key thô).
- Giới hạn số tài khoản mới theo IP/thiết bị mỗi ngày.

### Còn mở

- [ ] Giá gói VIP Pro (sau khi chứng minh nhu cầu)
- [ ] Bật hạng VIP: sau MVP, khi đã chứng minh được traffic và nhu cầu người dùng
- [ ] Khi chạm trần 500.000đ của key Acme thì xử lý thế nào (ví dụ: tạm dừng key của Acme và yêu cầu gắn key riêng, hoặc xếp hàng sang tháng sau)
- [ ] Điểm hoà vốn: chi phí cố định mỗi tháng (VPS, Supabase, lưu trữ) và số video trả phí cần để hoà vốn
- [ ] Phí cổng thanh toán VietQR/MoMo và ảnh hưởng tới lần nạp nhỏ (từ 20.000đ)
- [ ] Ngưỡng phần trăm "chứng minh nhu cầu" (kích hoạt, gắn key, nạp tiền, quay lại): quyết định sau khi có dữ liệu MVP
- [ ] Cách gọi và hạch toán phí dịch vụ, điều khoản sử dụng (bạn phụ trách)
