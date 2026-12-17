# Pipeline xử lý video Douyin (post_process)

Các bước `apps/api` chạy cho mỗi run: từ link Douyin đến các video ngắn đã dựng lại, đã che caption tiếng Trung,
có giọng đọc và phụ đề tiếng Việt.

Cập nhật: 2026-12-16.

## Tổng quan

```
link Douyin
  │
  ▼
1. make_dir          tạo thư mục job
   fetch_info        lấy thông tin video từ Apify (awemeId, link tải); không phải script, apps/api tự gọi.
                     Bỏ qua Apify nếu biết awemeId và video đã có trong kho media/library/: awemeId đọc từ link,
                     từ run trước cùng link, hoặc từ địa chỉ chuyển hướng (302) của link rút gọn v.douyin.com
2. download_media    tải video + nhạc (bỏ qua nếu video đã có trong kho media/library/)
3. split_video       cắt video thành các cảnh (clip) + scenelog; HEVC -> H.264 trước khi cắt
4. compress_clips    bản nhỏ của các clip để gửi Gemini
5. gemini_reorder    Gemini lên kế hoạch nhiều video ngắn (thứ tự cảnh)
6. remove_captions   dò vị trí + thời gian caption tiếng Trung (captions.json), không sửa clip
7. render_videos     ghép bản cuối + bản proxy (gửi Gemini), cả hai từ clip gốc
8. gemini_voiceover  Gemini viết lời thoại tiếng Việt cho từng video
9. gemini_tts        Gemini TTS đọc lời thoại (giọng Puck), có timestamp từng câu
10. compose_videos   ghép giọng đọc + phụ đề tiếng Việt; tấm kính che luôn caption tiếng Trung
  │
  ▼
video hoàn chỉnh: <job>/output/final/
```

**Kho kết quả bước cố định** (`apps/api/src/videos/step-cache.service.ts`): bước 3, 4, 6 chỉ dùng ffmpeg / OpenCV,
không gọi AI, nên cùng video + cùng tham số cắt cảnh (nhóm "Cắt cảnh") + cùng mã script luôn ra cùng kết quả. Lần chạy
đầu lưu kết quả vào `<MEDIA_ROOT>/library/steps/<awemeId>/<bước>/<biến thể>/` (bảng `step_cache`); lần chạy sau của bất
kỳ ai trên cùng video chép kết quả từ kho vào `temp/` của mình, không chạy script và không chờ suất CPU
(`run_steps.from_cache`, giao diện ghi "Có sẵn"). Biến thể là hash của tham số ảnh hưởng tới bước và nội dung các file
script của bước: sửa script là tự ra biến thể mới. Bước 4 và 6 chỉ lấy từ kho khi các cảnh (bước 3) của run cũng là bản
trong kho. Các bước phụ thuộc câu trả lời của Gemini (5, 7-10) không bao giờ vào kho: AI trả lời khác nhau mỗi lần và
chính điều đó làm video của mỗi người khác nhau. Admin xoá video khỏi kho thì kết quả bước của video đó cũng bị xoá.

Bước 6 không phụ thuộc bước 4-5: có thể chạy ngay sau bước 3 (song song), miễn là xong trước bước 7.
Mỗi bước có loại tài nguyên riêng (`packages/shared/src/steps.ts`): bước 3, 4, 6, 7, 10 dùng suất CPU; bước Gemini,
Apify và tải video dùng suất riêng của dịch vụ (xem "Hàng đợi và suất xử lý" trong [README](../README.md)).

## Quy ước chung

- Mọi script nằm trong `post_process/`. `apps/api` chạy từng bước bằng `<PYTHON_BIN> -m post_process.<tên_script> ...`
  với `PYTHONPATH` là thư mục gốc repo (trong image `acme-api`: `/app`, Python ở `/opt/venv`). Chạy tay ở máy dev:
  `uv run python -m post_process.<tên_script> ...` từ thư mục gốc repo.
- Đường dẫn: `apps/api` tính đường dẫn của từng bước từ thư mục job và `awemeId`
  ([step-commands.ts](../apps/api/src/pipeline/step-commands.ts)), không đọc từ stdout của bước trước.
  Thư mục job là `<MEDIA_ROOT>/jobs/<jobId>`; trong container `MEDIA_ROOT=/data/media` = `./media` trên máy chủ.
- Tham số form của mỗi run được truyền cho script bằng cờ dòng lệnh hoặc biến môi trường (`packages/shared/src/params.ts`),
  ghi đè giá trị trong `.env` cho riêng process của run đó.
- **stdout**: dòng đầu là kết quả. Có thêm dòng sau ở `render_videos` (`proxy:`), `split_video` (`long_scenes:`) và
  `gemini_reorder` (`overlap:`). App lưu stdout vào bước của run để xem lại. **stderr** là nhật ký tiến trình
  và lý do lỗi, ghi vào log của bước (`<job>/logs/<runId>-<NN>-<bước>.log`).
  Exit code `0` = thành công, `1` = thất bại; khi thất bại stdout luôn là `fail`.
- Tiền tố stdout:

  | Tiền tố | Ý nghĩa |
  |---|---|
  | `done` | thành công, không có đường dẫn trả về |
  | `mp4:<đường dẫn>` | file video |
  | `dir:<đường dẫn>` | thư mục |
  | `proxy:<đường dẫn>` | thư mục proxy (dòng thứ hai của `render_videos`) |
  | `json:<đường dẫn>` | file JSON |
  | `fail` | thất bại, xem stderr |

- **Tiến độ** (`split_video`, `remove_captions`, `render_videos`, `compose_videos`): dòng stderr
  `progress:<đã xong>/<tổng> <ghi chú>`, hoặc `progress:- <ghi chú>` cho giai đoạn chưa đếm được
  (`post_process/progress.py`). apps/api hiện thành thanh tiến độ trên bước.
- **Lượt dùng Gemini** (các bước gọi Gemini): mỗi câu trả lời Gemini gửi về (đúng hay sai quy tắc) in một dòng stderr
  `gemini_usage:{"model": ..., "input": N, "cached": N, "output": N, "thoughts": N}` (`post_process/gemini_usage.py`).
  apps/api lưu vào bảng `gemini_usage` (kèm run, bước, lần chạy thứ mấy trong chuỗi, key Acme đã dùng, run đo chi phí
  của Dev); chi phí = token × giá của model tại ngày gọi (bảng giá có ngày hiệu lực ở trang admin, tab Chi phí & thu chi
  AI), phần key Acme cộng vào trần chi phí tháng.
