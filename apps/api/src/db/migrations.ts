/**
 * Migration theo thứ tự: phần tử thứ i là version i + 1. Chỉ thêm vào cuối, không sửa cái đã chạy.
 * Chạy trong schema của app (search_path = DB_SCHEMA, mặc định "media").
 */
export const MIGRATIONS: string[] = [
  /* 1: lịch sử chạy */ `
  create table runs (
    id             bigserial primary key,
    status         text not null,
    source_url     text not null,
    job_id         text,
    title          text,
    params         jsonb not null default '{}',
    context        jsonb not null default '{}',
    result         jsonb,
    resumed_from   bigint references runs(id) on delete set null,
    start_step     text,
    current_step   text,
    failed_step    text,
    error_code     text,
    error_message  text,
    created_at     timestamptz not null default now(),
    started_at     timestamptz,
    finished_at    timestamptz,
    duration_ms    integer
  );
  create index runs_created_at_idx on runs (created_at desc);
  create index runs_status_idx on runs (status);

  create table run_steps (
    run_id         bigint not null references runs(id) on delete cascade,
    step_key       text not null,
    step_order     integer not null,
    status         text not null,
    started_at     timestamptz,
    finished_at    timestamptz,
    duration_ms    integer,
    exit_code      integer,
    stdout         text,
    error_code     text,
    error_message  text,
    progress       jsonb,
    last_log       text,
    primary key (run_id, step_key)
  );
  `,
  /* 2: profile (bộ key API, hiện chỉ dùng một), mỗi run ghi lại profile đã dùng */ `
  create table profiles (
    id             bigserial primary key,
    name           text not null,
    note           text,
    secrets        jsonb not null default '{}',
    created_at     timestamptz not null default now(),
    updated_at     timestamptz not null default now()
  );
  alter table runs add column profile_id bigint references profiles(id) on delete set null;
  create index runs_profile_id_idx on runs (profile_id);
  `,
  /* 3: "Dọn dữ liệu" (chỉ giữ output/final và log) */ `
  alter table runs add column cleaned_at timestamptz;
  `,
  /* 4: tài khoản, phiên đăng nhập, ví credit, sổ giao dịch, đơn nạp, dung lượng, admin */ `
  create table users (
    id                 bigserial primary key,
    name               text not null,
    email              text unique,
    phone              text unique,
    auth_method        text not null,
    status             text not null default 'active',
    preferred_keys     text not null default 'acme',
    terms_accepted_at  timestamptz,
    note               text,
    created_at         timestamptz not null default now(),
    last_seen_at       timestamptz
  );

  create table sessions (
    id               bigserial primary key,
    user_id          bigint not null references users(id) on delete cascade,
    token_hash       text not null unique,
    created_at       timestamptz not null default now(),
    expires_at       timestamptz not null,
    last_seen_at     timestamptz not null default now(),
    user_agent       text,
    ip               text,
    impersonated_by  text,
    revoked_at       timestamptz
  );
  create index sessions_user_idx on sessions (user_id);

  create table otp_codes (
    id          bigserial primary key,
    phone       text not null,
    code_hash   text not null,
    attempts    integer not null default 0,
    created_at  timestamptz not null default now(),
    expires_at  timestamptz not null,
    used_at     timestamptz
  );
  create index otp_codes_phone_idx on otp_codes (phone, created_at desc);

  create table wallets (
    user_id             bigint primary key references users(id) on delete cascade,
    paid_balance        bigint not null default 0 check (paid_balance >= 0),
    free_balance        bigint not null default 0 check (free_balance >= 0),
    free_week_start     date,
    free_videos_used    integer not null default 0,
    topped_up_total     bigint not null default 0,
    storage_pack_until  timestamptz,
    updated_at          timestamptz not null default now()
  );

  create table ledger (
    id          bigserial primary key,
    user_id     bigint not null references users(id) on delete cascade,
    kind        text not null,
    paid_delta  bigint not null default 0,
    free_delta  bigint not null default 0,
    paid_after  bigint not null,
    free_after  bigint not null,
    run_id      bigint references runs(id) on delete set null,
    order_code  text,
    actor       text not null default 'system',
    note        text,
    meta        jsonb not null default '{}',
    created_at  timestamptz not null default now()
  );
  create index ledger_user_idx on ledger (user_id, created_at desc);

  create table topup_orders (
    code              text primary key,
    user_id           bigint not null references users(id) on delete cascade,
    amount            bigint not null,
    bonus             bigint not null default 0,
    method            text not null,
    status            text not null default 'pending',
    provider_ref      text,
    created_at        timestamptz not null default now(),
    expires_at        timestamptz not null,
    paid_at           timestamptz,
    balance_after     bigint
  );
  create index topup_orders_user_idx on topup_orders (user_id, created_at desc);

  -- Mọi webhook / IPN nhận được (kể cả không khớp đơn nào) để đối soát.
  create table payment_events (
    id           bigserial primary key,
    provider     text not null,
    external_id  text,
    order_code   text,
    amount       bigint,
    status       text not null,
    payload      jsonb not null,
    created_at   timestamptz not null default now(),
    unique (provider, external_id)
  );

  create table app_settings (
    key         text primary key,
    value       jsonb not null,
    updated_at  timestamptz not null default now()
  );

  create table admin_audit (
    id          bigserial primary key,
    action      text not null,
    target      text,
    detail      jsonb not null default '{}',
    ip          text,
    created_at  timestamptz not null default now()
  );
  create index admin_audit_created_idx on admin_audit (created_at desc);

  alter table runs
    add column user_id              bigint references users(id) on delete set null,
    add column key_mode             text,
    add column hold_amount          bigint not null default 0,
    add column free_videos_hold     integer not null default 0,
    add column charged_amount       bigint,
    add column charged_videos       integer,
    add column charged_free_videos  integer not null default 0,
    add column charged_from_free    bigint not null default 0,
    add column charged_from_paid    bigint not null default 0,
    add column refunded_amount      bigint not null default 0,
    add column acme_cost            bigint not null default 0,
    add column storage_bytes        bigint,
    add column keep_until           timestamptz,
    add column files_deleted_at     timestamptz;
  create index runs_user_idx on runs (user_id, created_at desc);

  -- Profile cũ (key của người vận hành) trở thành bộ "key của Acme"; mỗi người dùng có profile riêng.
  alter table profiles
    add column kind     text not null default 'user',
    add column user_id  bigint unique references users(id) on delete cascade;
  update profiles set kind = 'acme', name = 'Key của Acme' where id = (select min(id) from profiles);
  `,

  // 5: kho key của Acme — mỗi loại key nhiều key, dùng xoay vòng; key hết hạn mức thì nghỉ, key hỏng thì loại
  `
  create table acme_keys (
    id              bigserial primary key,
    kind            text not null,
    label           text,
    sealed          text not null,
    hint            text not null,
    enabled         boolean not null default true,
    invalid_at      timestamptz,
    cooldown_until  timestamptz,
    last_error_code text,
    last_error      text,
    last_error_at   timestamptz,
    last_used_at    timestamptz,
    uses            bigint not null default 0,
    failures        bigint not null default 0,
    created_at      timestamptz not null default now()
  );
  create index acme_keys_kind_idx on acme_keys (kind, last_used_at nulls first);

  -- key đang lưu trong profile Acme chuyển sang kho
  insert into acme_keys (kind, label, sealed, hint)
  select k.key, 'Key ban đầu', k.value->>'sealed', coalesce(k.value->>'hint', '')
  from profiles p, jsonb_each(p.secrets) k
  where p.kind = 'acme' and k.value ? 'sealed';
  update profiles set secrets = '{}' where kind = 'acme';
  `,

  // 6: tham số đi kèm mã lỗi (post_process/errors.py: `error:E_CODE {...}`) để giao diện hiện mô tả lỗi theo ngôn ngữ
  `
  alter table runs add column error_params jsonb;
  alter table run_steps add column error_params jsonb;
  `,
  // 7: số lần một bước đã chạy trong cùng run (app tự chạy lại bước Gemini khi AI trả lời sai, retry.ts)
  `
  alter table run_steps add column attempts integer;
  `,
  // 8: run "tiếp tục với các video đạt" sau khi một bước Gemini hết lượt: bước này giữ video đạt, không gọi Gemini
  `
  alter table runs add column salvage_step text;
  `,
  // 9: gói dung lượng cộng dồn: mỗi lần mua là một gói (1 GB / 30 ngày, 3,5 GB / 90 ngày, 8 GB / 180 ngày), hết hạn riêng
  // (thay cho wallets.storage_pack_until chỉ lùi hạn). Hạn xoá video chốt lúc video xong (runs.keep_until): 30 ngày nếu lúc đó có gói còn hạn, không thì 7.
  `
  create table storage_packs (
    id          bigserial primary key,
    user_id     bigint not null references users(id) on delete cascade,
    plan        text not null,
    bytes       bigint not null,
    starts_at   timestamptz not null,
    expires_at  timestamptz not null,
    ledger_id   bigint references ledger(id) on delete set null,
    granted     boolean not null default false,
    created_at  timestamptz not null default now()
  );
  create index storage_packs_user_idx on storage_packs (user_id, expires_at);

  -- mỗi lần đã mua thành một thẻ 1 GB, 30 ngày tính từ lúc mua
  insert into storage_packs (user_id, plan, bytes, starts_at, expires_at, ledger_id)
  select user_id, '1gb', 1073741824, created_at, created_at + interval '30 days', id from ledger where kind = 'storage';

  -- gói admin cấp (không có giao dịch mua) còn hạn: một thẻ tới đúng hạn cũ
  insert into storage_packs (user_id, plan, bytes, starts_at, expires_at, granted)
  select w.user_id, '1gb', 1073741824, least(now(), w.storage_pack_until - interval '30 days'), w.storage_pack_until, true
  from wallets w
  where w.storage_pack_until > now() and not exists (select 1 from ledger l where l.user_id = w.user_id and l.kind = 'storage');

  -- chốt hạn xoá cho video đã xong mà chưa có hạn đặt tay
  update runs r set keep_until = r.finished_at + case
      when exists (select 1 from storage_packs p
                   where p.user_id = r.user_id and p.starts_at <= r.finished_at and p.expires_at > r.finished_at)
        then interval '30 days' else interval '7 days' end
  where r.keep_until is null and r.finished_at is not null;
  `,
  // 10: phiên admin lưu ở server (cookie là token ngẫu nhiên, ở đây chỉ giữ hash): thoát admin / đăng xuất / hết 12 giờ
  // là thu hồi thật, cookie bị chép cũng hết dùng được. key_fp: dấu của ADMIN_TOKEN lúc đăng nhập, đổi token là mọi
  // phiên cũ hết hiệu lực.
  `
  create table admin_sessions (
    token_hash  text primary key,
    key_fp      text not null,
    ip          text,
    user_agent  text,
    created_at  timestamptz not null default now(),
    expires_at  timestamptz not null,
    revoked_at  timestamptz
  );
  create index admin_sessions_expires_idx on admin_sessions (expires_at);
  `,
  /* 11: hướng dẫn (guided popover) người dùng đã bấm xác nhận, mỗi khoá chỉ hiện một lần cho mỗi tài khoản */ `
  alter table users add column guides_seen text[] not null default '{}';
  `,
  /* 12: phản hồi của người dùng về một lần chạy / một video (form ở trang Video). Xoá run vẫn giữ phản hồi. */ `
  create table feedback (
    id           bigserial primary key,
    user_id      bigint not null references users(id) on delete cascade,
    run_id       bigint references runs(id) on delete set null,
    video_index  integer,
    ratings      jsonb not null default '{}',
    issues       text[] not null default '{}',
    message      text not null default '',
    contact_ok   boolean not null default false,
    created_at   timestamptz not null default now()
  );
  create index feedback_run_idx on feedback (run_id, created_at desc);
  create index feedback_created_idx on feedback (created_at desc);
  `,
  /* 13: phản hồi kèm ngữ cảnh (CTA nào, bước lỗi, mã lỗi) và trạng thái xử lý của Acme (lời nhắn gửi lại người dùng).
     run_incidents: sự cố hệ thống tự phát hiện (video thiếu file final), để admin chủ động xử lý dù người dùng chưa báo. */ `
  alter table feedback
    add column trigger      text not null default 'manual',
    add column step_key     text,
    add column context      jsonb not null default '{}',
    add column status       text not null default 'new',
    add column reply        text,
    add column resolved_at  timestamptz;
  create index feedback_status_idx on feedback (status, created_at desc);
  create table run_incidents (
    id           bigserial primary key,
    run_id       bigint not null references runs(id) on delete cascade,
    kind         text not null,
    detail       jsonb not null default '{}',
    created_at   timestamptz not null default now(),
    resolved_at  timestamptz,
    unique (run_id, kind)
  );
  create index run_incidents_created_idx on run_incidents (created_at desc);
  `,
  /* 14: hướng dẫn làm quen ở trang chủ chỉ dành cho người dùng mới: tài khoản đã có lần chạy coi như đã xem. */ `
  update users set guides_seen = guides_seen || array[
    'welcome-url', 'welcome-settings', 'welcome-basic', 'welcome-voice',
    'welcome-advanced', 'welcome-keys', 'welcome-cost', 'welcome-run'
  ]::text[]
  where exists (select 1 from runs where runs.user_id = users.id)
    and not ('welcome-url' = any(guides_seen));
  `,
  /* 15: hàng đợi bền (khởi động lại server thì chạy tiếp, không bỏ run đang dở), giới hạn số lần chạy chưa xong của
     mỗi tài khoản (để trống = mặc định của server; gói VIP / Enterprise sau này đặt số lớn hơn), sự kiện hệ thống
     (lỗi, cảnh báo) cho trang admin và kênh cảnh báo. */ `
  alter table runs add column restarts int not null default 0;
  create index runs_active_idx on runs (status, id) where status in ('queued', 'running');
  alter table users add column max_active_runs int;
  create table system_events (
    id           bigserial primary key,
    level        text not null,
    kind         text not null,
    fingerprint  text not null,
    message      text not null,
    detail       jsonb not null default '{}',
    count        int not null default 1,
    first_at     timestamptz not null default now(),
    last_at      timestamptz not null default now(),
    alerted_at   timestamptz,
    resolved_at  timestamptz
  );
  create unique index system_events_open_idx on system_events (fingerprint) where resolved_at is null;
  create index system_events_last_idx on system_events (last_at desc);
  `,
  // 16: xếp lịch theo task (bước) thay vì theo run: bước đang chờ suất tài nguyên (CPU, Gemini…)
  `
  alter table run_steps add column waiting_for text;
  `,
  // 17: chỉ số MVP. internal: tài khoản nội bộ / thử, không tính vào chỉ số. free_exhausted_at: lần đầu không đủ credit
  // miễn phí cho thêm một video (mẫu số của tỉ lệ trả tiền). user_interviews: ghi chép phỏng vấn người dùng.
  // Điền free_exhausted_at cho dữ liệu cũ: run làm số dư miễn phí xuống dưới giá một video, hoặc run đã phải trừ vào credit đã nạp.
  `
  alter table users
    add column internal boolean not null default false,
    add column free_exhausted_at timestamptz;
  update users u set free_exhausted_at = x.at from (
    select user_id, min(at) as at from (
      select user_id, created_at as at from ledger where kind = 'run' and free_after < 5000
      union all
      select user_id, coalesce(finished_at, created_at) from runs where charged_from_paid > 0 and user_id is not null
    ) e group by user_id
  ) x where x.user_id = u.id;
  create table user_interviews (
    id          bigserial primary key,
    user_id     bigint not null references users(id) on delete cascade,
    channel     text not null,
    views       bigint,
    orders      integer,
    penalized   boolean,
    note        text not null default '',
    created_at  timestamptz not null default now()
  );
  create index user_interviews_user_idx on user_interviews (user_id, created_at desc);
  `,
  // 18: video gốc theo awemeId (packages/shared videos.ts). stored_at: đã có trong kho media/library (không phải tải lại);
  // runs.aweme_id nối run với video, để chấm điểm từng bộ tham số đã dùng cho cùng một video và gợi ý cho người sau.
  // Dữ liệu cũ: video lấy từ context của các run đã lấy được thông tin (chưa có file trong kho).
  `
  create table videos (
    aweme_id       text primary key,
    source_url     text,
    title          text,
    duration_s     numeric,
    file_bytes     bigint,
    stored_at      timestamptz,
    first_seen_at  timestamptz not null default now(),
    last_used_at   timestamptz
  );
  alter table runs add column aweme_id text references videos(aweme_id) on delete set null;
  create index runs_aweme_idx on runs (aweme_id, created_at desc) where aweme_id is not null;
  create index runs_source_url_idx on runs (source_url);

  insert into videos (aweme_id, source_url, title, duration_s, first_seen_at, last_used_at)
  select distinct on (context->>'awemeId')
    context->>'awemeId', source_url, coalesce(context->>'title', title),
    case when jsonb_typeof(context->'durationS') = 'number' then (context->>'durationS')::numeric end,
    min(created_at) over (partition by context->>'awemeId'), max(created_at) over (partition by context->>'awemeId')
  from runs
  where context->>'awemeId' ~ '^[A-Za-z0-9_-]+$'
  order by context->>'awemeId', created_at;
  update runs set aweme_id = context->>'awemeId' where context->>'awemeId' ~ '^[A-Za-z0-9_-]+$';
  `,
  // 19: đăng nhập Google. google_sub: mã tài khoản Google (claim "sub"), không đổi khi người dùng đổi email.
  `
  alter table users add column google_sub text unique;
  `,
  // 20: số video theo kế hoạch của Gemini (bước lên kế hoạch / lời thoại / đọc thoại xong). Khoản giữ chỗ hạ theo số này.
  `
  alter table runs add column planned_videos int;
  `,
  // 21: phí huỷ (packages/shared billing.ts CANCEL_FEE_PER_GEMINI_STEP). cancel_gemini_steps: người dùng bấm huỷ, số bước
  // Gemini của chính run đã xong lúc đó (null: không phải người dùng huỷ). cancel_free: lần huỷ dùng lượt miễn phí của tuần.
  `
  alter table runs add column cancel_gemini_steps int, add column cancel_free boolean not null default false;
  create index runs_cancel_free_idx on runs (user_id, finished_at) where cancel_free;
  `,
  // 22: bước lấy kết quả có sẵn trong kho (video gốc, hoặc kết quả bước cố định: videos/step-cache.service.ts).
  // step_cache: các kết quả bước đã lưu, theo video gốc + biến thể (tham số và mã script ảnh hưởng tới kết quả).
  `
  alter table run_steps add column from_cache boolean not null default false;
  create table step_cache (
    aweme_id     text not null references videos(aweme_id) on delete cascade,
    step_key     text not null,
    variant      text not null,
    bytes        bigint not null default 0,
    source_run   bigint,
    created_at   timestamptz not null default now(),
    last_used_at timestamptz not null default now(),
    hits         int not null default 0,
    primary key (aweme_id, step_key, variant)
  );
  `,
  // 23: lượt dùng Gemini đo thật (packages/shared gemini-usage.ts): một dòng cho mỗi câu trả lời Gemini gửi về, số token
  // lấy từ dòng `gemini_usage:` của post_process. attempt: lần chạy thứ mấy của bước trong chuỗi chạy tiếp. Chi phí tính
  // lúc xem theo bảng giá có ngày hiệu lực (app_settings.geminiPrices).
  // users.role: 'dev' được tạo run đo chi phí (runs.probe: dùng key Acme, không thu tiền, số liệu riêng ở trang admin).
  `
  create table gemini_usage (
    id              bigserial primary key,
    run_id          bigint references runs(id) on delete set null,
    step            text not null,
    attempt         int not null default 1,
    model           text not null,
    key_mode        text not null,
    probe           boolean not null default false,
    acme_key_id     bigint references acme_keys(id) on delete set null,
    input_tokens    bigint not null default 0,
    cached_tokens   bigint not null default 0,
    output_tokens   bigint not null default 0,
    thought_tokens  bigint not null default 0,
    created_at      timestamptz not null default now()
  );
  create index gemini_usage_created_idx on gemini_usage (created_at);
  create index gemini_usage_run_idx on gemini_usage (run_id);
  alter table users add column role text not null default 'user';
  alter table runs add column probe boolean not null default false;
  `,
  // 24: hộp thư hỗ trợ (packages/shared support.ts): chủ đề chat giữa người dùng và Acme, có thể gắn với một phản hồi
  // (admin trả lời phản hồi thì lời trả lời thành tin nhắn trong chủ đề đó). user_read_at / admin_read_at: mỗi bên đọc
  // tới đâu, để đếm tin chưa đọc. Phản hồi đã được trả lời trước đây chuyển thành chủ đề có sẵn tin của Acme.
  `
  create table support_threads (
    id               bigserial primary key,
    user_id          bigint not null references users(id) on delete cascade,
    feedback_id      bigint unique references feedback(id) on delete set null,
    subject          text not null,
    status           text not null default 'open',
    created_at       timestamptz not null default now(),
    last_message_at  timestamptz not null default now(),
    user_read_at     timestamptz,
    admin_read_at    timestamptz
  );
  create index support_threads_user_idx on support_threads (user_id, last_message_at desc);
  create index support_threads_last_idx on support_threads (last_message_at desc);
  create table support_messages (
    id          bigserial primary key,
    thread_id   bigint not null references support_threads(id) on delete cascade,
    author      text not null,
    body        text not null,
    created_at  timestamptz not null default now()
  );
  create index support_messages_thread_idx on support_messages (thread_id, id);
  insert into support_threads (user_id, feedback_id, subject, last_message_at, admin_read_at)
    select f.user_id, f.id,
           case when f.run_id is null then 'Phản hồi của bạn' else 'Phản hồi về lần chạy #' || f.run_id end,
           now(), now()
    from feedback f where f.reply is not null;
  insert into support_messages (thread_id, author, body)
    select t.id, 'admin', f.reply from support_threads t join feedback f on f.id = t.feedback_id;
  `,
];
