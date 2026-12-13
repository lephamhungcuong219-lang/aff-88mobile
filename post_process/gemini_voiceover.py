#!/usr/bin/env python3
"""Ask Gemini to write the Vietnamese voice-over of every planned video.

Usage:
    python gemini_voiceover.py <reorder_json> <proxy_dir> [--output FILE] [--video N ...]
                               [--rate SYLLABLES_PER_S] [--dry-run]

For every video in reorder.json, its proxy <proxy_dir>/*video_<N>.mp4 (the light
copy with the original captions, from render_videos.py --proxy-dir) is sent to
Gemini inline, together with what the planning step already knows: product,
aspects, the speech and story of the source video ("source_script", "source_story" in
reorder.json; older plans have none), the video's angle/title/summary/key_points and its
scene list with timings. One request per video.

Gemini returns the voice-over as short subtitle-sized segments (no timestamps
yet), each in two forms:
    text    what is shown as subtitle ("chỉ 4,7g")
    spoken  what the TTS reads, numbers and units in words ("chỉ bốn phẩy bảy gam")
plus a speaking-style instruction for Gemini TTS.

The script checks every answer and sends the problems back to Gemini (same
conversation) to fix, up to ANSWER_ATTEMPTS times (GEMINI_ANSWER_ATTEMPTS wins; the app sets 1):
    - spoken length fits the video: TARGET_FILL of duration x --rate syllables,
      between MIN_FILL and MAX_FILL
    - every segment's text fits a subtitle line (MAX_SEGMENT_CHARS)
    - every segment's spoken says exactly its text (spoken_mismatch): only numbers,
      symbols, abbreviations and foreign words may be written differently; a Vietnamese
      word changed, dropped or added means the voice says something the subtitle does not
    - no empty segment

Style: energetic sales voice, "mình" (speaker) - "bạn" (viewer).

A video that still breaks the rules does not stop the others: they are written, then the
run fails with E_INVALID_ANSWER. With --continue (the app, see continuation.py) the next run
keeps the videos already accepted for the same request and sends the problems of the others
back in their conversation (voiceover_continue.json). A failed run reports how many videos
are accepted ("salvage:" line); --salvage writes voiceover.json with only those, no Gemini call.

Files (next to reorder.json unless --output):
    voiceover.json               the voice-over of every video (with --video, only
                                 those videos are replaced, the others are kept)
    gem_voiceover_response.json  raw Gemini responses of every attempt
    voiceover_continue.json      last answer + problems of the videos that failed (for --continue)

Environment: GEMINI_API_KEY (required), GEMINI_MODEL (optional).

Stdout: 'json:<absolute voiceover.json>' on success, or exactly 'fail'.
Stderr: progress; a failure is one line "[gemini_voiceover] <CODE>: <message>" with the codes
        of gemini_errors.py (E_QUOTA_DAILY is reported at once, without retrying).
Exit code: 0 for success, 1 for failure.
"""

import argparse
import base64
import difflib
import json
import os
import re
import sys
import unicodedata
from pathlib import Path

try:  # python -m post_process.gemini_voiceover
    from post_process.gemini_errors import E_AUTH, E_INVALID_ANSWER, E_UNEXPECTED, GeminiError, format_error
    from post_process.gemini_reorder import (DEFAULT_MODEL, KEY_PLACEHOLDER, MAX_INLINE_BYTES,
                                             ReorderError, call_gemini, extract_answer, write_json)
    from post_process.continuation import answer_attempts, fingerprint, load_state, report_salvage, save_state
    from post_process.errors import E_NO_GOOD_VIDEOS
except ImportError:  # python post_process/gemini_voiceover.py
    from gemini_errors import E_AUTH, E_INVALID_ANSWER, E_UNEXPECTED, GeminiError, format_error
    from gemini_reorder import (DEFAULT_MODEL, KEY_PLACEHOLDER, MAX_INLINE_BYTES,
                                ReorderError, call_gemini, extract_answer, write_json)
    from continuation import answer_attempts, fingerprint, load_state, report_salvage, save_state
    from errors import E_NO_GOOD_VIDEOS

DEFAULT_RATE = 4.4        # Vietnamese syllables per second when gemini_tts reads a whole video in one
                          # request: ~3.8 (Zephyr, Laomedeia) to ~4.5 (Puck); gemini_tts speeds up
                          # a slow voice (max 1.15x) and stretches a fast one, so the middle is safest