- **Mã lỗi** (các bước gọi Gemini: 5, 8, 9): mỗi lỗi là một dòng stderr dạng
  `[<script>] <MÃ>: <nội dung>`, định nghĩa trong `post_process/gemini_errors.py`. apps/api lấy mã bằng
  `/\] (E_[A-Z_]+):/` ([process-runner.ts](../apps/api/src/pipeline/process-runner.ts)) và hiện gợi ý xử lý tương ứng.

  | Mã | Ý nghĩa | Nên làm |
  |---|---|---|
  | `E_QUOTA_DAILY` | hết hạn mức request/ngày của model; báo **ngay**, không thử lại. Cuối dòng có `retry_after=<giây>s` | chờ theo `retry_after` hoặc nâng tier, rồi chạy lại |
  | `E_RATE_LIMIT` | vẫn bị giới hạn theo phút sau khi đã thử lại | chạy lại sau ít phút |
  | `E_AUTH` | thiếu/sai API key, không có quyền (HTTP 401/403) | kiểm tra key Gemini (trang Profile, hoặc key Acme ở admin) |
  | `E_BAD_REQUEST` | request bị từ chối (HTTP 400/404: sai tên model, dữ liệu sai) | xem nội dung lỗi |
  | `E_SERVER` | lỗi phía Google (HTTP 5xx) sau khi thử lại | chạy lại sau |
  | `E_NETWORK` | không kết nối được Gemini sau khi thử lại | kiểm tra mạng |
  | `E_NO_OUTPUT` | Gemini trả lời nhưng thiếu nội dung (không có âm thanh, câu trả lời rỗng) | chạy lại |
  | `E_INVALID_ANSWER` | câu trả lời vẫn sai quy tắc sau mọi lần sửa | chạy lại / xem `gem_*response.json` |
  | `E_NO_GOOD_VIDEOS` | `--salvage` nhưng không còn video nào đạt | về trang chủ chạy lại với cấu hình khác |
  | `E_TOO_LONG` | giọng đọc dài hơn video kể cả khi tăng tốc tối đa (bước 9) | chạy lại bước 8 cho video đó |
  | `E_INPUT` | thiếu/sai file hoặc tham số đầu vào | sửa lệnh |
  | `E_UNEXPECTED` | lỗi khác (bug) | báo lại |

- Sửa file trong `post_process/` thì phải build lại image: `docker compose up -d --build api`.
  Đổi biến trong `.env` thì phải tạo lại container: `docker compose up -d --force-recreate api`.
  Chạy `apps/api` trực tiếp (không Docker) thì script được đọc lại mỗi lần chạy bước, không cần build.

## Cấu trúc thư mục của một job

```
/data/media/jobs/<jobId>/
├── input/
│   ├── <awemeId>.mp4                 video tải về (H.264)                     [2]
│   └── <awemeId>.mp3                 nhạc                                     [2]
├── output/
│   ├── <awemeId>_video_<N>.mp4       video ghép, 4K, còn caption tiếng Trung  [7]
│   └── final/<awemeId>_video_<N>.mp4 video hoàn chỉnh: giọng đọc + phụ đề    [10]
│   └── final/stats.txt              báo cáo cho người đăng video            [10]
└── temp/
    └── <awemeId>/
        ├── sources/<N>.mp4           các cảnh, chất lượng gốc, còn caption    [3]
        ├── scenelog.csv / .json      danh sách cảnh + thời gian               [3]
        ├── stats.json                thống kê: long_scenes, scene_detection [3], overlaps, source_overlaps [5]
        ├── jump_cuts.json           các cặp cảnh không nối thẳng vào nhau    [3]
        ├── runlog.txt                kết quả dò cảnh của hai bộ dò             [3]
        ├── compressed/<N>.mp4        bản nhỏ 480p có nhãn SCENE N             [4]
        ├── request.json              request gửi Gemini (lên kế hoạch)        [5]
        ├── gem_response.json         response gốc của Gemini                  [5]
        ├── reorder.json              kế hoạch các video + timestamp           [5]
        ├── clean/<N>.mp4             các cảnh đã che caption (chỉ --mode panel|fill) [6]
        ├── clean/captions.json       báo cáo vùng caption của từng clip       [6]
        ├── proxy/proxy_<awemeId>_video_<N>.mp4   bản nhẹ 480x854, còn caption [7]
        ├── voiceover.json            lời thoại tiếng Việt                     [8]
        ├── gem_voiceover_response.json  response gốc của Gemini               [8]
        ├── voice/voice_video_<N>.wav giọng đọc, 24 kHz mono                   [9]
        └── tts.json                  timestamp từng câu theo thời gian video  [9]
```

Số trong ngoặc vuông là bước tạo ra file.

## Các bước

### 1. make_dir

Tạo thư mục job cùng `input/`, `output/`, `temp/`, và mọi thư mục cha còn thiếu (`/data/media`, `/data/media/jobs`).
Nếu thư mục `./media` trên máy bị xoá khi container đang chạy, mount `/data/media` bị hỏng: script báo `fail` kèm
hướng dẫn (tạo lại `./media` hoặc khởi động lại container).

| | |
|---|---|
| Lệnh | `python -m post_process.make_dir <dir_path>` |
| Input | `dir_path`: thư mục job, ví dụ `/data/media/jobs/<jobId>` |
| Output | `<dir_path>/input`, `<dir_path>/output`, `<dir_path>/temp` (đã tồn tại thì bỏ qua) |
| stdout | `done` / `fail` |

### 2. download_media

Tải video không watermark và nhạc; nếu video là HEVC (H.265) thì chuyển sang H.264 + AAC và xoá bản HEVC.
apps/api chạy với `--defer-reencode`: bước tải chỉ chờ mạng, việc chuyển HEVC (tốn CPU) để cho bước 3.
Video đã có trong kho `<MEDIA_ROOT>/library/<awemeId>.mp4|.mp3` thì apps/api không chạy script này mà chép file vào `input/`.

| | |
|---|---|
| Lệnh | `python -m post_process.download_media <aweme_id> <video_url> <music_url> <output_dir>` |
| Input | `aweme_id`: `awemeId` (chỉ chữ, số, `_`, `-`); `video_url`: `videoUrlNoWatermark`; `music_url`: `musicUrl`; `output_dir`: `<job>/input` |
| Output | `<output_dir>/<awemeId>.mp4`, `<output_dir>/<awemeId>.mp3` |
| stdout | `mp4:<đường dẫn video>` / `fail` |

Chạy tay (`awemeId`, link video, link nhạc lấy từ JSON Apify):
```
python -m post_process.download_media <awemeId> "<videoUrlNoWatermark>" "<musicUrl>" /data/media/jobs/<jobId>/input
```
Link Douyin có chữ ký và hết hạn sau một thời gian: chạy ngay sau khi lấy JSON. Bắt buộc đặt URL trong ngoặc kép
(URL có ký tự `&`).

### 3. split_video

Cắt video thành các cảnh bằng **hai bộ dò gộp lại**, đặt tên `1.mp4`, `2.mp4`… và xuất danh sách cảnh.

- **PySceneDetect** (`AdaptiveDetector`): cắt đột ngột cách nhau từ 0,6 giây.
- **OpenCV** (`scene_cuts.py`): cắt đột ngột mà PySceneDetect bỏ vì quá gần nhau, và **chuyển mờ** (cross-dissolve: khung ở
  giữa là hỗn hợp của khung trước và khung sau; máy lia hay vật chuyển động thì không).

Lấy **hợp** của hai bên, không chọn bên nhiều cảnh hơn (bộ dò quá nhạy cũng ra nhiều cảnh vì cắt vụn một cảnh).
Các khung đang chuyển mờ bị bỏ, không thuộc cảnh nào, nên cảnh không còn bóng của cảnh khác; giữa hai cảnh liền nhau có thể có
khoảng trống. OpenCV không tạo cảnh ngắn hơn 0,5 giây; mẩu thừa dưới 0,5 giây cạnh đoạn chuyển mờ bị bỏ.

**Cảnh quay liền quá dài:** cảnh vẫn dài hơn `SCENE_MAX_S` (mặc định **3** giây; 0 = không chia) được chia **đều** thành ít phần nhất,
mỗi phần không quá `SCENE_PART_S` (mặc định **1.5**); được bỏ tối đa `SCENE_TRIM_S` (mặc định **0.3**) giây cuối cảnh nếu nhờ vậy bớt
được một phần: 3,1s → 2 × 1,5 (bỏ 0,1s); 5,5s → 4 × 1,375; 10s → 7 × 1,43. Các phần là những cảnh riêng, đánh số liền nhau. Hai phần
cạnh nhau không quá 2 × `SCENE_PART_S` = 3s nên Gemini được ghép liền hay tách ra; ba phần liền nhau quá
`REORDER_SOURCE_RUN_MAX_S` thì bị từ chối ở bước 5.

