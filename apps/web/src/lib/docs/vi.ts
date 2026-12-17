import type { DocPage } from "./types";

export const docsVi: DocPage[] = [
  {
    slug: "introduction",
    group: "overview",
    nav: "Giới thiệu",
    title: "Giới thiệu",
    lead: "Điểm bắt đầu để hiểu cách Acme biến một link video thành nhiều video ngắn sẵn sàng để đăng.",
    video: { label: "Xem: Acme trong 2 phút", length: "2:00" },
    sections: [
      {
        id: "what",
        eyebrow: "TỔNG QUAN",
        title: "Acme làm gì",
        blocks: [
          {
            kind: "p",
            text: "Acme lấy một video Douyin công khai, tách thành các cảnh, rồi dùng AI dựng lại thành nhiều video ngắn — mỗi video một góc nội dung riêng, có lời thoại tiếng Việt và phụ đề.",
          },
        ],
      },
      {
        id: "first-steps",
        eyebrow: "BẮT ĐẦU",
        title: "Những bước đầu tiên",
        blocks: [
          {
            kind: "note",
            title: "Trước khi bắt đầu",
            text: "Tuần đầu do Acme lo: 10 video đầu tiên chạy bằng key của Acme, bạn chỉ cần một link video Douyin công khai. Sau đó, kết nối key Apify và Gemini của bạn để giữ mức giá thấp nhất.",
          },
          {
            kind: "steps",
            items: [
              { title: "Dán link", text: "Dán đầy đủ URL video Douyin công khai vào ô nhập ở trang chủ.", shot: "Ảnh chụp: ô nhập link ở trang chủ" },
              {
                title: "Chỉnh cài đặt (không bắt buộc)",
                text: "Mở Cài đặt xử lý để chọn số video, độ dài mỗi video và giọng đọc. Mặc định phù hợp với hầu hết video.",
                shot: "Ảnh chụp: bảng Cài đặt xử lý",
              },
              { title: "Chạy", text: "Bấm → hoặc Chạy. Acme tự chạy mọi bước; một lần chạy thường mất vài phút." },
              {
                title: "Xem lại và tải về",
                text: "Xem từng video và kiểm tra tiêu đề, lời thoại do AI viết trước khi đăng.",
                shot: "Ảnh chụp: video thành phẩm sẵn sàng tải về",
              },
            ],
          },
        ],
      },
      {
        id: "responsibility",
        eyebrow: "CẦN BIẾT",
        title: "Trách nhiệm nội dung",
        blocks: [
          {
            kind: "note",
            title: "Bạn chịu trách nhiệm về nội dung mình sử dụng",
            text: "Acme là công cụ hỗ trợ chỉnh sửa video. Bạn hoàn toàn chịu trách nhiệm về quyền sử dụng nội dung bạn đưa vào, chỉnh sửa và đăng tải. Acme không chịu trách nhiệm pháp lý về bất kỳ vấn đề bản quyền nào phát sinh từ nội dung đó.",
          },
        ],
      },
      {
        id: "next",
        title: "Bước tiếp theo",
        blocks: [
          { kind: "p", text: "Mới dùng? Phần Bắt đầu nhanh hướng dẫn lần chạy đầu tiên. Muốn tiếp tục sau tuần đầu? Thiết lập key của bạn." },
          {
            kind: "links",
            items: [
              { label: "Bắt đầu nhanh", href: "/docs/quick-start", primary: true },
              { label: "Thiết lập key", href: "/docs/apify-token" },
            ],
          },
        ],
      },
    ],
  },
  {
    slug: "quick-start",
    group: "overview",
    nav: "Bắt đầu nhanh",
    title: "Bắt đầu nhanh",
    lead: "Làm những video ngắn đầu tiên trong vài phút — tuần đầu không cần thiết lập gì.",
    video: { label: "Xem: lần chạy đầu tiên", length: "1:30" },
    help: true,
    sections: [
      {
        id: "first-week",
        eyebrow: "MIỄN PHÍ KHI BẮT ĐẦU",
        title: "Tuần đầu của bạn",
        blocks: [
          {
            kind: "p",
            text: "Mỗi tài khoản mới có 10 video miễn phí chạy bằng key của Acme, cộng 50,000đ credit miễn phí mỗi tuần. Xác minh tài khoản bằng Google hoặc số điện thoại để nhận.",
          },
        ],
      },
      {
        id: "first-videos",
        eyebrow: "TỪNG BƯỚC",
        title: "Làm những video đầu tiên",
        blocks: [
          {
            kind: "steps",
            items: [
              {
                title: "Đăng nhập và xác minh",
                text: "Đăng nhập bằng Google hoặc xác minh số điện thoại. Việc này mở khoá video miễn phí và credit hằng tuần.",
                shot: "Ảnh chụp: đăng nhập và xác minh",
              },
              {
                title: "Dán link Douyin",
                text: "Dán đầy đủ URL video Douyin công khai vào ô ở trang chủ rồi nhấn Enter.",
                shot: "Ảnh chụp: dán link ở trang chủ",
              },
              {
                title: "Xem hướng dẫn làm quen",
                text: "Lần đầu vào trang chủ, Acme dẫn bạn qua từng phần: ô dán link, cài đặt xử lý (số video, thời lượng, giọng đọc, nâng cao), chọn key của Acme hay key của bạn, và cách tính phí. Bỏ qua được bất cứ lúc nào; xem lại bằng nút \"Xem lại hướng dẫn\" cạnh nút Cài đặt xử lý.",
              },
              {
                title: "Chờ lần chạy",
                text: "Theo dõi từng bước khi chạy. Bạn chỉ bị trừ phí khi lần chạy hoàn tất — chạy lỗi thì miễn phí. Muốn dừng thì bấm \"Huỷ lần chạy\": huỷ trước khi bước AI nào xong thì không mất gì; với key của Acme, huỷ sau khi đã có bước AI xong thì mất 1,500đ mỗi bước AI đã xong, trừ 2 lần huỷ miễn phí mỗi tuần. Nút Huỷ luôn ghi trước số tiền sẽ mất.",
              },
              {
                title: "Tải video về",
                text: "Gói miễn phí lưu video 7 ngày, nên hãy tải về những video bạn muốn giữ.",
                shot: "Ảnh chụp: tải video thành phẩm",
              },
            ],
          },
        ],
      },
      {
        id: "after",
        eyebrow: "TIẾP THEO",
        title: "Sau tuần đầu",
        blocks: [
          {
            kind: "p",
            text: "Tiếp tục làm video bằng credit miễn phí hằng tuần, hoặc kết nối key Apify và Gemini của bạn để chỉ trả phí dịch vụ 5,000đ cho mỗi video thành phẩm.",
          },
          {
            kind: "links",
            items: [
              { label: "Thiết lập key", href: "/docs/apify-token", primary: true },
              { label: "Credit & bảng giá", href: "/docs/credits-and-pricing" },
            ],
          },
        ],
      },
    ],
  },
  {
    slug: "apify-token",
    group: "setup",
    nav: "Lấy Apify token",
    title: "Lấy Apify token",
    lead: "Acme dùng Apify để đọc thông tin video Douyin bạn gửi. Mỗi lần chạy chỉ tốn một phần nhỏ của một cent (khoảng $0.004).",
    video: { label: "Xem: tạo Apify token", length: "1:00" },
    help: true,
    sections: [
      {
        id: "why",
        eyebrow: "VÌ SAO CẦN APIFY",
        title: "Vì sao Acme cần Apify",
        toc: "Vì sao cần Apify",
        blocks: [
          {
            kind: "p",
            text: "Trước khi dựng video, Acme cần file video, nhạc nền và vài thông tin như độ dài. Apify lấy những thứ này cho bạn mỗi lần bạn chạy một link.",
          },
        ],
      },
      {
        id: "create",
        eyebrow: "TỪNG BƯỚC",
        title: "Tạo token",
        blocks: [
          {
            kind: "steps",
            items: [
              { title: "Tạo tài khoản Apify", text: "Đăng ký tại console.apify.com bằng email hoặc tài khoản Google.", shot: "Ảnh chụp: trang đăng ký Apify" },
              {
                title: "Mở API & Integrations",
                text: "Trong Apify Console, vào Settings → API & Integrations.",
                shot: "Ảnh chụp: Settings → API & Integrations trong Apify Console",
              },
              {
                title: "Tạo token mới",
                text: "Ở mục Personal API tokens, chọn Create a new token. Đặt mô tả, ví dụ “Acme”, rồi chọn Create.",
                shot: "Ảnh chụp: hộp thoại Create a new token",
              },
              {
                title: "Sao chép token ngay",
                text: "Apify chỉ hiện token một lần, ngay sau khi tạo. Sao chép và cất ở nơi an toàn cho tới khi thêm vào Acme.",
                shot: "Ảnh chụp: token mới với nút sao chép",
              },
            ],
          },
        ],
      },
      {
        id: "safe",
        eyebrow: "BẢO MẬT",
        title: "Giữ an toàn",
        blocks: [
          {
            kind: "note",
            title: "Giữ token như mật khẩu",
            text: "Đừng chia sẻ token trong tin nhắn, email hay ảnh chụp màn hình. Nếu nghi bị lộ, hãy đổi token trong Apify Console và dán token mới vào Acme.",
          },
        ],
      },
      {
        id: "next",
        title: "Bước tiếp theo",
        blocks: [
          { kind: "p", text: "Đã có Apify token? Tiếp theo, lấy Gemini API key." },
          { kind: "links", items: [{ label: "Tiếp: Lấy Gemini API key", href: "/docs/gemini-api-key", primary: true }] },
        ],
      },
    ],
  },
  {
    slug: "gemini-api-key",
    group: "setup",
    nav: "Lấy Gemini API key",
    title: "Lấy Gemini API key",
    lead: "Acme dùng Gemini của Google để lên kế hoạch video, viết lời thoại và đọc lời thoại. Bạn trả trực tiếp cho Google theo mức dùng — khoảng 1,000đ mỗi video.",
    video: { label: "Xem: tạo Gemini API key", length: "2:00" },
    help: true,
    sections: [
      {
        id: "create",
        eyebrow: "TỪNG BƯỚC",
        title: "Tạo key",
        blocks: [
          {
            kind: "steps",
            items: [
              {
                title: "Mở Google AI Studio",
                text: "Vào aistudio.google.com và đăng nhập bằng tài khoản Google. Chấp nhận Điều khoản dịch vụ — người dùng mới được tạo sẵn một project mặc định.",
                shot: "Ảnh chụp: trang chủ Google AI Studio",
              },
              { title: "Mở trang API Keys", text: "Từ Dashboard ở thanh bên trái, mở API Keys.", shot: "Ảnh chụp: trang API Keys trong AI Studio" },
              {
                title: "Tạo API key",
                text: "Chọn Create API key cho project của bạn, rồi sao chép key mới.",
                shot: "Ảnh chụp: API key mới với nút sao chép",
              },
            ],
          },
        ],
      },
      {
        id: "billing",
        eyebrow: "THANH TOÁN",
        title: "Bật thanh toán",
        blocks: [
          {
            kind: "p",
            text: "Chạy video cần nhiều hơn giới hạn miễn phí của Gemini. Bật thanh toán trong AI Studio để chuyển project lên Tier 1 — thường có hiệu lực ngay.",
          },
          {
            kind: "steps",
            items: [
              { title: "Bật thanh toán trong AI Studio", text: "Liên kết một tài khoản thanh toán đang hoạt động với project từ AI Studio.", shot: "Ảnh chụp: bật thanh toán trong AI Studio" },
              { title: "Thêm cảnh báo ngân sách", text: "Trong Google Cloud console, thêm cảnh báo thanh toán để được báo khi mức dùng hoặc chi phí tăng bất thường." },
            ],
          },
        ],
      },
      {
        id: "safe",
        eyebrow: "BẢO MẬT",
        title: "Giữ an toàn",
        blocks: [
          {
            kind: "note",
            title: "Giữ key như mật khẩu",
            text: "Đừng chia sẻ Gemini API key trong tin nhắn, email hay ảnh chụp màn hình. Nếu nghi bị lộ, hãy xoá key trong AI Studio, tạo key mới và dán vào Acme.",
          },
        ],
      },
      {
        id: "next",
        title: "Bước tiếp theo",
        blocks: [
          { kind: "p", text: "Giờ bạn đã có cả hai key. Tiếp theo, kết nối chúng với Acme." },
          { kind: "links", items: [{ label: "Tiếp: Kết nối key", href: "/docs/connect-keys", primary: true }] },
        ],
      },
    ],
  },
  {
    slug: "connect-keys",
    group: "setup",
    nav: "Kết nối key",
    title: "Kết nối key",
    lead: "Dán Apify token và Gemini API key vào Acme một lần — mọi lần chạy sau đó dùng key của bạn.",
    help: true,
    sections: [
      {
        id: "add",
        eyebrow: "TỪNG BƯỚC",
        title: "Thêm key",
        blocks: [
          {
            kind: "steps",
            items: [
              {
                title: "Mở hồ sơ",
                text: "Bấm vào ảnh đại diện ở góc trên bên phải và chọn Hồ sơ của bạn.",
                shot: "Ảnh chụp: menu tài khoản, mục Hồ sơ của bạn",
              },
              {
                title: "Dán key",
                text: "Dán Apify token và Gemini API key vào từng ô rồi lưu. Acme mã hoá key và chỉ hiện 4 ký tự cuối.",
                shot: "Ảnh chụp: mục API key trong hồ sơ",
              },
              { title: "Chạy thử một video", text: "Quay về trang chủ và chạy một video ngắn để kiểm tra mọi thứ hoạt động." },
            ],
          },
        ],
      },
      {
        id: "changes",
        eyebrow: "THANH TOÁN",
        title: "Điều gì thay đổi sau khi kết nối",
        toc: "Điều gì thay đổi",
        blocks: [
          {
            kind: "note",
            title: "Bạn chỉ trả Acme phí dịch vụ",
            text: "Khi dùng key của bạn, bạn trả trực tiếp cho Apify và Google theo mức dùng, còn Acme chỉ thu phí dịch vụ 5,000đ cho mỗi video thành phẩm. Chạy lỗi thì miễn phí.",
          },
        ],
      },
      {
        id: "next",
        title: "Bước tiếp theo",
        blocks: [
          { kind: "p", text: "Xem cách tính credit, credit miễn phí hằng tuần và các mức nạp." },
          {
            kind: "links",
            items: [
              { label: "Credit & bảng giá", href: "/docs/credits-and-pricing", primary: true },
              { label: "Về trang chủ", href: "/" },
            ],
          },
        ],
      },
    ],
  },
  {
    slug: "process-settings",
    group: "using",
    nav: "Cài đặt xử lý",
    title: "Cài đặt xử lý",
    lead: "Chọn số video Acme làm, độ dài và giọng đọc. Mặc định phù hợp với hầu hết video.",
    help: true,
    sections: [
      {
        id: "basic",
        eyebrow: "01",
        title: "Cơ bản",
        blocks: [
          {
            kind: "table",
            cols: 2,
            rows: [
              ["Số video tối đa", "Làm nhiều nhất bao nhiêu video. 0 để Acme tự quyết theo độ dài video gốc."],
              ["Số video tối thiểu", "Acme thử lại nếu kế hoạch có ít video hơn số này."],
              ["Độ dài mục tiêu", "Độ dài mỗi video, tính bằng giây. 0 để tắt mục tiêu và chỉ dùng Tối thiểu / Tối đa."],
              ["Dùng mọi cảnh", "Mỗi cảnh của video gốc được dùng ít nhất trong một video."],
            ],
          },
        ],
      },
      {
        id: "voice",
        eyebrow: "02",
        title: "Lời thoại",
        blocks: [
          {
            kind: "p",
            text: "Chọn một hoặc nhiều giọng — các video lần lượt dùng từng giọng. Giọng vùng miền đổi cách đọc tiếng Việt, Tốc độ đọc chỉnh nhịp đọc, và Tăng tốc tối đa giới hạn mức tăng tốc giọng để vừa cảnh.",
          },
        ],
      },
      {
        id: "advanced",
        eyebrow: "03",
        title: "Nâng cao",
        blocks: [
          {
            kind: "p",
            text: "Tuỳ chọn nâng cao điều khiển cách nhận diện cảnh, cách dùng lại cảnh giữa các video, nhạc nền và số lần Gemini thử lại. Dấu chấm cạnh Nâng cao nghĩa là bạn đã đổi gì đó ở đây.",
          },
          {
            kind: "note",
            title: "Không chắc? Giữ mặc định",
            text: "Nút Khôi phục mặc định trong bảng đưa mọi cài đặt về giá trị phù hợp nhất với hầu hết video.",
          },
        ],
      },
    ],
  },
  {
    slug: "credits-and-pricing",
    group: "billing",
    nav: "Credit & bảng giá",
    title: "Credit & bảng giá",
    lead: "Bạn trả 5,000đ mỗi video thành phẩm khi dùng key của bạn, hoặc 7,000đ khi dùng key của Acme. Chạy lỗi luôn miễn phí.",
    help: true,
    sections: [
      {
        id: "charged",
        eyebrow: "THANH TOÁN",
        title: "Cách tính phí",
        blocks: [
          { kind: "p", text: "Acme chỉ trừ phí dịch vụ từ credit khi lần chạy hoàn tất mọi bước và tạo ra video." },
          {
            kind: "table",
            cols: 2,
            rows: [
              ["Mỗi video thành phẩm (key của bạn)", "Phí dịch vụ 5,000đ (chi phí AI bạn trả riêng)"],
              ["Mỗi video thành phẩm (key của Acme)", "7,000đ — đã gồm chi phí AI, không cần thiết lập"],
              ["Lần chạy lỗi", "Miễn phí"],
              ["Huỷ trước khi bước AI nào xong, hoặc chạy bằng key của bạn", "Miễn phí"],
              [
                "Huỷ lần chạy dùng key của Acme sau khi đã có bước AI xong",
                "1,500đ cho mỗi bước AI đã xong lúc bấm huỷ (có 3 bước AI: tối đa 4,500đ), trừ 2 lần huỷ miễn phí mỗi tuần. Nút \"Huỷ lần chạy\" ghi trước số tiền sẽ mất",
              ],
              ["Chạy tiếp một lần chạy lỗi và hoàn tất", "Trừ phí một lần"],
              ["Chạy lại video đã xong, từ đầu hoặc từ một bước", "Tính như lần chạy mới"],
            ],
          },
        ],
      },
      {
        id: "free",
        eyebrow: "GÓI MIỄN PHÍ",
        title: "Miễn phí mỗi tuần",
        blocks: [
          {
            kind: "table",
            cols: 2,
            rows: [
              ["Tuần đầu", "10 video miễn phí bằng key của Acme — không cần thiết lập"],
              ["Credit miễn phí hằng tuần", "50,000đ mỗi tuần (khoảng 10 video). Đặt lại mỗi tuần, không cộng dồn"],
              ["Lượt huỷ miễn phí", "2 lần mỗi tuần, đặt lại thứ Hai (giờ Việt Nam), không cộng dồn. Chỉ lần huỷ có phí mới dùng lượt"],
              ["Dung lượng miễn phí", "200MB. Mỗi video lưu 7 ngày. Cần thêm? Mua gói dung lượng (từ 15,000đ / 1GB / 30 ngày); video làm xong khi còn gói được lưu 30 ngày."],
            ],
          },
        ],
      },
      {
        id: "topup",
        eyebrow: "NẠP CREDIT",
        title: "Nạp credit",
        blocks: [
          { kind: "p", text: "Nạp số tiền bất kỳ từ 20,000đ trước khi chạy. Credit không hết hạn. 100,000đ nạp đầu tiên được thưởng thêm 20% credit." },
          {
            kind: "table",
            cols: 3,
            rows: [
              ["Số tiền bất kỳ\nTừ 20,000đ", "Bằng số tiền bạn trả", "—"],
              ["Thưởng nạp lần đầu\n100,000đ đầu tiên", "120,000đ", "+20% (tối đa 20,000đ), cộng dồn qua các lần nạp"],
            ],
          },
          { kind: "note", title: "Hoàn tiền", text: "Hiện chưa hỗ trợ hoàn tiền credit đã nạp." },
        ],
      },
      {
        id: "payment",
        eyebrow: "PHƯƠNG THỨC",
        title: "Phương thức thanh toán",
        blocks: [
          { kind: "p", text: "Thanh toán bằng VietQR hoặc MoMo." },
          { kind: "chips", items: ["VietQR", "MoMo"] },
        ],
      },
    ],
  },
  {
    slug: "storage",
    group: "billing",
    nav: "Dung lượng",
    title: "Dung lượng",
    lead: "Video thành phẩm được lưu trong tài khoản trong một thời gian. Hãy tải về những video bạn muốn giữ.",
    help: true,
    sections: [
      {
        id: "plans",
        eyebrow: "LƯU TRỮ",
        title: "Video được lưu bao lâu",
        toc: "Lưu bao lâu",
        blocks: [
          {
            kind: "table",
            cols: 2,
            rows: [
              ["Gói miễn phí", "200MB. Mỗi video lưu 7 ngày kể từ khi lần chạy xong."],
              ["Gói Chóng phai", "+1GB trong 30 ngày, 15,000đ."],
              ["Gói Mặn nồng", "+3.5GB trong 90 ngày, 39,000đ."],
              ["Gói Gắn bó", "+8GB trong 180 ngày, 79,000đ."],
              ["Cộng dồn", "Mua nhiều gói thì dung lượng cộng dồn; gói nào hết hạn thì chỉ trừ dung lượng của gói đó. Gói không tự gia hạn."],
              ["Hạn lưu video", "Chốt lúc video làm xong: 30 ngày nếu lúc đó còn gói, 7 ngày nếu không. Hết gói không làm video bị xoá sớm; chỉ là khi dùng quá dung lượng thì chưa tạo video mới được."],
            ],
          },
          { kind: "links", items: [{ label: "Mua thêm dung lượng ở Thanh toán", href: "/billing", primary: true }] },
        ],
      },
      {
        id: "ending",
        eyebrow: "CẦN BIẾT",
        title: "Khi gói hết hạn",
        blocks: [
          {
            kind: "p",
            text: "Nếu bạn dùng quá 200MB khi gói hết hạn, chúng tôi nhắc trước 3 ngày và cho thêm 7 ngày để tải về hoặc gia hạn. Sau đó, video cũ nhất bị xoá trước.",
          },
        ],
      },
      {
        id: "cleanup",
        title: "Dọn dữ liệu một lần chạy",
        blocks: [
          {
            kind: "p",
            text: "Ở trang Video của một lần chạy, Dọn dẹp hoặc xoá… giải phóng file làm việc và giữ video thành phẩm, hoặc xoá hẳn lần chạy.",
          },
        ],
      },
    ],
  },
  {
    slug: "faq",
    group: "help",
    nav: "Câu hỏi thường gặp",
    title: "Câu hỏi thường gặp",
    lead: "Giải đáp những câu hỏi chúng tôi hay nhận được.",
    help: true,
    sections: [
      {
        id: "runs",
        eyebrow: "LẦN CHẠY",
        title: "Lần chạy",
        blocks: [
          {
            kind: "qa",
            items: [
              { q: "Chạy lỗi có bị trừ phí không?", a: "Không. Bạn chỉ bị trừ phí khi lần chạy hoàn tất mọi bước và tạo ra video." },
              {
                q: "Huỷ lần chạy có bị trừ phí không?",
                a: "Huỷ trước khi bước AI nào (Nấu các cảnh, Viết lời thoại, Thu giọng đọc) chạy xong, hoặc chạy bằng key của bạn: không mất gì. Với key của Acme, huỷ sau khi đã có bước AI xong thì mất 1,500đ cho mỗi bước AI đã xong, tối đa 4,500đ. Mỗi tuần bạn có 2 lần huỷ như vậy được miễn phí (đặt lại thứ Hai). Nút \"Huỷ lần chạy\" ghi trước số tiền sẽ mất, hoặc \"dùng 1 lượt miễn phí · còn N/2\", và hỏi lại trước khi huỷ.",
              },
              { q: "Có thể đóng trang khi đang chạy không?", a: "Có. Lần chạy vẫn tiếp tục trên server. Mở Lịch sử bất cứ lúc nào để xem." },
              {
                q: "Lần chạy dừng vì lỗi, giờ làm gì?",
                a: "Mở lần chạy và dùng Chạy tiếp từ bước N. Các bước đã xong được giữ lại, nên sẽ chạy tiếp từ chỗ dừng.",
              },
            ],
          },
        ],
      },
      {
        id: "keys",
        eyebrow: "KEY",
        title: "Key",
        blocks: [
          {
            kind: "qa",
            items: [
              { q: "Có cần key riêng không?", a: "Tuần đầu thì không. Sau đó, dùng key của bạn giữ giá 5,000đ mỗi video; key của Acme là 7,000đ." },
              { q: "Key của tôi có an toàn không?", a: "Key được mã hoá, và Acme chỉ hiện 4 ký tự cuối." },
            ],
          },
        ],
      },
      {
        id: "credit",
        eyebrow: "CREDIT",
        title: "Credit",
        blocks: [
          {
            kind: "qa",
            items: [
              { q: "Credit có hết hạn không?", a: "Credit đã nạp không hết hạn. Credit miễn phí hằng tuần đặt lại vào thứ Hai và không cộng dồn." },
              { q: "Tôi đã chuyển khoản nhưng credit chưa đổi.", a: "Credit thường vào trong một phút. Nếu sau 30 phút vẫn chưa có, hãy liên hệ chúng tôi kèm mã đơn." },
            ],
          },
        ],
      },
    ],
  },
  {
    slug: "disclaimer",
    group: "help",
    nav: "Miễn trừ trách nhiệm",
    title: "Miễn trừ trách nhiệm",
    lead: "Những gì Acme làm, những gì Acme không làm, và trách nhiệm của bạn đối với mọi video bạn tải về và đăng tải. Bằng việc tạo tài khoản, chạy, tải về hoặc đăng tải bất kỳ video nào tạo bằng Acme, bạn xác nhận đã đọc, hiểu và đồng ý với toàn bộ nội dung trang này.",
    sections: [
      {
        id: "content",
        eyebrow: "NỘI DUNG",
        title: "Acme là công cụ, bạn là người đăng tải",
        toc: "Trách nhiệm nội dung",
        blocks: [
          {
            kind: "p",
            text: "Acme là công cụ hỗ trợ chỉnh sửa video. Acme không chọn video nguồn, không duyệt video thành phẩm và không đăng video thay bạn. Mọi video Douyin bạn dán vào, mọi cài đặt xử lý bạn chọn, mọi video bạn tải về và mọi nơi bạn đăng tải đều do bạn tự quyết định.",
          },
          {
            kind: "p",
            text: "Bạn hoàn toàn chịu trách nhiệm về quyền sử dụng và bản quyền của nội dung bạn thêm, chỉnh sửa và đăng tải, kể cả hình ảnh, âm thanh, nhãn hiệu và sản phẩm xuất hiện trong video gốc. Acme không chịu trách nhiệm pháp lý về bất kỳ vấn đề bản quyền nào phát sinh từ nội dung đó.",
          },
        ],
      },
      {
        id: "overlap-warnings",
        eyebrow: "CẢNH BÁO TRÙNG LẶP",
        title: "Acme cảnh báo những gì",
        toc: "Cảnh báo trùng lặp",
        blocks: [
          {
            kind: "p",
            text: "Sau mỗi lần chạy, Acme đo đoạn trùng dài nhất của từng video thành phẩm và so với hai mức tối đa bạn đặt trong Cài đặt xử lý (mặc định 3 giây cho mỗi mức). Video nào vượt một trong hai mức là video vi phạm và được cảnh báo ở trang Video của lần chạy.",
          },
          {
            kind: "table",
            cols: 3,
            rows: [
              ["Loại trùng lặp", "Đo cái gì", "Cảnh báo hiển thị"],
              [
                "Đoạn giống video gốc",
                "Đoạn dài nhất gồm các cảnh liên tiếp, giữ nguyên thứ tự như trong video gốc. So với mức \"Đoạn giống video gốc: tối đa\".",
                "Số giây ở dòng \"Với video gốc\" chuyển sang màu đỏ.",
              ],
              [
                "Trùng với video khác",
                "Đoạn dài nhất gồm các cảnh giống hệt, cùng thứ tự, giữa video này và từng video khác của cùng lần chạy. So với mức \"Đoạn trùng liên tục dài tối đa\".",
                "Nút của video bị trùng (Video 2, Video 3…) chuyển sang màu đỏ.",
              ],
            ],
          },
          {
            kind: "note",
            title: "Cảnh báo chỉ là công cụ hỗ trợ",
            text: "Mức tối đa do bạn đặt, không phải do TikTok, Facebook, YouTube hay bất kỳ nền tảng nào công bố. Video không bị cảnh báo không có nghĩa là an toàn, không có nghĩa là được phép đăng và không bảo đảm sẽ không bị nền tảng xử lý. Acme không đo, không biết trước và không cam kết thay cho thuật toán phát hiện nội dung trùng lặp của bất kỳ nền tảng nào.",
          },
        ],
      },
      {
        id: "first-warning",
        eyebrow: "LẦN ĐẦU",
        title: "Lần đầu nhận cảnh báo: hướng dẫn bắt buộc",
        toc: "Lần đầu nhận cảnh báo",
        blocks: [
          {
            kind: "p",
            text: "Lần đầu tiên tài khoản của bạn gặp mỗi loại cảnh báo trên, Acme hiện một hướng dẫn (guided popover) chỉ thẳng vào chỗ tô đỏ, giải thích video vi phạm mức nào và vượt bao nhiêu giây. Trong lúc hướng dẫn hiện, cả trang bị khoá: bạn không thể đóng hướng dẫn bằng phím Esc, không thể bấm ra ngoài và không thể làm gì khác cho tới khi bấm nút của từng bước (\"Tiếp\", \"Tôi đã hiểu\", \"Để sau\" hoặc \"Gửi phản hồi\").",
          },
          {
            kind: "figure",
            src: "/guide-shots/overlap-first.png",
            alt: "Hướng dẫn bắt buộc chỉ vào số giây tô đỏ ở trang Video",
            caption: "Bước 1 của hướng dẫn: số giây vượt mức được chiếu sáng, phần còn lại của trang bị khoá.",
            marks: ["Hướng dẫn bắt buộc: không đóng được bằng Esc hay bấm ra ngoài.", "Số giây tô đỏ: đoạn giống video gốc dài hơn mức tối đa bạn đặt.", "Nút của bước: bấm là xác nhận bạn đã đọc và đã hiểu bước đó."],
          },
          {
            kind: "p",
            text: "Bước cuối của hướng dẫn chỉ tới dòng \"Bạn thấy video này bị lỗi?\" để bạn gửi phản hồi về cảnh báo, ví dụ khi bạn thấy mức trùng chưa hợp lý. Bước này có hai nút: \"Gửi phản hồi\" mở form ngay, \"Để sau\" đóng hướng dẫn. Bấm nút nào cũng là xác nhận đã nhận toàn bộ cảnh báo của hướng dẫn. Gửi phản hồi không gỡ màu đỏ, không thay đổi mức tối đa và không chuyển trách nhiệm đăng tải sang Acme.",
          },
          {
            kind: "figure",
            src: "/guide-shots/overlap-feedback-step.png",
            alt: "Bước cuối của hướng dẫn chỉ tới chỗ gửi phản hồi về cảnh báo",
            caption: "Bước cuối (mới): chỉ tới chỗ gửi phản hồi về cảnh báo trùng.",
            marks: ["Dòng \"Bạn thấy video này bị lỗi?\" viền đỏ: luôn ở dưới mỗi video vượt mức.", "\"Để sau\": đóng hướng dẫn, vẫn tính là đã xác nhận cảnh báo.", "\"Gửi phản hồi\": mở form, chọn sẵn \"Mức trùng chưa hợp lý\"."],
          },
          {
            kind: "p",
            text: "Khi bấm nút của bất kỳ bước nào (\"Tiếp\", \"Tôi đã hiểu\", \"Để sau\" hoặc \"Gửi phản hồi\"), bạn xác nhận rằng bạn đã nhận được cảnh báo, đã đọc toàn bộ nội dung, đã hiểu video nào vi phạm, vi phạm mức nào và rủi ro khi đăng tải video đó. Acme ghi nhận xác nhận này vào tài khoản của bạn và không hiện lại hướng dẫn đó lần nào nữa, trên mọi thiết bị.",
          },
          {
            kind: "p",
            text: "Việc tiếp nhận, đọc, hiểu, ghi nhớ và làm theo cảnh báo là trách nhiệm của bạn. Bấm qua hướng dẫn mà không đọc, đọc mà không hiểu, quên nội dung đã đọc, hoặc để người khác dùng tài khoản của bạn bấm thay đều được coi là bạn đã nhận và đã hiểu cảnh báo.",
          },
          {
            kind: "note",
            title: "Rời trang khi hướng dẫn đang hiện",
            text: "Nếu hướng dẫn đang hiện mà bạn đóng tab, tắt trình duyệt, tải lại trang, chuyển sang trang khác, tắt máy hoặc mất kết nối, dù cố ý hay vô tình, Acme coi như bạn đã nhận, đã hiểu và đã đồng ý với toàn bộ cảnh báo trong hướng dẫn đó, kể cả các bước bạn chưa xem tới, bất kể bạn đã đọc hay chưa. Hướng dẫn có thể hiện lại ở lần sau bạn mở trang Video cho tới khi bạn bấm xác nhận, nhưng việc hiện lại chỉ để nhắc bạn, không làm lùi thời điểm bạn được coi là đã nhận cảnh báo. Acme không chịu bất kỳ trách nhiệm pháp lý nào phát sinh từ việc bạn rời trang khi hướng dẫn đang hiện.",
          },
        ],
      },
      {
        id: "later-warnings",
        eyebrow: "CÁC LẦN SAU",
        title: "Các lần sau: chỉ còn màu đỏ",
        toc: "Các lần sau",
        blocks: [
          {
            kind: "p",
            text: "Sau khi bạn đã xác nhận hướng dẫn, Acme không hiện hướng dẫn cho loại cảnh báo đó nữa. Từ đó trở đi, video vi phạm chỉ được cảnh báo bằng màu đỏ ở số giây hoặc ở nút video bị trùng. Màu đỏ đó là cảnh báo đầy đủ, có giá trị như hướng dẫn bạn đã xác nhận ở lần đầu.",
          },
          {
            kind: "figure",
            src: "/guide-shots/overlap-later.png",
            alt: "Trang Video ở các lần sau: cảnh báo chỉ còn màu đỏ",
            caption: "Các lần sau: không còn hướng dẫn, chỉ còn bốn dấu đỏ này.",
            marks: ["Chấm đỏ trên ảnh thu nhỏ: video này vượt mức trùng.", "Số giây đỏ ở dòng \"Với video gốc\".", "Nút video đỏ ở dòng \"Với các video khác\".", "Ô Số video: đếm số video vượt mức bằng chữ đỏ."],
          },
          {
            kind: "p",
            text: "Acme không gửi email, tin nhắn hay thông báo nhắc lại, không chặn bạn tải về và không chặn bạn đăng tải video vi phạm. Việc xem cảnh báo của từng video trước khi tải về và đăng tải là trách nhiệm của bạn, ở mọi lần chạy.",
          },
        ],
      },
      {
        id: "feedback",
        eyebrow: "BÁO LỖI & PHẢN HỒI",
        title: "Khi lần chạy gặp sự cố: báo lỗi và phản hồi",
        toc: "Báo lỗi & phản hồi",
        blocks: [
          {
            kind: "p",
            text: "Ngoài cảnh báo trùng lặp, Acme hiện hướng dẫn một lần trong hai tình huống do phía Acme gây ra: lần chạy dừng vì lỗi hệ thống, và video có trong kế hoạch nhưng không tạo được file thành phẩm. Các hướng dẫn này không phải cảnh báo về nội dung video; chúng chỉ chỉ cho bạn chỗ báo lỗi. Chúng cũng khoá trang tới khi bạn bấm nút của từng bước, và mỗi tài khoản chỉ thấy một lần.",
          },
          {
            kind: "figure",
            src: "/guide-shots/run-failed-guide.png",
            alt: "Hướng dẫn chỉ vào bước bị lỗi của lần chạy",
            caption: "Run lỗi do hệ thống, bước 1: chỉ vào bước bị lỗi trên sơ đồ quy trình.",
            marks: ["Bước bị lỗi (viền đỏ, kèm mã lỗi).", "Hướng dẫn một lần: nhắc rằng bạn có thể báo lỗi cho Acme."],
          },
          {
            kind: "figure",
            src: "/guide-shots/run-failed-cta.png",
            alt: "Bước 2 chỉ tới nút báo lỗi trong banner",
            caption: "Bước 2: nút \"Báo lỗi này cho chúng tôi\" luôn nằm trong banner lỗi, cả sau khi hướng dẫn đóng.",
            marks: ["Nút báo lỗi trong banner (cũng có link trong ô lỗi của bước).", "\"Gửi phản hồi\" mở form ngay; \"Để sau\" chỉ đóng hướng dẫn."],
          },
          {
            kind: "figure",
            src: "/guide-shots/run-failed-form.png",
            alt: "Form báo lỗi của lần chạy",
            caption: "Form báo lỗi: bước lỗi và mã lỗi được gửi kèm tự động.",
            marks: ["Bạn không cần chép lại bước lỗi hay mã lỗi.", "Lựa chọn được chọn sẵn; bạn bỏ chọn được.", "Cho phép Acme liên hệ lại: chỉ khi bạn tick."],
          },
          {
            kind: "p",
            text: "Lỗi do key, link hay cấu hình của bạn (ví dụ key bị từ chối khi chạy bằng key của bạn) không có hướng dẫn: thông báo lỗi đã ghi cách tự xử lý, nút báo lỗi vẫn có nhưng là nút phụ.",
          },
          {
            kind: "figure",
            src: "/guide-shots/missing-guide.png",
            alt: "Hướng dẫn chỉ vào video không có file",
            caption: "Video thiếu file, bước 1: trang tự chuyển tới video thiếu và hướng dẫn giải thích lý do.",
            marks: ["Hướng dẫn một lần: đây là lỗi phía Acme, đã được ghi nhận.", "Video thiếu có dấu \"?\" trong danh sách."],
          },
          {
            kind: "figure",
            src: "/guide-shots/missing-banner.png",
            alt: "Banner báo video thiếu file ở trang Video",
            caption: "Video thiếu file final: banner báo trước ở đầu trang, video thiếu có dấu \"?\".",
            marks: ["Số video chưa tạo được file; sự cố đã được ghi nhận tự động.", "Nút chuyển tới video thiếu và form phản hồi của nó.", "Video thiếu không xem và không tải được."],
          },
          {
            kind: "figure",
            src: "/guide-shots/success-rating.png",
            alt: "Thẻ chấm sao sau khi xem video của lần chạy thành công",
            caption: "Lần chạy thành công, không cảnh báo: thẻ chấm sao chỉ hiện sau khi bạn xem hoặc tải video.",
            marks: ["Một chạm để chấm sao; 1–3 sao thì Acme hỏi thêm điều gì chưa ổn.", "\"Để sau\": không hỏi lại ở lần chạy này."],
          },
          {
            kind: "table",
            cols: 2,
            rows: [
              ["Gửi kèm phản hồi", "Không gửi kèm"],
              ["Số lần chạy, số video, bước lỗi, mã lỗi, trạng thái lần chạy, loại key (của Acme / của bạn), nơi bạn mở form", "Nội dung video, lời thoại, key API, mật khẩu hay bất kỳ thông tin thanh toán nào"],
            ],
          },
          {
            kind: "figure",
            src: "/guide-shots/feedback-reply.png",
            alt: "Phản hồi đã gửi, có trạng thái xử lý và lời nhắn của Acme",
            caption: "Sau khi xử lý, Acme có thể để lại lời nhắn ngay dưới phản hồi của bạn.",
            marks: ["Trạng thái: Acme đã xem / đã xử lý.", "Lời nhắn của Acme gửi riêng cho bạn."],
          },
          {
            kind: "note",
            title: "Phản hồi không phải khiếu nại hay yêu cầu bồi thường",
            text: "Gửi phản hồi, chấm sao hay báo lỗi là tự nguyện. Acme đọc mọi phản hồi và có thể trả lời ngay dưới phản hồi, nhưng không cam kết thời hạn trả lời hay một kết quả xử lý cụ thể. Lần chạy lỗi không bị tính phí theo trang Credit & bảng giá; mọi khoản hoàn tiền khác do Acme quyết định. Gửi phản hồi không thay đổi trách nhiệm của bạn đối với video bạn tải về và đăng tải, và không thay thế việc bạn tự kiểm tra từng video trước khi đăng.",
          },
        ],
      },
      {
        id: "no-liability",
        eyebrow: "MIỄN TRỪ",
        title: "Acme không chịu trách nhiệm",
        toc: "Phạm vi miễn trừ",
        blocks: [
          {
            kind: "p",
            text: "Acme không chịu bất kỳ trách nhiệm pháp lý nào và không bồi thường cho bất kỳ hậu quả nào phát sinh khi bạn đăng tải video đã được cảnh báo, dù ở lần đầu (đã có hướng dẫn bắt buộc) hay ở các lần sau (chỉ có màu đỏ), trong mọi trường hợp sau:",
          },
          {
            kind: "steps",
            items: [
              { title: "Bỏ lỡ cảnh báo", text: "Bạn không xem trang Video, không để ý màu đỏ, hoặc bấm qua hướng dẫn mà không đọc." },
              { title: "Biết mà vẫn đăng", text: "Bạn đã nhận cảnh báo, biết video vi phạm, nhưng vẫn đăng tải, đăng lại (reup) hoặc chia sẻ video đó." },
              { title: "Tự nâng mức tối đa", text: "Bạn đặt mức tối đa cao hơn mặc định, đặt 0 (không giới hạn), hoặc chạy lại với cài đặt khác để video không còn bị tô đỏ." },
              { title: "Sửa video sau khi tải về", text: "Bạn cắt, ghép, chỉnh sửa video bằng công cụ khác sau khi tải về khỏi Acme." },
            ],
          },
          {
            kind: "p",
            text: "Các hậu quả Acme không chịu trách nhiệm gồm, nhưng không giới hạn ở: video bị gỡ, bị ẩn, bị giới hạn phân phối hoặc bị đánh dấu là nội dung không nguyên bản; tài khoản TikTok hoặc tài khoản trên bất kỳ nền tảng nào bị cảnh cáo, bị gậy bản quyền, bị tắt kiếm tiền, bị khoá tính năng livestream hoặc giỏ hàng, bị khoá tạm thời, bị cấm vĩnh viễn hoặc bị xoá; mất lượt xem, người theo dõi, doanh thu, hoa hồng tiếp thị liên kết hoặc đơn hàng; khiếu nại, yêu cầu bồi thường hoặc kiện tụng từ chủ sở hữu nội dung gốc, nhãn hàng hay bất kỳ bên thứ ba nào; và mọi chi phí, tiền phạt hoặc phí pháp lý đi kèm.",
          },
          {
            kind: "note",
            title: "Ví dụ",
            text: "Video 1 có đoạn giống video gốc dài 4,25 giây, mức tối đa là 3 giây. Lần đầu, Acme hiện hướng dẫn bắt buộc và bạn bấm \"Tôi đã hiểu\". Ở các lần chạy sau, những video tương tự chỉ có số giây tô đỏ. Nếu bạn vẫn đăng các video đó lên TikTok và tài khoản TikTok bị cấm vì đăng lại nội dung trùng lặp, toàn bộ thiệt hại do bạn tự chịu. Acme không chịu trách nhiệm pháp lý, không bồi thường và không can thiệp với TikTok thay bạn.",
          },
        ],
      },
      {
        id: "your-duties",
        eyebrow: "TRƯỚC KHI ĐĂNG",
        title: "Việc bạn phải làm trước khi đăng",
        toc: "Trước khi đăng",
        blocks: [
          {
            kind: "steps",
            items: [
              { title: "Mở trang Video của lần chạy", text: "Xem từng video, không chỉ video đầu tiên. Mỗi video có cảnh báo riêng. Video có dấu \"?\" là video không có file: chỉ đăng những video bạn đã xem được." },
              { title: "Kiểm tra mục \"Đoạn trùng dài nhất\"", text: "Không đăng video có số giây màu đỏ ở dòng \"Với video gốc\" hoặc có nút video màu đỏ ở dòng \"Với các video khác\"." },
              { title: "Kiểm tra lời thoại do AI viết", text: "Đối chiếu số liệu, giá và tên sản phẩm với thông tin thật trước khi đăng." },
              { title: "Đọc chính sách của nền tảng", text: "Tự tìm hiểu và tuân thủ quy định về nội dung không nguyên bản, đăng lại và bản quyền của nền tảng bạn đăng lên. Các quy định này có thể thay đổi bất cứ lúc nào mà Acme không được báo trước." },
            ],
          },
        ],
      },
    ],
  },
];