TARGET_FILL = 0.95        # the voice must fill the video from start to end (no silent ending)
MIN_FILL, MAX_FILL = 0.85, 1.08  # gemini_tts stretches pauses / speeds up slightly to fit exactly
MAX_SEGMENT_CHARS = 36    # one subtitle line
CLIP_FPS = 4              # proxy frames per second Gemini looks at
ANSWER_ATTEMPTS = answer_attempts(3)

PROMPT = """\
Bạn là copywriter viết lời thoại cho video bán hàng ngắn trên TikTok/Douyin, thị trường Việt Nam.

Video đính kèm dài {duration:.1f} giây, được dựng lại từ một video gốc tiếng Trung giới thiệu sản phẩm.
Chữ tiếng Trung trên màn hình và giọng tiếng Trung trong video là của bản gốc: dùng chúng để hiểu
sản phẩm, KHÔNG dịch từng câu. Video mới sẽ được lồng giọng tiếng Việt và phụ đề tiếng Việt.

Thông tin đã phân tích từ video gốc:
- Sản phẩm: {product}
- Các khía cạnh video gốc thể hiện: {aspects}
- Góc tiếp cận của video này: {angle}
- Tiêu đề gợi ý: {title}
- Ý tưởng dựng: {summary}
- Ý chính cần nói: {key_points}
{source_context}
Các cảnh theo thứ tự (giây trong video này):
{scenes}

NHIỆM VỤ: viết lời thoại tiếng Việt cho video này.
Phong cách: năng động, hào hứng, kiểu review bán hàng TikTok Shop. Người nói xưng "mình", gọi người xem là "bạn".
Cấu trúc: câu mở đầu thật cuốn hút trong 2 giây đầu, phần chính bám theo góc tiếp cận và các ý chính,
kết thúc bằng một câu kêu gọi ngắn (ví dụ rủ bạn bấm vào giỏ hàng / xem thêm).
Lời thoại nên đi cùng nhịp với hình: nói về chi tiết nào thì cố gắng rơi vào lúc cảnh đó đang chiếu.

QUY TẮC BẮT BUỘC (sẽ được kiểm tra tự động):
- Độ dài: lời thoại phải phủ kín video từ đầu đến cuối, không để khoảng lặng ở cuối.
  Phần "spoken" của tất cả các đoạn cộng lại khoảng {target} âm tiết
  (tối thiểu {min_syl}, tối đa {max_syl}); mỗi chữ cách nhau bởi dấu cách là một âm tiết.
- Chia lời thoại thành các đoạn ngắn để làm phụ đề: mỗi "text" tối đa {max_chars} ký tự,
  ngắt ở chỗ ngắt hơi tự nhiên, không cắt giữa một cụm từ.
- "text": dạng hiển thị phụ đề, viết số và đơn vị gọn (4,7g, -56dB, LDAC).
- "spoken": CHÍNH XÁC từng chữ của "text", chỉ khác ở chỗ số, ký hiệu, đơn vị, chữ viết tắt và từ nước ngoài
  được viết ra đúng như sẽ đọc (ví dụ "4,7g" -> "bốn phẩy bảy gam", "-56dB" -> "âm năm mươi sáu đề xi ben",
  "ANC" -> "a en xê"). Tên thương hiệu đọc theo cách người Việt hay đọc.
  KHÔNG thêm, bớt hay đổi bất kỳ chữ tiếng Việt nào: người xem nghe "spoken" và đọc "text" cùng lúc,
  khác một chữ là lệch. Cần dài hơn thì viết thêm đoạn mới, không kéo dài "spoken".
- Chỉ dùng thông tin có trong video (hình, chữ, lời nói). Không bịa thông số, không hứa hẹn quá mức.
- Số liệu (thông số, thời gian, phiên bản) và tên sản phẩm phải ĐÚNG NHƯ lời gốc hoặc chữ trên hình, không thêm bớt số 0
  hay dời dấu thập phân. "Tiêu đề gợi ý" và "Ý chính" ở trên mà khác lời gốc thì theo lời gốc. Không chắc thì không nêu con số.
- BẢN ĐỊA HOÁ cho người xem Việt Nam (xem mục bên dưới).
- "tts_style": một câu tiếng Anh mô tả cách đọc cho máy đọc (Gemini TTS), ví dụ
  "Speak Vietnamese in an upbeat, energetic, friendly sales tone, fairly fast."

BẢN ĐỊA HOÁ (bắt buộc, áp dụng cho cả "text" lẫn "spoken"):
Lời thoại phải nghe như một người Việt đang review cho người Việt, KHÔNG như bản dịch từ tiếng Trung.
Video gốc làm cho người xem Trung Quốc nên đầy chi tiết chỉ người Trung mới hiểu. Với MỖI chi tiết như vậy, tự hỏi:
"người Việt lướt TikTok nghe câu này có hiểu ngay và thấy tự nhiên không?". Nếu không: đổi sang thứ tương đương
quen thuộc ở Việt Nam; không có thứ tương đương thì nói chung chung hoặc bỏ. Các nhóm hay gặp (chỉ là ví dụ, không phải
danh sách đủ, gặp trường hợp khác cũng xử lý theo cùng tinh thần):
- Tiền và giá: không bao giờ nói tệ, nhân dân tệ, RMB, "khối", "hào", không quy đổi tỷ giá, không nêu giá cụ thể.
  Câu so sánh giá thì giữ ý so sánh nhưng quy về mức người Việt hình dung được, nói phỏng chừng:
  "giá mềm hơn cả tai nghe nghìn tệ" -> "giá mềm hơn cả tai nghe vài triệu"; "chưa tới trăm tệ" -> "chưa tới vài trăm nghìn";
  "vài chục tệ" -> "giá chỉ bằng ly trà sữa" hoặc "giá cực mềm"; "đồ xịn mấy vạn tệ" -> "đồ xịn cả chục triệu".
- Cách đếm số kiểu Trung: không dùng "vạn", "ức"; nói theo nghìn, triệu, tỷ (1 vạn = 10 nghìn).
- Đơn vị đo truyền thống của Trung Quốc (cân 斤 = 0,5 kg, lạng 两 = 50 g, thước 尺, tấc 寸, "bình" 平 = mét vuông...):
  đổi sang kg, g, cm, m² và quy đổi CHÍNH XÁC; không chắc thì không nêu con số.
- Sàn, app, dịch vụ chỉ có ở Trung Quốc (Taobao, Tmall, JD, Pinduoduo, Xiaohongshu, WeChat, Alipay, Weibo, Douyin,
  Meituan...): không nhắc tên; nói chung "các sàn", "giỏ hàng", "app" hoặc "TikTok Shop" khi rủ mua.
- Ngày hội mua sắm, lễ tết riêng của Trung Quốc (618, Song 11 / ngày độc thân, 520, Thất tịch, Song 12...):
  đổi sang dịp quen thuộc ở Việt Nam (sale giữa năm, sale 11/11, Valentine, Tết...) hoặc bỏ.
- Khí hậu, địa lý, đời sống: "mùa đông phương Bắc lạnh khô", "sưởi sàn", tên thành phố Trung Quốc, ký túc xá đại học,
  kỳ thi gaokao, tàu điện ngầm giờ cao điểm... -> bối cảnh Việt Nam (trời nóng ẩm, mùa mưa, đi xe máy, ở trọ, đi làm văn phòng)
  hoặc nói chung. Chỉ đổi BỐI CẢNH, không bịa thêm công dụng mà video không cho thấy.
- Tiếng lóng, meme, thành ngữ mạng Trung (yyds, 绝绝子, 打工人, 种草, 拔草, 智商税, 平替...): dùng cách nói tương đương
  của giới trẻ Việt ("đỉnh của chóp", "dân văn phòng", "mê", "chốt đơn", "tiền mất tật mang", "bản thay thế giá rẻ"),
  không dịch nghĩa đen.
- Chuẩn, chứng nhận, quy định chỉ có ở Trung Quốc (3C, 国标...), tên người nổi tiếng hay KOL Trung Quốc: bỏ, hoặc nói chung
  "đạt chuẩn an toàn" nếu video có cho thấy.
- Xưng hô, cách nói kiểu Trung ("các bảo bối", "gia đình ơi" (家人们), "thân", "tiểu tiên nữ"): đổi sang cách xưng "mình" - "bạn"
  đã nêu ở trên, hoặc "mọi người", "các bạn".
Bản địa hoá KHÔNG được làm sai thông số kỹ thuật của sản phẩm (dung lượng pin, thời gian dùng, kích thước, công suất...):
những con số đó giữ nguyên như lời gốc, chỉ đổi đơn vị khi là đơn vị kiểu Trung.
"""