| | |
|---|---|
| Lệnh | `python -m post_process.split_video <input_video> <output_dir>` |
| Input | `input_video`: video từ bước 2; `output_dir`: `<job>/temp/<awemeId>/sources` |
| Output | `<output_dir>/<N>.mp4`; ở thư mục cha: `scenelog.csv`, `scenelog.json`, `runlog.txt` |
| stdout | `dir:<output_dir>` rồi một dòng `long_scenes:` / `fail` |

**Cặp cảnh gây giật hình** (`jump_cuts.py` → `jump_cuts.json`): với mỗi cặp cảnh (a, b), so khung cuối của a với khung đầu của b. Cùng
góc quay, hình gần như giống nhau (chi tiết SIFT khớp, hoặc màu và bố cục giống nhau) thì nối thẳng sẽ bị giật. Không tính: máy đứng yên hẳn mà nội dung đổi rõ (tripod), và hình **trượt ngang rõ**
(từ 15% bề ngang, gấp đôi độ lệch dọc). Hai cảnh liền nhau của video gốc (n, n+1) không tính. Các phần của một cảnh quay liền đã chia thì chỉ được nối thẳng đúng thứ tự
(n, n+1); ngược thứ tự hoặc bỏ cách phần luôn là giật.

| Nối thẳng | Kết quả | Vì sao |
|---|---|---|
| 20 → 21, hai phần của một cảnh quay liền | mượt, được phép | khung cuối của 20 và khung đầu của 21 là hai khung liền nhau của video gốc |
| 21 → 20, hoặc bỏ cách phần (19 → 21 khi 19, 20, 21 là ba phần của một cảnh) | giật, cấm | hình quay ngược hoặc nhảy cóc trong cùng cú quay |
| 19 → 25, cùng góc quay nhưng cách nhau vài giây trong video gốc | giật, cấm | máy hoặc vật đã di chuyển, hình lệch một chút |
| hai góc quay khác nhau | chuyển cảnh bình thường, được phép | |

Được phép ở đây chỉ là về độ giật; nối n → n+1 vẫn phải theo `REORDER_SOURCE_RUN_MAX_S`. Không ghi được file này thì chỉ báo log.

Dòng `long_scenes:` (cũng ghi vào `stats.json`) thống kê các cảnh dài **từ 3 giây trở lên** (`LONG_SCENE_S`), dạng
`long_scenes:<số cảnh ≥ 3s>_<tổng số cảnh>-<số thứ tự các cảnh đó, tăng dần, nối bằng _>`;
không có cảnh nào thì bỏ cả phần `-...`:

```
long_scenes:4_47-4_6_7_18     4 trên 47 cảnh dài ≥ 3s: cảnh 4, 6, 7, 18
long_scenes:0_47              không có cảnh nào
```

Lệnh apps/api chạy (`<t>` = `<job>/temp/<awemeId>`, như mọi bước sau):
```
python -m post_process.split_video <job>/input/<awemeId>.mp4 <t>/sources
```

`scenelog.json`: `{"timecode_list": [...], "scenes": [{"Scene Number", "Start Time (seconds)", "End Time (seconds)", "Length (seconds)", ...}]}`.

### 4. compress_clips

Tạo bản nhỏ của từng clip để gửi Gemini: cạnh ngắn 480px, tối đa 30 fps, H.264 CRF 30, âm thanh mono 64k,
in nhãn `SCENE N` ở góc trên trái. Clip gốc không bị sửa.

| | |
|---|---|
| Lệnh | `python -m post_process.compress_clips <clips_dir> <output_dir> [--short-side 480] [--fps 30] [--no-label]` |
| Input | `clips_dir`: `.../sources`; `output_dir`: `.../compressed` (phải khác `clips_dir`) |
| Output | `<output_dir>/<N>.mp4` |
| stdout | `dir:<output_dir>` / `fail` |

Lệnh apps/api chạy:
```
python -m post_process.compress_clips <t>/sources <t>/compressed
```

### 5. gemini_reorder

Gửi cả 40 clip nén (base64, một request) cho Gemini để lên kế hoạch **nhiều video ngắn**, mỗi video một góc
tiếp cận riêng. Gemini chỉ trả về thứ tự cảnh; script kiểm tra quy tắc rồi tự tính timestamp từ `scenelog.json`.

| | |
|---|---|
| Lệnh | `python -m post_process.gemini_reorder <scenelog_json> <clips_dir> <output_json> [--dry-run]` |
| Input | `scenelog_json`: `.../scenelog.json`; `clips_dir`: `.../compressed`; `output_json`: `.../reorder.json` |
| Môi trường | `GEMINI_API_KEY` (bắt buộc), `GEMINI_MODEL` (mặc định `gemini-3.8-flash`) |
| Output | `request.json` (request gửi đi), `gem_response.json` (response mọi lần gọi), `reorder.json` (chỉ khi thành công) — cùng thư mục |
| stdout | `json:<reorder.json>` rồi các dòng `overlap:`, `overlap_video:`, `source_overlap:`, `source_overlap_video:` / `fail` (`--dry-run`: chỉ ghi `request.json`, stdout `json:<request.json>`) |

**Kiểm tra đoạn trùng:** sau khi có kế hoạch hợp lệ, script tìm các đoạn **từ 2 cảnh liên tiếp trở lên** (cùng cảnh,
cùng thứ tự) xuất hiện ở từ hai video trở lên, ví dụ video 1 `1,2,3,4,9` và video 2 `7,2,3,4,19` trùng đoạn `2-3-4`.
Một đoạn nằm ở nhiều video chỉ in **một dòng** kèm mọi video có nó. Thời lượng một đoạn = tổng thời lượng các cảnh
của nó. Mỗi đoạn trùng một dòng `overlap:`, rồi mỗi video một dòng `overlap_video:` (số giây: 3 chữ số thập phân):
```
overlap:<các video, nối bằng _>-<các cảnh, nối bằng _>-<số giây>
overlap_video:<video>-<số giây bị trùng với video khác>_<thời lượng video>

overlap:1_2_3-2_3_4-2.700       video 1, 2 và 3 cùng có đoạn cảnh 2, 3, 4, dài 2.7s
overlap:1_4-10_11-1.733
overlap_video:1-4.433_6.700     video 1: 4.433s trên 6.7s bị trùng (mỗi cảnh tính một lần)
overlap_video:2-2.700_5.500
overlap_video:3-2.700_4.333
overlap_video:4-1.733_4.366     (video không trùng gì: 0.000_...)
```
Không có đoạn trùng nào thì không có dòng `overlap:`, các dòng `overlap_video:` đều là `0.000`.
Đây chỉ là thống kê, không làm job thất bại.

**So với video gốc:** các cảnh có số liền nhau (`n, n+1, …`) đặt cạnh nhau trong một video output là một đoạn giống hệt video
gốc. Mỗi đoạn **từ 2 cảnh trở lên** (và mỗi cảnh đơn dài hơn `REORDER_SOURCE_RUN_MAX_S`) một dòng `source_overlap:`, rồi mỗi video một
dòng `source_overlap_video:`:
```
source_overlap:<video>-<các cảnh, nối bằng _>-<số giây>
source_overlap_video:<video>-<số giây nằm trong các đoạn>_<thời lượng video>_<đoạn dài nhất, kể cả cảnh đơn>

source_overlap:1-4_5-2.833
source_overlap_video:1-2.833_17.466_2.833
source_overlap_video:2-0.000_15.633_2.300
```
Trong `stats.json` → `source_overlaps` có thêm: `level` của từng đoạn (`ok` / `above_target`: trên mức mục tiêu / `too_long`: quá mức
tối đa, chỉ có thể là cảnh đơn), `longest_scenes`, và `source_used_ratio` (video dùng bao nhiêu phần thời lượng video gốc, thứ tự bất kỳ).

