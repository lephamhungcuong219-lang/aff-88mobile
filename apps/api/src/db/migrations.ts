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
];