FIX_PROMPT = """\
Lời thoại vừa rồi chưa đạt:
{problems}

Hãy sửa lại và trả về TOÀN BỘ lời thoại theo đúng schema. Nhắc lại: tổng "spoken" khoảng {target} âm tiết
(từ {min_syl} đến {max_syl}), mỗi "text" tối đa {max_chars} ký tự, và "spoken" giữ đúng từng chữ tiếng Việt
của "text" (chỉ số, ký hiệu, viết tắt, từ nước ngoài được viết thành cách đọc), và mọi chi tiết chỉ người Trung Quốc
mới hiểu (tiền tệ, sàn, đơn vị, dịp lễ, tiếng lóng...) đã được bản địa hoá cho người Việt.
"""

RESPONSE_SCHEMA = {
    "type": "OBJECT",
    "properties": {
        "tts_style": {"type": "STRING", "description": "English speaking-style instruction for Gemini TTS"},
        "segments": {
            "type": "ARRAY",
            "items": {
                "type": "OBJECT",
                "properties": {
                    "text": {"type": "STRING", "description": "Phụ đề hiển thị"},
                    "spoken": {"type": "STRING", "description": "Cách đọc, số và ký hiệu viết thành chữ"},
                },
                "required": ["text", "spoken"],
                "propertyOrdering": ["text", "spoken"],
            },
        },
    },
    "required": ["tts_style", "segments"],
    "propertyOrdering": ["tts_style", "segments"],
}