**`stats.json`** (`temp/<awemeId>/stats.json`, module `job_stats.py`): bản đầy đủ của các thống kê trên stdout, để xem
lại sau. `split_video` tạo mới file với khóa `long_scenes` (thêm `durations`, `long_seconds`, `total_seconds`);
và `scene_detection` (số cảnh của PySceneDetect, điểm cắt OpenCV thêm vào, các đoạn chuyển mờ,
cảnh dài đã chia);
`gemini_reorder` thêm khóa `overlaps` (`runs`, `per_video` có `shared_ratio`) và `source_overlaps` (so từng video output với
video gốc), xoá hai khóa này khi bắt đầu chạy lại.

Các thống kê này được tóm tắt cho người dùng trong `stats.txt` (bước 10). `flows/code/job_stats.js` và
`flows/code/discord_stats.js` là Code node của workflow n8n cũ, app không dùng.

**Ngữ cảnh:** request có kèm **toàn bộ âm thanh gốc** liền mạch của video (`<job>/input/<awemeId>.mp4`, MP3 mono 48k, đặt trước các clip;
không có file hoặc không có tiếng thì bỏ qua). Gemini chép lời gốc (`source_script`), dịch (`source_script_vi`) và tóm tắt mạch kể
(`source_story`) trước khi lên kế hoạch; ba mục này lưu trong `reorder.json` và được đưa vào prompt của bước 8. Chỉ là ngữ cảnh, không có
timestamp và không bị kiểm tra.

**Mạch lạc:** Gemini chia cảnh thành các chủ đề theo nội dung hình (`topics`), rồi dựng mỗi video thành các cụm cùng chủ đề, giữ các cặp
cảnh liền nhau khi còn trong giới hạn thời lượng. Thống kê từng video (`topic_changes`, `source_neighbours`, các cụm) ở `stats.json` → `coherence`.

**Số video đầu ra:** `REORDER_TARGET_VIDEOS` trong `.env` (hiện là **4**) = tối đa N video, `REORDER_MIN_VIDEOS` (hiện là **3**) = tối thiểu;
để trống = Gemini tự quyết (tối thiểu đủ để dùng hết các cảnh khi `REORDER_USE_ALL_SCENES=1`). N được hạ xuống khi video gốc quá ngắn (cần ít nhất thời lượng tối thiểu mỗi video,
mỗi cảnh dùng tối đa `REORDER_MAX_SCENE_USES` lần, cảnh dài hơn `REORDER_MAX_SHARED_RUN_S` chỉ một lần). Khi N video × thời lượng tối đa không chứa hết video gốc (video gốc dài), vẫn giữ N video và
**bỏ quy tắc dùng hết các cảnh** (Gemini chọn cảnh hay nhất). Các điều chỉnh này ghi trong `reorder.json` → `rules.notes`.

**Thời lượng mỗi video:** `TARGET_VIDEO_S` trong `.env` (mặc định **15**). Khoảng cho phép đi theo mục tiêu:
tối đa = mục tiêu + 5 giây, tối thiểu = mục tiêu − 5 giây. Ví dụ 15 → 10-20s, 10 → 5-15s, 30 → 25-35s.
Mục tiêu phải từ 6 giây trở lên, hoặc **0 = mục tiêu là độ dài video gốc**: khoảng cho phép theo cùng công thức (gốc 49s →
44-54s; thực tế không quá độ dài gốc vì một video không lặp cảnh), không bắt mỗi video dùng đủ mọi cảnh; khi đó bỏ các
quy tắc dùng lại cảnh bên dưới (chỉ cấm hai video giống hệt nhau), số video
`REORDER_TARGET_VIDEOS` được giữ nguyên, không bị hạ. Giá trị dùng thực tế ghi trong `reorder.json` → `rules`
(`full_source`, `target_video_s`, `min_video_s`, `max_video_s`).

**Dùng lại cảnh giữa các video** (`.env`, giá trị dùng thực tế ở `rules` → `max_scene_uses`, `max_shared_ratio`, `max_shared_run_s`):

| Biến | Mặc định | Ý nghĩa |
|---|---|---|
| `REORDER_MAX_SCENE_USES` | 0 | một cảnh dùng trong tối đa bao nhiêu video (luôn bắt buộc); 0 = mọi video đầu ra |
| `REORDER_MAX_SHARED_PERCENT` | 100 | độ đa dạng: hai video dùng chung tối đa bao nhiêu % số cảnh của video ngắn hơn; 100 = không giới hạn |
| `REORDER_MAX_SHARED_RUN_S` | 3 | mỗi đoạn trùng giữa hai video dài tối đa bao nhiêu giây, **luôn áp dụng** dù dùng chung nhiều hay ít; 0 = không giới hạn |
| `REORDER_USE_ALL_SCENES` | 1 | 1 = cố gắng dùng mọi cảnh; 0 = chọn cảnh hay và hợp góc |
| `REORDER_UNUSED_OK_PERCENT` | 10 | Khi `REORDER_USE_ALL_SCENES=1`: % thời lượng video gốc được bỏ sót. App lấy từ admin (Hệ thống → Quy tắc AI) |
| `REORDER_MAX_SWITCH_PERCENT` | 45 | mạch lạc: số chỗ nối đổi chủ đề trong một video, tối đa bao nhiêu %; 100 = không giới hạn |
| `REORDER_KEEP_TOPICS_TOGETHER` | 1 | đã rời một chủ đề thì không quay lại, trừ cụm mở đầu/kết dài không quá 2 cảnh; 0 = tắt |
| `REORDER_SOURCE_RUN_TARGET_S` | 2.7 | trùng với **video gốc**: Gemini được yêu cầu giữ mỗi đoạn cảnh số liền nhau (1, 2, 3…) đặt cạnh nhau dưới mức này |
| `REORDER_SOURCE_RUN_MAX_S` | 3 | mức tối đa chấp nhận của đoạn đó (từ 2 cảnh trở lên), quá thì Gemini phải sửa; áp dụng cả khi `TARGET_VIDEO_S=0`; 0 = không giới hạn |

Đoạn trùng = các cảnh liên tiếp giống nhau, cùng thứ tự, ở cả hai video (một cảnh đứng riêng cũng là một đoạn).
Hai giới hạn độc lập: giây chống hai video có đoạn giống nhau dễ nhận ra; % chống hai video dùng cùng một danh sách cảnh
đảo thứ tự. Video gốc ngắn, khó đủ thời lượng thì tăng % và `REORDER_MAX_SCENE_USES`.

**Ưu tiên khi chỉnh: giảm trùng cảnh giữa các video, nhưng vẫn giữ đủ nội dung.** Mỗi video phải tự đứng được
(mở đầu, các ý chính của góc tiếp cận, kêu gọi mua), không cắt bớt ý chỉ để né trùng.

