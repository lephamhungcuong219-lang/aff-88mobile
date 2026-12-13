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
              { title: "Chờ lần chạy", text: "Theo dõi từng bước khi chạy. Bạn chỉ bị trừ phí khi lần chạy hoàn tất — chạy lỗi thì miễn phí." },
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
              ["Lần chạy lỗi hoặc bị huỷ", "Miễn phí"],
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
];