def log(message: str) -> None:
    print(f"[gemini_voiceover] {message}", file=sys.stderr)


def syllables(text: str) -> int:
    """Vietnamese syllables ~ space-separated words that contain a letter or digit."""
    return sum(1 for word in text.split() if re.search(r"\w", word))


def words(text: str) -> list[str]:
    return re.findall(r"\w+", unicodedata.normalize("NFC", text).lower())


def spoken_mismatch(text: str, spoken: str) -> list[str]:
    """How spoken differs from text in content, as readable notes; [] when it says the same.

    The two are aligned word by word. Allowed: a text word written another way in spoken
    when the text word is plain ASCII (a number, unit, abbreviation, brand or foreign word:
    "360" -> "ba trăm sáu mươi", "retro" -> "re-tro"). Not allowed: spoken words added where
    the text has nothing, and a Vietnamese word (with diacritics) changed or dropped. A plain
    Vietnamese word without diacritics ("hay", "tai") replaced by another is not caught."""
    t, s = words(text), words(spoken)
    notes = []
    for op, i1, i2, j1, j2 in difflib.SequenceMatcher(None, t, s, autojunk=False).get_opcodes():
        if op == "insert":
            notes.append(f"thừa \"{' '.join(s[j1:j2])}\"")
        elif op in ("delete", "replace") and any(not w.isascii() for w in t[i1:i2]):
            said = " ".join(s[j1:j2])
            notes.append(f"\"{' '.join(t[i1:i2])}\" " + (f"thành \"{said}\"" if said else "bị bỏ"))
    return notes


def budget(duration: float, rate: float) -> dict:
    full = duration * rate
    return {
        "target": int(round(full * TARGET_FILL)),
        "min_syl": int(full * MIN_FILL),
        "max_syl": int(full * MAX_FILL),
        "max_chars": MAX_SEGMENT_CHARS,
    }


def find_proxy(proxy_dir: Path, index: int) -> Path:
    matches = sorted(p for p in proxy_dir.glob(f"*video_{index}.mp4") if p.is_file())
    if len(matches) != 1:
        found = ", ".join(p.name for p in matches) or "none"
        raise ReorderError(f"Expected one proxy for video {index} in {proxy_dir} (*video_{index}.mp4), found: {found}")
    return matches[0]