Quy tắc kiểm tra (sai thì gửi lỗi lại cho Gemini trong cùng cuộc trò chuyện, tối đa `REORDER_MAX_ATTEMPTS` lần gọi, script mặc định 4. App chạy với `GEMINI_ANSWER_ATTEMPTS=1`: mỗi lần chạy bước chỉ gọi 1 lần, lần sau chạy với `--continue` để gửi lại lỗi của kế hoạch trước (`reorder_continue.json`); mỗi bước Gemini chạy tối đa 3 lần cho một link, công tắc `AI_AUTO_RETRY` cho app tự chạy lại; hết lượt thì có thể chạy `--salvage`: không gọi Gemini, chỉ giữ các video đạt mà lần lỗi đã báo qua dòng stderr `salvage:{"good":N,"total":M}`; xem docs/ACME_DECISIONS.md và `post_process/continuation.py`):

- mỗi video trong khoảng cho phép ở trên (mặc định 10-20 giây, mục tiêu 15 giây);
- trong một video mỗi cảnh xuất hiện tối đa một lần;
- từ `REORDER_MIN_VIDEOS` đến `REORDER_TARGET_VIDEOS` video (nếu có đặt; để trống min = đúng số video);
- cố gắng dùng mọi cảnh ít nhất một lần (chỉ khi `REORDER_USE_ALL_SCENES=1`, và trừ khi bị bỏ như trên). Gemini được dặn là *cố gắng*: được bỏ cảnh nếu đưa vào sẽ phạm quy tắc khác. Các cảnh bị sót dài tổng cộng không quá `REORDER_UNUSED_OK_PERCENT`% video gốc (mặc định 10, admin chỉnh ở tab Hệ thống → Quy tắc AI) thì không tính là lỗi, kể cả khi kế hoạch còn lỗi khác. Log và `gem_response.json` (`unused`) ghi các cảnh bị sót;
- mỗi cảnh thuộc đúng một chủ đề (`topics`); từ 10 cảnh trở lên phải có ít nhất 3 chủ đề, không chủ đề nào quá 60% số cảnh;
- số chỗ nối đổi chủ đề không quá `REORDER_MAX_SWITCH_PERCENT`%, và chủ đề đã rời thì không quay lại (`REORDER_KEEP_TOPICS_TOGETHER`);
- mỗi cảnh dùng trong tối đa `REORDER_MAX_SCENE_USES` video;
- hai video dùng chung tối đa `REORDER_MAX_SHARED_PERCENT`% số cảnh của video ngắn hơn;
- mỗi đoạn trùng giữa hai video dài không quá `REORDER_MAX_SHARED_RUN_S` giây;
- trong một video, mỗi đoạn từ 2 cảnh có số liền nhau tăng dần (giống video gốc) dài không quá `REORDER_SOURCE_RUN_MAX_S` giây;
- không nối thẳng hai cảnh trong `jump_cuts.json` (`REORDER_AVOID_JUMP_CUTS=1`, đặt 0 để tắt; job cũ không có file thì bỏ qua);
- Mức suy nghĩ của Gemini ghi rõ trong request (`REORDER_THINKING_LEVEL`, mặc định `medium`; tài khoản Dev chọn được low / medium / high ở hộp Cài đặt xử lý để kiểm thử). Trong một mức Gemini vẫn tự co giãn: đo 17/12 có lần chỉ nghĩ ~2.000 token rồi vi phạm cả 4 video. Vì vậy cuối prompt (và lời nhắc khi gọi lại) có danh sách **tự kiểm tra trước khi trả lời**, chỉ gồm các luật đang bật: thời lượng, lặp scene, đoạn giống video gốc, giật hình, cảnh quay liền bị chia nhỏ, chủ đề, đoạn trùng giữa hai video, scene bị bỏ. Model không nhận mức suy nghĩ (HTTP 400) thì gửi lại một lần không kèm. Không gửi `temperature`: từ Gemini 3.6 Google bỏ qua tham số này.
- các phần của một cảnh quay dài bị chia đều (`stats.json` → `scene_detection.long_shots_split`) chỉ được dùng trong một video thành một khối liền, đúng thứ tự, không rải ra nhiều chỗ (`REORDER_ONE_BLOCK_PER_SHOT=1`, đặt 0 để tắt). Với luật dùng hết cảnh, dùng một phần của nhóm là đủ.

`reorder.json`:
```
{
  "model", "product", "source_script", "source_script_vi", "source_story", "aspects": [...], "topics": [{"name", "scenes"}], "rules": {...},
  "source_scene_count", "source_total_duration", "video_count",
  "videos": [{
    "video_index", "angle", "title", "summary", "key_points": [...],
    "scene_count", "total_duration",
    "scenes": [{"position", "scene_number", "source_file", "src_start", "src_end",
                "duration", "out_start", "out_end", "description", "reason"}]
  }],
  "scene_usage": {"<scene_number>": [<video_index>, ...]}
}
```
Trường lấy từ Gemini: `product`, `aspects`, `angle`, `title`, `summary`, `key_points`, thứ tự cảnh, `description`, `reason`.
Mọi thời gian (`src_*`, `out_*`, `duration`, `total_duration`) do script tính từ `scenelog.json`.
Khi chạy thật, `reorder.json` và `gem_response.json` của lần trước bị xoá trước khi gọi Gemini.

Lệnh apps/api chạy (lần chạy lại thêm `--continue` hoặc `--salvage`, xem quy tắc kiểm tra ở trên):
```
python -m post_process.gemini_reorder <t>/scenelog.json <t>/compressed <t>/reorder.json
```

### 6. remove_captions

Tìm caption nhỏ (dòng chữ cố định của video) bằng OpenCV, không dùng AI. Mặc định (`--mode detect`) **chỉ dò**:
ghi vị trí và thời gian caption của từng clip vào `captions.json`, không encode clip nào. Việc che làm một lần duy
nhất ở bước 10 (tấm kính phụ đề), nên video chỉ encode một lần ít hơn, không bị mờ hai lớp, và tấm kính chỉ cần ôm
khung chữ thật (`text_box`, không đệm). Vùng chữ căn giữa theo khung hình (caption Douyin luôn căn giữa; nếu một
bên bị dính vật sáng thì lấy theo bên gần tâm hơn).

`--mode panel|fill` (cách cũ) che ngay trên clip: tấm kính mờ bo góc (`box`, có đệm, cách mép khung hình ít nhất 3%),
chữ bên dưới được xoá trước khi làm mờ, và ghi clip vào `output_dir`; khi đó bước 7 phải lấy clip từ `clean/`. Caption dài gần hết chiều ngang vẫn được nhận. Khung hình nào không nhận ra được theo dòng chữ (chữ dính vào
vật sáng phía sau) thì bước dự phòng dò mật độ pixel chữ, chỉ trong các hàng của dòng caption (câu ngắn từ 2 chữ).

**Vị trí caption:** dò toàn khung hình (3-95% chiều cao), nên caption ở trên, giữa hay dưới đều được. Mỗi video có một vị trí:
nơi có nhiều clip có chữ nhất, mỗi clip tính theo độ rộng chữ. Không được chọn: vị trí có ở dưới 3 clip hoặc dưới 15% số clip, chữ
hẹp (trung vị dưới 15% bề ngang) hoặc lệch tâm, và chữ không đổi suốt video (tiêu đề/logo cố định, xét khi có từ 5 clip).
Caption 2-3 dòng được nhận là một khối; dòng cạnh một dòng bình thường có thể chỉ có 1 chữ.

**Hai mặt nạ chữ:** mặt nạ thường, và mặt nạ chặt chỉ lấy lõi trắng của chữ (nền sáng và chữ có bóng: hai dòng sát nhau không bị dính thành
một khối). Mỗi video dò bằng cả hai, dùng bên tìm được nhiều dòng caption hơn (bằng nhau thì dùng mặt nạ thường).