def source_context(plan: dict) -> str:
    """What the source video says, as context for the prompt; "" when the plan has none."""
    script = str(plan.get("source_script") or "").strip()
    vietnamese = str(plan.get("source_script_vi") or "").strip()
    story = str(plan.get("source_story") or "").strip()
    lines = []
    if story:
        lines.append(f"- Mạch kể của video gốc: {story}")
    if script:
        lines.append(f"- Toàn bộ lời gốc của CẢ video gốc: {script}")
    if vietnamese:
        lines.append(f"- Bản dịch lời gốc: {vietnamese}")
    if not lines:
        return ""
    return ("\n".join(lines) + "\n  (Chỉ để hiểu sản phẩm và lấy đúng số liệu. KHÔNG dịch lại từng câu, KHÔNG kể theo thứ tự này: "
            "video của bạn\n  chỉ dùng một phần cảnh, hãy nói về đúng những cảnh đang có.)\n")


def build_request(plan: dict, video: dict, proxy: Path, limits: dict) -> dict:
    scenes = "\n".join(
        f"  {s['out_start']:.1f}-{s['out_end']:.1f}s: {s.get('description') or '(không mô tả)'}"
        for s in video.get("scenes", [])
    )
    prompt = PROMPT.format(
        duration=float(video.get("total_duration") or 0),
        product=plan.get("product") or "(chưa rõ)",
        aspects="; ".join(plan.get("aspects") or []) or "(chưa rõ)",
        angle=video.get("angle") or "(chưa rõ)",
        title=video.get("title") or "(chưa rõ)",
        summary=video.get("summary") or "(chưa rõ)",
        key_points="; ".join(video.get("key_points") or []) or "(tự chọn từ nội dung video)",
        source_context=source_context(plan),
        scenes=scenes or "  (không có)",
        **limits,
    )
    raw = proxy.read_bytes()
    if len(raw) * 4 // 3 > MAX_INLINE_BYTES:
        raise ReorderError(f"Proxy too large to send inline: {proxy} ({len(raw) / 1e6:.1f} MB)")
    return {
        "contents": [{"role": "user", "parts": [
            {"inlineData": {"mimeType": "video/mp4", "data": base64.b64encode(raw).decode("ascii")},
             "videoMetadata": {"fps": CLIP_FPS}},
            {"text": prompt},
        ]}],
        "generationConfig": {
            "responseMimeType": "application/json",
            "responseSchema": RESPONSE_SCHEMA,
            "temperature": 0.9,
        },
    }


# Chi tiết kiểu Trung Quốc còn sót lại trong lời thoại (xem BẢN ĐỊA HOÁ trong PROMPT). Chỉ bắt những chỗ chắc chắn sai:
# "tệ" một mình còn là "dở" ("không tệ chút nào") nên chỉ bắt khi đi với số / nghìn / trăm...
_NUMBER_WORD = r"(?:\d[\d.,]*|một|hai|ba|bốn|năm|sáu|bảy|tám|chín|mười|mươi|chục|trăm|nghìn|ngàn|vạn|mấy|vài)"
LOCALIZATION_CHECKS = [
    (re.compile(rf"\b{_NUMBER_WORD}\s+tệ\b|nhân dân tệ|\b(?:RMB|CNY|NDT)\b|[¥￥元块]", re.IGNORECASE),
     "đang nói giá bằng tiền Trung Quốc; quy về mức giá người Việt hình dung được (vd. \"tai nghe nghìn tệ\" -> "
     "\"tai nghe vài triệu\") hoặc nói \"giá cực mềm\""),
    (re.compile(rf"\b{_NUMBER_WORD}\s+vạn\b|\bvạn\s+tệ\b|[万亿]", re.IGNORECASE),
     "đang đếm số kiểu Trung Quốc (vạn); nói theo nghìn / triệu / tỷ"),
    (re.compile(r"\b(?:taobao|tmall|pinduoduo|xiaohongshu|wechat|weixin|alipay|weibo|douyin|meituan|jd\.com"
                r"|đào bảo|thiên miêu|tiểu hồng thư|kinh đông)\b", re.IGNORECASE),
     "đang nhắc sàn / app của Trung Quốc; nói chung \"các sàn\", \"giỏ hàng\" hoặc \"TikTok Shop\""),
    (re.compile(r"\b(?:song thập nhất|song 11|lễ độc thân|thất tịch|gaokao)\b", re.IGNORECASE),
     "đang nhắc dịp / bối cảnh riêng của Trung Quốc; đổi sang dịp quen thuộc ở Việt Nam hoặc bỏ"),
]


def localization_problems(text: str) -> list[str]:
    """Hints for Chinese-only details (currency, platforms...) left in a line; [] when it reads as Vietnamese."""
    found = []
    for pattern, hint in LOCALIZATION_CHECKS:
        match = pattern.search(text)
        if match:
            found.append(f"\"{match.group(0)}\": {hint}")
    return found


def find_problems(answer: dict, limits: dict) -> list[str]:
    segments = answer.get("segments")
    if not isinstance(segments, list) or not segments:
        return ["Không có danh sách 'segments'."]
    problems = []
    for i, seg in enumerate(segments, start=1):
        text = str(seg.get("text", "")).strip() if isinstance(seg, dict) else ""
        spoken = str(seg.get("spoken", "")).strip() if isinstance(seg, dict) else ""
        if not text or not spoken:
            problems.append(f"Đoạn {i}: thiếu 'text' hoặc 'spoken'.")
        else:
            if len(text) > limits["max_chars"]:
                problems.append(f"Đoạn {i}: \"{text}\" dài {len(text)} ký tự, tối đa {limits['max_chars']}.")
            for hint in localization_problems(f"{text} {spoken}"):
                problems.append(f"Đoạn {i} chưa bản địa hoá: {hint}.")
            notes = spoken_mismatch(text, spoken)
            if notes:
                problems.append(f"Đoạn {i}: \"spoken\" khác \"text\" ({'; '.join(notes)}). "
                                f"\"spoken\" phải đọc đúng từng chữ của \"text\".")
    total = sum(syllables(str(s.get("spoken", ""))) for s in segments if isinstance(s, dict))
    if total < limits["min_syl"]:
        problems.append(f"Lời thoại chỉ có {total} âm tiết, quá ngắn (tối thiểu {limits['min_syl']}).")
    elif total > limits["max_syl"]:
        problems.append(f"Lời thoại có {total} âm tiết, quá dài để đọc kịp (tối đa {limits['max_syl']}).")
    if not str(answer.get("tts_style", "")).strip():
        problems.append("Thiếu 'tts_style'.")
    return problems


def write_voiceover(model: str, video: dict, proxy: Path, rate: float, limits: dict,
                    api_key: str, body: dict, attempts_log: list, request: str,
                    carried: dict | None, state: dict) -> dict:
    """Ask Gemini for one video, feeding problems back; return the checked voice-over.

    `carried`: the last answer of the previous run for this video (--continue). The last answer
    of a failed video is left in state[str(index)] for the next run; an accepted one removes it.
    """
    index = video.get("video_index")
    problems: list[str] = []
    done = 0
    if carried:
        done = int(carried.get("attempts") or 0)
        problems = list(carried.get("problems") or [])
        body["contents"] = body["contents"][:1] + [carried["model_turn"],
                                                   {"role": "user", "parts": [{"text": carried["fix_prompt"]}]}]
        log(f"Video {index}: continuing the previous answer ({done} so far): sending its problems back")
    for attempt in range(done + 1, done + ANSWER_ATTEMPTS + 1):
        log(f"Video {index}: calling {model} (answer {attempt}, {attempt - done}/{ANSWER_ATTEMPTS} in this run)")
        entry = {"video_index": index, "attempt": attempt, "accepted": False}
        try:
            response = call_gemini(body, model, api_key)
        except ReorderError as exc:
            attempts_log.append({**entry, "error": str(exc)})
            raise
        entry["response"] = response
        try:
            answer, model_turn = extract_answer(response)
        except ReorderError as exc:
            problems = [str(exc)]
            attempts_log.append({**entry, "problems": problems})
            log(problems[0])
            state.pop(str(index), None)  # nothing to correct: the next run asks again from scratch
            body["contents"] = body["contents"][:1]
            continue
        problems = find_problems(answer, limits)
        if not problems:
            attempts_log.append({**entry, "accepted": True, "problems": []})
            state.pop(str(index), None)
            segments = [{"text": str(s["text"]).strip(), "spoken": str(s["spoken"]).strip()}
                        for s in answer["segments"]]
            total = sum(syllables(s["spoken"]) for s in segments)
            duration = float(video.get("total_duration") or 0)
            return {
                "video_index": index,
                "proxy_file": proxy.name,
                "title": video.get("title", ""),
                "angle": video.get("angle", ""),
                "duration": duration,
                "tts_style": str(answer["tts_style"]).strip(),
                "script": " ".join(s["spoken"] for s in segments),
                "subtitle_text": " ".join(s["text"] for s in segments),
                "syllables": total,
                "rate": rate,
                "estimated_speech_s": round(total / rate, 2),
                "segments": segments,
                "request": request,
            }
        log(f"Video {index}: " + "; ".join(problems))
        fix = FIX_PROMPT.format(problems="\n".join(f"- {p}" for p in problems), **limits)
        attempts_log.append({**entry, "problems": problems, "fix_prompt": fix})
        state[str(index)] = {"request": request, "attempts": attempt, "model_turn": model_turn,
                             "fix_prompt": fix, "problems": problems}
        body["contents"] = body["contents"][:1] + [model_turn, {"role": "user", "parts": [{"text": fix}]}]
    raise ReorderError(f"Video {index}: no valid voice-over after {ANSWER_ATTEMPTS} attempt(s) in this run: "
                       f"{'; '.join(problems)}", E_INVALID_ANSWER, video=index)