**Kích thước vùng chữ:** chiều cao là 1, 2 hoặc 3 dòng tuỳ clip (`rows`), mỗi dòng cao bằng dòng caption (trung vị của các câu bình
thường trong video, dòng cao 1-6% khung hình); chiều dài là của câu bình thường trong clip. **Chữ to nằm trên dòng caption không
được tính là caption**: clip chỉ có chữ to là `"caption": false` và không làm tấm kính to ra, nên phần chữ to
vượt ra ngoài tấm kính vẫn thấy. Chữ overlay ở vị trí khác được giữ nguyên.

| | |
|---|---|
| Lệnh | `python -m post_process.remove_captions <sources_dir> <output_dir> [--mode detect\|panel\|fill] [--preview DIR]` |
| Input | `sources_dir`: `.../sources`; `output_dir`: `.../clean` (phải khác `sources_dir`) |
| Output | `<output_dir>/captions.json`; với `panel\|fill` thêm `<output_dir>/<N>.mp4` (clip có caption thì encode lại, không có thì copy nguyên) |
| stdout | `dir:<output_dir>` / `fail` |
| Thời gian | khoảng 3-4 phút cho 40 clip 4K |

`--mode fill`: chỉ xoá chữ, không có tấm kính. `--preview DIR`: lưu ảnh trước/sau của từng clip (`panel|fill`), hoặc
một khung hình có vẽ khung chữ dò được màu xanh (`detect`).

`captions.json`: `{"mode", "caption_line": {"center_y", "height"}, "frame": {"width", "height"}, "clips": {"<N>.mp4": {"caption", "method", "glyphs_removed", "detection", "box": {"x","y","w","h"}, "text_box": {"x","y","w","h"}, "start", "end", "hits", "rows", "mask_share"}}}`.

Lệnh apps/api chạy:
```
python -m post_process.remove_captions <t>/sources <t>/clean
```

### 7. render_videos

Ghép các cảnh theo `reorder.json`. Một lần chạy xuất cả **bản cuối** (chất lượng gốc) và **bản proxy** (480x854)
để gửi Gemini, cả hai từ `sources/` nên còn caption tiếng Trung (bước 10 che). Hai bản có cùng cảnh, cùng thứ tự, cùng số khung hình.
Mỗi video ghép đủ mọi cảnh, nguyên độ dài (không phải bản tóm tắt).

| | |
|---|---|
| Lệnh | `python -m post_process.render_videos <reorder_json> <clips_dir> <output_dir> [--proxy-dir DIR] [--proxy-clips DIR] [--proxy-height 854] [--prefix TEXT] [--no-audio] [--height PX]` |
| Input | `reorder_json`: `.../reorder.json`; `clips_dir`: `.../sources` (`.../clean` nếu bước 6 chạy `panel\|fill`); `output_dir`: `<job>/output`; `--proxy-dir`: `.../proxy`; `--proxy-clips`: `.../sources`; `--prefix`: `<awemeId>_` |
| Output | `<output_dir>/<prefix>video_<N>.mp4`, `<proxy_dir>/proxy_<prefix>video_<N>.mp4` |
| stdout | dòng 1 `dir:<output_dir>`, dòng 2 `proxy:<proxy_dir>` (khi có `--proxy-dir`) / `fail` |

Kiểm tra: thiếu clip nào (ở cả hai thư mục) thì báo ngay trước khi render; một clip lệch quá 0,25 giây so với
`duration` của cảnh trong kế hoạch (clip sai/hỏng) thì `fail`; video render lệch quá 0,5 giây so với tổng thời lượng
đo thật của các clip (lỗi khi ghép) thì `fail` (không so với `total_duration`: con số này cộng từ CSV, còn mỗi file
clip dài hơn vài ms do đệm AAC, cộng dồn qua nhiều cảnh); tham số đầu không phải file `reorder.json`, hoặc `--proxy-dir` trùng thư mục khác, thì `fail`.
Video được encode lại (H.264 CRF 20 + AAC 192k) để tránh lỗi âm thanh ở chỗ nối. `--no-audio` bỏ âm thanh gốc.

Lệnh apps/api chạy:
```
python -m post_process.render_videos <t>/reorder.json <t>/sources <job>/output --proxy-dir <t>/proxy --proxy-clips <t>/sources --prefix <awemeId>_
```

### 8. gemini_voiceover

Gửi từng proxy (base64, mỗi video một request) cùng thông tin trong `reorder.json` để Gemini viết lời thoại
tiếng Việt: năng động, bán hàng, xưng "mình" - gọi người xem "bạn". Chưa có timestamp.

| | |
|---|---|
| Lệnh | `python -m post_process.gemini_voiceover <reorder_json> <proxy_dir> [--output FILE] [--video N ...] [--rate 4.4] [--dry-run]` |
| Input | `reorder_json`: `.../reorder.json`; `proxy_dir`: `.../proxy` (tìm file `*video_<N>.mp4`) |
| Môi trường | `GEMINI_API_KEY`, `GEMINI_MODEL` |
| Output | `voiceover.json`, `gem_voiceover_response.json` (cạnh `reorder.json`, hoặc cạnh `--output`) |
| stdout | `json:<voiceover.json>` / `fail` (`--dry-run`: ghi `voiceover_request.json`, không gọi Gemini) |

Kiểm tra (sai thì gửi lại cho Gemini, tối đa 3 lần): lời thoại phải **phủ kín video**: tổng âm tiết của phần đọc nằm
trong 85-108% của `thời lượng × --rate` (mục tiêu 95%; `--rate` mặc định 4,4 âm tiết/giây, tốc độ đọc 1 request); mỗi câu phụ đề tối đa 36 ký tự; có `tts_style`.
`--video 2 3`: chỉ viết lại các video đó, giữ nguyên các video khác trong `voiceover.json`.

`voiceover.json`:
```
{
  "model", "product", "style": {"tone", "speaker", "viewer"}, "rate",
  "videos": [{
    "video_index", "proxy_file", "title", "angle", "duration",
    "tts_style",                 câu tiếng Anh hướng dẫn giọng đọc cho Gemini TTS
    "script",                    toàn bộ lời đọc (dạng đọc)
    "subtitle_text",             toàn bộ lời đọc (dạng hiển thị)
    "syllables", "rate", "estimated_speech_s",
    "segments": [{"text": "chỉ 4,7g", "spoken": "chỉ bốn phẩy bảy gam"}]
  }]
}
```
`text` dùng làm phụ đề, `spoken` dùng cho TTS (số, ký hiệu, viết tắt đã viết thành chữ).
Script kiểm tra từng đoạn: `spoken` phải đọc đúng từng chữ tiếng Việt của `text` (chỉ số, ký hiệu, viết tắt, từ
nước ngoài được viết khác). Thừa chữ, bỏ hoặc đổi chữ có dấu thì gửi lại Gemini sửa (tối đa 3 lần), nếu không thì `fail`.

Lệnh apps/api chạy:
```
python -m post_process.gemini_voiceover <t>/reorder.json <t>/proxy
```

### 9. gemini_tts

**Xoay vòng giọng:** mỗi video một giọng khác nhau, bốc ngẫu nhiên từ `GEMINI_TTS_VOICES` (mặc định Puck, Laomedeia,
Sadachbia, Fenrir; Zephyr bị bỏ vì đọc chậm nhất); giọng đã dùng trong vòng thì bỏ ra, hết danh sách mới sang vòng mới. Giọng được gán trước khi
gọi API nên video phải chuyển sang 3.1 vẫn giữ đúng giọng (hai model cùng tên giọng); chạy lại một phần (`--video`) thì
giọng của các video giữ lại được tính là đã dùng. `--voice X` = một giọng cho mọi video.

Đọc lời thoại bằng Gemini TTS, **giọng miền Nam** (câu cố định thêm vào phong cách đọc,
đổi bằng `--accent`). **Mỗi video chỉ 1 request**: mọi câu được đọc liền một lần (ngữ điệu liền mạch).
Gemini TTS không trả timestamp, nên script tìm ranh giới câu: chọn **cùng lúc** bộ khoảng lặng cho khoảng dừng
dài nhất và tốc độ đọc đều nhất giữa các câu (quy hoạch động; chọn từng chỗ gần vị trí dự kiến hay lấy nhầm chỗ ngắt
hơi giữa câu, làm phụ đề hiện sớm hơn giọng). Xét cả khoảng lặng rất ngắn (≥10ms): TTS hay đọc liền
hai câu, thiếu một chỗ ngắt là các câu ở giữa lệch dây chuyền. Không bộ nào hợp lý (câu quá ngắn, tốc độ bất thường) thì chia theo số âm tiết;
cách đã dùng ghi ở `split` (`silence` / `proportional` / `single`). Sau đó cắt khoảng lặng hai đầu, giọng bắt đầu sau 0,15s.

**Model và dự phòng:** `gemini-3.8-flash-tts` trước; khi nó báo **hết hạn mức ngày** thì chuyển **ngay** sang
`gemini-3.1-flash-tts-preview` cho video đó và các video sau. Cả hai đều hết thì dừng: `E_QUOTA_DAILY` (kèm
`retry_after` ngắn nhất), giữ các video đã xong, dòng cuối stderr ghi các video cần chạy lại (`--video ...`).
3.8 nhận phong cách qua trường riêng và thẻ `<short pause>` giữa các câu; 3.1 nhận phong cách viết trước văn bản,
các câu xuống dòng, và trả âm thanh PCM thô (script tự xử lý). `tts.json` ghi model đã dùng cho từng video.

| | |
|---|---|
| Lệnh | `python -m post_process.gemini_tts <voiceover_json> <output_dir> [--voice Puck] [--model M] [--fallback-model M] [--accent TEXT] [--video N ...] [--lead 0.15] [--max-speedup 1.15]` |
| Input | `voiceover_json`: `.../voiceover.json`; `output_dir`: `.../voice` |
| Môi trường | `GEMINI_API_KEY`; `GEMINI_TTS_MODEL` (mặc định `gemini-3.8-flash-tts`); `GEMINI_TTS_FALLBACK_MODEL` (mặc định `gemini-3.1-flash-tts-preview`, để trống = không dự phòng); `GEMINI_TTS_RPM` (mỗi model, mặc định 10); `GEMINI_TTS_VOICES` (danh sách giọng xoay vòng); `GEMINI_TTS_ACCENT` (câu yêu cầu giọng vùng miền, để trống = không) — tất cả trong `.env`, tham số dòng lệnh được ưu tiên hơn |
| Output | `<output_dir>/voice_video_<N>.wav` (24 kHz mono, bắt đầu từ giây 0 của video); `tts.json` cạnh `voiceover.json` |
| stdout | `json:<tts.json>` / `fail` (video nào lỗi thì bỏ, các video còn lại vẫn được ghi) |
| Thời gian | khoảng 7-10 giây mỗi video |

**Không để khoảng lặng ở cuối:** giọng đọc ngắn hơn video thì nới các khoảng nghỉ giữa các câu (tối đa +0,35s mỗi chỗ,
chỉ khi tách câu bằng khoảng lặng), rồi đọc chậm lại một chút (không chậm hơn 0,92x), để giọng kết thúc khoảng 0,25s
trước khi hết video (`added_pause`, `speed` trong `tts.json`).
Khớp độ dài: giọng đọc dài hơn video (trừ 0,1s cuối) thì tăng tốc giữ nguyên cao độ (`atempo`), tối đa `--max-speedup`
(1,15x). Nếu tăng tốc tối đa vẫn không đủ (giọng đọc chậm), video được **đọc lại 1 lần** bằng cùng giọng với yêu cầu
đọc nhanh hơn (tốn thêm 1 request), giữ bản ngắn hơn (`faster_retry` trong `tts.json`); vẫn dài quá thì `E_TOO_LONG`,
stderr gợi ý chạy lại `gemini_voiceover --video N --rate <tốc độ đo được>`.
Tốc độ toàn bài bất thường (đọc sót/lặp chữ) thì hỏi lại 1 lần, vẫn sai thì `E_NO_OUTPUT`.
Request giãn cách theo `GEMINI_TTS_RPM`; 429 theo phút và lỗi 400 "audio stream could not be completed ... retry"
thì chờ rồi thử lại. Hạn mức Tier 1: 100 request/ngày mỗi model, tức khoảng 100 video/ngày với 3.8 (+ dự phòng 3.1);
đặt lại lúc 0 giờ giờ Thái Bình Dương (15:00 giờ Việt Nam).

`tts.json`:
```
{
  "model", "fallback_model", "voices", "accent", "sample_rate", "audio_dir",
  "videos": [{
    "video_index",
    "voice",            giọng đã gán cho video này (xoay vòng)
    "model",            model đã thật sự dùng cho video này
    "split",            silence | proportional | single: cách tìm ranh giới câu
    "audio_file", "video_duration", "speech_duration",
    "speed",            hệ số tăng tốc đã áp dụng (1.0 = không)
    "measured_rate",    âm tiết/giây đo được
    "segments": [{"index", "text", "spoken", "start", "end"}]    giây, theo thời gian video
  }]
}
```

Lệnh apps/api chạy:
```
python -m post_process.gemini_tts <t>/voiceover.json <t>/voice
```

### 10. compose_videos

Ghép giọng đọc và phụ đề tiếng Việt vào video cuối (bước 7). Âm thanh gốc bị bỏ (mặc định).
Video nhỏ hơn 4K được **phóng lên 2160x3840** (lanczos, `--height 3840` mặc định; không bao giờ thu nhỏ;
`--height 0` giữ nguyên). Tấm kính và chữ được vẽ sau khi phóng nên vẫn nét; vùng che chữ Trung trong
`captions.json` (toạ độ theo clip gốc, `frame`) được nhân theo tỉ lệ. Phóng to không thêm chi tiết, file nặng hơn khoảng 3 lần.
Phụ đề: chữ trắng đậm (Noto Sans Bold) có bóng, hiện đúng `start`-`end` của từng câu trong `tts.json`,
đặt giữa một tấm kính mờ (hình chữ nhật bo góc, căn giữa khung hình, trên dòng caption).
Video có cảnh caption 2 dòng thì tấm kính cao đủ 2 dòng suốt video (kích thước cố định).
- **Kích thước cố định cho cả video** (không phóng to thu nhỏ): chiều dài lớn nhất và chiều cao lớn nhất trong số
  nền của các câu tiếng Việt và vùng chữ Trung trong các cảnh của video (lấy từ `captions.json` + `reorder.json`).
- Đệm quanh chữ Việt: mỗi bên 0,5 x cỡ chữ, trên/dưới 0,25 x cỡ chữ, nên tấm kính chỉ vừa với chữ Trung và chữ Việt.
- **Che luôn chữ Trung** (`captions.json` mode `detect`): vùng chữ Trung là `text_box` + lề an toàn 0,15 x chiều cao
  dòng caption (viền/bóng chữ), không đệm thêm, luôn cách mép khung hình ít nhất 3%. Kính được làm mờ mạnh (0,85 x chiều cao dòng caption, như tấm che cũ)
  để chữ không ánh qua; hiện cả khi `--no-subtitles`. Thiếu `reorder.json` thì `fail`.