def main() -> int:
    parser = argparse.ArgumentParser(description="Write the Vietnamese voice-over of the planned videos with Gemini.")
    parser.add_argument("reorder_json", type=Path, help="reorder.json from gemini_reorder.py")
    parser.add_argument("proxy_dir", type=Path, help="Directory with the proxy videos (render_videos.py --proxy-dir)")
    parser.add_argument("--output", type=Path, help="Output file (default: voiceover.json next to reorder.json)")
    parser.add_argument("--video", type=int, nargs="+", help="Only (re)write these video indexes")
    parser.add_argument("--rate", type=float, default=DEFAULT_RATE,
                        help=f"Speaking rate in syllables per second (default {DEFAULT_RATE})")
    parser.add_argument("--dry-run", action="store_true", help="Write the requests (without video data), do not call Gemini")
    parser.add_argument("--continue", dest="resume", action="store_true",
                        help="Keep the videos already accepted and fix the others from their last answer")
    parser.add_argument("--salvage", action="store_true",
                        help="No Gemini call: keep only the videos already accepted, drop the others")
    args = parser.parse_args()

    reorder = args.reorder_json.expanduser().resolve()
    proxy_dir = args.proxy_dir.expanduser().resolve()
    output = (args.output.expanduser().resolve() if args.output else reorder.with_name("voiceover.json"))
    response_file = output.with_name("gem_voiceover_response.json")
    state_file = output.with_name("voiceover_continue.json")
    model = os.environ.get("GEMINI_MODEL", "").strip() or DEFAULT_MODEL

    try:
        if not reorder.is_file():
            raise ReorderError(f"reorder_json must be the reorder.json file, got: {reorder}")
        if not proxy_dir.is_dir():
            raise ReorderError(f"Proxy directory not found: {proxy_dir}")
        if not 2.0 <= args.rate <= 8.0:
            raise ReorderError(f"--rate looks wrong (expected 2-8 syllables per second): {args.rate}")
        try:
            plan = json.loads(reorder.read_text(encoding="utf-8-sig"))
        except (OSError, json.JSONDecodeError) as exc:
            raise ReorderError(f"Could not read {reorder}: {exc}") from exc
        videos = plan.get("videos") if isinstance(plan, dict) else None
        if not videos:
            raise ReorderError(f"No 'videos' in {reorder}")
        if args.video:
            known = {v.get("video_index") for v in videos}
            unknown = sorted(set(args.video) - known)
            if unknown:
                raise ReorderError(f"--video {unknown} not in reorder.json (videos: {sorted(known)})")
            videos = [v for v in videos if v.get("video_index") in args.video]

        output.parent.mkdir(parents=True, exist_ok=True)
        jobs = []
        for video in videos:
            proxy = find_proxy(proxy_dir, video["video_index"])
            limits = budget(float(video.get("total_duration") or 0), args.rate)
            jobs.append((video, proxy, limits, build_request(plan, video, proxy, limits)))

        if args.dry_run:
            preview = [{"video_index": v["video_index"], "proxy": p.name, "limits": lim,
                        "prompt": b["contents"][0]["parts"][1]["text"]} for v, p, lim, b in jobs]
            dry = output.with_name("voiceover_request.json")
            write_json(dry, {"model": model, "requests": preview})
            print(f"json:{dry}")
            return 0

        api_key = os.environ.get("GEMINI_API_KEY", "").strip()
        if not api_key or api_key == KEY_PLACEHOLDER:
            raise ReorderError("GEMINI_API_KEY is not set (fill it in .env, then recreate the container)", E_AUTH)

        # Keep the voice-overs of videos not regenerated in this run (--video), and with --continue
        # also the videos already accepted for exactly the same request.
        existing = {}
        if (args.video or args.resume or args.salvage) and output.is_file():
            try:
                existing = {v["video_index"]: v for v in json.loads(output.read_text(encoding="utf-8")).get("videos", [])}
            except (OSError, json.JSONDecodeError, KeyError, TypeError):
                existing = {}
        state = load_state(state_file).get("videos", {}) if args.resume else {}
        if not isinstance(state, dict):
            state = {}
        requests = {v["video_index"]: fingerprint(b) for v, _, _, b in jobs}
        if args.salvage:
            kept = {k: v for k, v in existing.items() if requests.get(k) == v.get("request")}
            if not kept:
                raise ReorderError("Nothing to keep: no accepted voice-over for this plan", E_NO_GOOD_VIDEOS)
            log(f"Keeping the voice-overs of videos {sorted(kept)}; left out: {sorted(set(requests) - set(kept))}")
            write_json(output, {**json.loads(output.read_text(encoding="utf-8")),
                                "videos": [kept[k] for k in sorted(kept)]})
            print(f"json:{output}")
            return 0
        if args.resume:
            kept = [k for k, r in requests.items() if existing.get(k, {}).get("request") == r]
            if kept:
                log(f"Videos {kept}: already accepted in the previous run, kept")
            jobs = [j for j in jobs if j[0]["video_index"] not in kept]
        else:
            for k in requests:
                existing.pop(k, None)
        attempts_log: list = []
        if args.resume:
            attempts_log = load_state(response_file).get("attempts") or []
        results = dict(existing)
        failed: list[int] = []
        last_error: ReorderError | None = None

        def save() -> None:
            write_json(response_file, {"model": model, "attempts": attempts_log})
            save_state(state_file, {"videos": state}) if state else state_file.unlink(missing_ok=True)
            write_json(output, {
                "model": model,
                "product": plan.get("product", ""),
                "style": {"tone": "năng động, bán hàng", "speaker": "mình", "viewer": "bạn"},
                "rate": args.rate,
                "videos": [results[k] for k in sorted(results)],
            })

        try:
            for video, proxy, limits, body in jobs:
                index = video["video_index"]
                request = requests[index]
                carried = state.get(str(index))
                if carried and (carried.get("request") != request or not carried.get("model_turn")):
                    carried = None
                if not carried:
                    state.pop(str(index), None)
                results.pop(index, None)
                try:
                    result = write_voiceover(model, video, proxy, args.rate, limits, api_key, body,
                                             attempts_log, request, carried, state)
                except ReorderError as exc:
                    if exc.code != E_INVALID_ANSWER:
                        raise
                    log(str(exc))
                    failed.append(index)
                    last_error = exc
                    continue
                results[index] = result
                log(f"Video {index}: {len(result['segments'])} segments, {result['syllables']} "
                    f"syllables, ~{result['estimated_speech_s']}s of speech for {result['duration']:.1f}s of video")
        finally:
            save()
        if failed:
            report_salvage(sum(1 for k, r in requests.items() if results.get(k, {}).get("request") == r), len(requests))
            raise ReorderError(f"No valid voice-over for videos {failed}: {last_error}", E_INVALID_ANSWER,
                               videos=", ".join(map(str, failed)))
    except ReorderError as exc:
        print(format_error("gemini_voiceover", exc), file=sys.stderr)
        print("fail")
        return 1
    except Exception as exc:  # noqa: BLE001 - always answer json/fail
        print(format_error("gemini_voiceover", GeminiError(f"{exc!r}", E_UNEXPECTED)), file=sys.stderr)
        print("fail")
        return 1

    print(f"json:{output}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