- Với `captions.json` mode `panel|fill` (cách cũ), tấm kính phủ lên tấm che cũ (`box` + 0,3% chiều cao) để không lộ mép.
- **Hiện suốt video**, từ khung đầu đến khung cuối; giữa hai câu chỉ ẩn chữ, tấm kính vẫn còn.
- Kính được giảm độ bão hoà màu (40%) để màu của caption (ví dụ chữ vàng) không ánh qua.
- **Chữ nằm giữa tấm kính theo chiều dọc**, căn theo thân chữ (chiều cao chữ hoa), không tính dấu phía trên và đuôi
  chữ phía dưới, nên nhìn cân.
- Độ rộng chữ được đo bằng chính font; câu quá dài (hơn 90% chiều ngang) thì thu nhỏ chữ, không dưới 1,8% chiều cao.

| | |
|---|---|
| Lệnh | `python -m post_process.compose_videos <tts_json> <videos_dir> <output_dir> [--reorder FILE] [--captions FILE] [--music FILE] [--music-volume 0.12] [--original-volume 0] [--tint dark\|light] [--no-subtitles] [--video N ...] [--height 3840]` |
| Input | `tts_json`: `.../tts.json`; `videos_dir`: `<job>/output` (tìm `*video_<N>.mp4`); `output_dir`: `<job>/output/final` (phải khác `videos_dir`). Mặc định đọc `reorder.json` cạnh `tts.json` và `clean/captions.json` |
| Output | `<output_dir>/<tên file như video vào>`: H.264 CRF 20 + AAC 192k, đúng độ dài video vào; `<output_dir>/stats.txt` |
| stdout | `dir:<output_dir>` / `fail` |
| Thời gian | khoảng 1 phút 10 giây cho 4 video 4K |

**`stats.txt`** (`final_report.py`): ghi sau khi ghép xong mọi video, cho người đăng video đọc (tiếng Việt, UTF-8). Gồm tóm tắt
từng video ổn hay cần xem lại, tiêu đề gợi ý, thời lượng, đoạn trùng dài nhất với video gốc và với từng video khác, lời thoại,
và cảnh báo: đoạn trùng video gốc quá dài, thiếu file. Lỗi khi ghi file này chỉ ghi log,
không làm job thất bại. Trang Results của apps/web hiện và cho tải file này. Ghi lại cho job cũ: `python -m post_process.final_report <tts_json> <final_dir>` (stdout `txt:<đường dẫn>` / `fail`).

Tuỳ chọn âm thanh: `--music <awemeId>.mp3` thêm nhạc nền (lặp, mờ dần 1 giây cuối) ở `--music-volume`;
`--original-volume 0.1` giữ tiếng gốc nhỏ. `--tint light` dùng kính sáng (mặc định `dark` để chữ trắng dễ đọc).

Lệnh apps/api chạy (cộng thêm cờ từ form: nhạc nền, âm lượng, kính, phụ đề…):
```
python -m post_process.compose_videos <t>/tts.json <job>/output <job>/output/final --prefix <awemeId>_
```

## Cấu hình liên quan

| Ở đâu | Gì |
|---|---|
| `.env` | `GEMINI_API_KEY` (chỉ khi chạy tay; app truyền key của profile hoặc key Acme), `GEMINI_MODEL` (bước 5, 8); `SCENE_MAX_S`, `SCENE_PART_S`, `SCENE_TRIM_S` (bước 3); `REORDER_TARGET_VIDEOS`, `TARGET_VIDEO_S`, `REORDER_MAX_SCENE_USES`, `REORDER_MAX_SHARED_PERCENT`, `REORDER_MAX_SHARED_RUN_S`, `REORDER_SOURCE_RUN_TARGET_S`, `REORDER_SOURCE_RUN_MAX_S`, `REORDER_AVOID_JUMP_CUTS`, `REORDER_ONE_BLOCK_PER_SHOT`, `REORDER_MIN_VIDEOS`, `REORDER_USE_ALL_SCENES`, `REORDER_MAX_SWITCH_PERCENT`, `REORDER_KEEP_TOPICS_TOGETHER`, `REORDER_THINKING_LEVEL` (low / medium / high, mặc định medium; rỗng = để model tự chọn; trong app chỉ tài khoản Dev chọn được), `REORDER_MAX_ATTEMPTS` (bước 5, chạy tay; app dùng `GEMINI_ANSWER_ATTEMPTS=1`); `GEMINI_TTS_MODEL`, `GEMINI_TTS_FALLBACK_MODEL`, `GEMINI_TTS_RPM`, `GEMINI_TTS_VOICES`, `GEMINI_TTS_ACCENT` (bước 9). Đổi `.env` thì phải tạo lại container `api` |
| Form chạy mới | Tham số trong `packages/shared/src/params.ts` (số video, thời lượng, giọng đọc, nhạc…) ghi đè `.env` cho từng run; key Gemini / Apify lấy từ profile, không từ `.env` |
| `apps/api/Dockerfile` | Node 24 Alpine, ffmpeg, font Noto, Python + OpenCV/numpy từ `apk`, thư viện còn lại theo `uv.lock` trong `/opt/venv`, `post_process` ở `/app/post_process` |
| `docker-compose.yml` | service `api`: `./media` -> `/data/media` |
| Hằng số đầu mỗi script | ngưỡng quy tắc (thời lượng video, số lần dùng cảnh, kích thước caption, tốc độ đọc…) |

## Chi phí Gemini tham khảo (job 19: video gốc 51 giây, 40 cảnh)

| Bước | Số request | Token mỗi request |
|---|---|---|
| 5. gemini_reorder | 1 (+ tối đa 2 lần sửa) | khoảng 39.000 (video 22.000, suy nghĩ 12.000) |
| 8. gemini_voiceover | 1 mỗi video (3-4 video) | khoảng 8.000-9.000 |
| 9. gemini_tts | 1 mỗi video | khoảng 300-350 (chữ ~80 + âm thanh ~250); giới hạn 100 request/ngày mỗi model (Tier 1) |

## Hạn chế đã biết

- `split_video`: chuyển cảnh kiểu trượt, zoom, xoay không được dò riêng; mờ ra đen rồi sáng lại có thể chỉ bắt được một nửa.
- `remove_captions`: caption chữ trắng trên nền rất sáng, ít tương phản có thể bị sót; mỗi video chỉ có một
  vị trí caption (video đổi vị trí caption giữa chừng thì chỉ che vị trí chính); chữ overlay ở vị trí khác
  dòng caption, và chữ to trên dòng caption, không được tính vào vùng che (cố ý).
- `gemini_voiceover`: tên thương hiệu có thể được đọc không nhất quán (ví dụ "iKF"). Tốc độ đọc mặc định 3,9 âm tiết/giây
  đo với giọng Puck; thực tế dao động 3,4-4,7 tuỳ câu, nên `gemini_tts` có bước tăng tốc nhẹ để khớp.
- `gemini_tts`: ranh giới câu được đoán từ khoảng lặng (hoặc chia theo âm tiết khi không đoán được), nên phụ đề có thể
  lệch vài phần mười giây; bản dự phòng 3.1 là model preview, giọng có thể khác 3.8 dù cùng tên giọng.
- `render_videos`: bản ở `output/` vẫn còn caption và âm thanh gốc tiếng Trung; bản hoàn chỉnh ở `output/final/` thì không.
- `compose_videos`: tấm kính cố định theo câu/vùng che lớn nhất của video nên câu ngắn có thể có nhiều khoảng trống;
  chữ overlay lớn của video gốc vẫn còn: có thể nằm sát tấm kính, hoặc lộ phía trên/dưới khi nằm trên dòng caption.
