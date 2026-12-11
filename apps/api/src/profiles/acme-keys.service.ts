import { BadRequestException, Inject, Injectable, InternalServerErrorException, Logger, NotFoundException } from "@nestjs/common";
import { PROFILE_SECRETS, isProfileSecretKey, type AcmeKeyDto, type AcmeKeyState, type ProfileSecretKey } from "@media/shared";
import { APP_CONFIG, type AppConfig } from "../config/config.js";
import { DbService } from "../db/db.service.js";
import { SecretBox, secretHint } from "./secret-box.js";

interface AcmeKeyRow {
  id: string;
  kind: ProfileSecretKey;
  label: string | null;
  sealed: string;
  hint: string;
  enabled: boolean;
  invalid_at: Date | null;
  cooldown_until: Date | null;
  last_error_code: string | null;
  last_error: string | null;
  last_error_at: Date | null;
  last_used_at: Date | null;
  uses: string;
  failures: string;
  created_at: Date;
}

/** Key đã giải mã, cho pipeline mượn trong một run. */
export interface KeyLease {
  id: number;
  kind: ProfileSecretKey;
  hint: string;
  value: string;
}

const MAX_SECRET = 500;
/** Nghỉ khi bị giới hạn theo phút mà không biết chờ bao lâu. */
const RATE_LIMIT_COOLDOWN_S = 120;
/** Nghỉ khi hết hạn mức tháng / tài khoản (Apify) mà không biết chờ bao lâu. */
const QUOTA_COOLDOWN_S = 24 * 3600;

/**
 * Kho key của Acme: mỗi loại key (Apify, Gemini) có nhiều key, dùng chung cho mọi run chọn "key của Acme".
 * - Mỗi run mượn key dùng lâu nhất chưa tới lượt (xoay vòng); một run giữ key đó tới hết, trừ khi key lỗi.
 * - Key bị từ chối (E_AUTH: hết hạn, thu hồi, sai) → "invalid", không dùng nữa tới khi admin bấm dùng lại.
 * - Key hết hạn mức (E_QUOTA_DAILY / E_RATE_LIMIT / E_QUOTA) → nghỉ tới lúc hạn mức làm mới rồi tự dùng lại.
 * Chỉ admin (ADMIN_TOKEN) xem và sửa được kho này.
 */
@Injectable()
export class AcmeKeysService {
  private readonly logger = new Logger(AcmeKeysService.name);
  private readonly box: SecretBox | null;

  constructor(
    @Inject(APP_CONFIG) config: AppConfig,
    private readonly db: DbService,
  ) {
    this.box = config.appSecret ? new SecretBox(config.appSecret) : null;
  }

  private get sql() {
    return this.db.sql;
  }

  // ----- Admin -----

  async list(): Promise<AcmeKeyDto[]> {
    const rows = await this.sql<AcmeKeyRow[]>`select * from acme_keys order by kind, id`;
    return rows.map((r) => AcmeKeysService.dto(r));
  }

  async add(body: { kind?: unknown; value?: unknown; label?: unknown }): Promise<AcmeKeyDto> {
    const kind = body.kind;
    if (!isProfileSecretKey(kind)) throw new BadRequestException(`Loại key: ${PROFILE_SECRETS.map((s) => s.key).join(" | ")}`);
    const value = typeof body.value === "string" ? body.value.trim() : "";
    if (!value) throw new BadRequestException("Chưa nhập key");
    if (value.length > MAX_SECRET || /\s/.test(value)) throw new BadRequestException("Key không hợp lệ (không được có khoảng trắng)");
    if (!this.box) throw new InternalServerErrorException("Server chưa có APP_SECRET trong .env nên không lưu được key");
    const hint = secretHint(value);
    // không thêm trùng: so với key đã có cùng loại
    for (const r of await this.sql<AcmeKeyRow[]>`select * from acme_keys where kind = ${kind} and hint = ${hint}`) {
      if (this.box.open(r.sealed) === value) throw new BadRequestException(`Key này đã có trong kho (#${r.id})`);
    }
    const [row] = await this.sql<AcmeKeyRow[]>`
      insert into acme_keys (kind, label, sealed, hint)
      values (${kind}, ${label(body.label)}, ${this.box.seal(value)}, ${hint}) returning *`;
    return AcmeKeysService.dto(row!);
  }

  /** Body: { label?, enabled?, reset? } — reset = xoá trạng thái lỗi / nghỉ để dùng lại ngay. */
  async update(id: number, body: { label?: unknown; enabled?: unknown; reset?: unknown }): Promise<AcmeKeyDto> {
    await this.row(id);
    if (body.label !== undefined) await this.sql`update acme_keys set label = ${label(body.label)} where id = ${id}`;
    if (body.enabled !== undefined) await this.sql`update acme_keys set enabled = ${!!body.enabled} where id = ${id}`;
    if (body.reset) await this.sql`update acme_keys set invalid_at = null, cooldown_until = null where id = ${id}`;
    return AcmeKeysService.dto(await this.row(id));
  }

  async remove(id: number): Promise<void> {
    const rows = await this.sql`delete from acme_keys where id = ${id} returning id`;
    if (!rows.length) throw new NotFoundException(`Không có key #${id}`);
  }

  // ----- Pipeline -----

  /** Mỗi loại key có ít nhất một key đang dùng được (không tắt, không hỏng, không đang nghỉ). */
  async ready(): Promise<{ ok: boolean; missing: ProfileSecretKey[] }> {
    const rows = await this.sql<{ kind: string }[]>`
      select distinct kind from acme_keys
      where enabled and invalid_at is null and (cooldown_until is null or cooldown_until <= now())`;
    const have = new Set(rows.map((r) => r.kind));
    const missing = PROFILE_SECRETS.map((s) => s.key).filter((k) => !have.has(k));
    return { ok: missing.length === 0, missing };
  }

  /**
   * Mượn key dùng lâu nhất (xoay vòng) của một loại, bỏ qua các key trong `exclude`.
   * null nếu không còn key nào dùng được.
   */
  async lease(kind: ProfileSecretKey, exclude: number[] = []): Promise<KeyLease | null> {
    for (;;) {
      const [row] = await this.sql<AcmeKeyRow[]>`
        update acme_keys set last_used_at = now(), uses = uses + 1
        where id = (
          select id from acme_keys
          where kind = ${kind} and enabled and invalid_at is null
            and (cooldown_until is null or cooldown_until <= now())
            and not (id = any(${exclude}::bigint[]))
          order by last_used_at nulls first, id
          limit 1 for update skip locked)
        returning *`;
      if (!row) return null;
      const value = this.box?.open(row.sealed) ?? null;
      if (value) return { id: Number(row.id), kind, hint: row.hint, value };
      // APP_SECRET đã đổi: key này không dùng được nữa
      await this.markInvalid(Number(row.id), "E_AUTH", "Không giải mã được key (APP_SECRET đã đổi?): xoá và thêm lại");
      exclude = [...exclude, Number(row.id)];
    }
  }

  /**
   * Ghi lỗi của key sau một bước thất bại. Trả về true nếu lỗi do key (nên đổi sang key khác).
   * E_AUTH → hỏng; hết hạn mức → nghỉ tới lúc làm mới.
   */
  async reportFailure(id: number, code: string | null, message: string | null): Promise<boolean> {
    if (code === "E_AUTH") {
      await this.markInvalid(id, code, message);
      return true;
    }
    if (code !== "E_QUOTA_DAILY" && code !== "E_RATE_LIMIT" && code !== "E_QUOTA") return false;
    const retryAfter = /retry_after=(\d+(?:\.\d+)?)s/.exec(message ?? "")?.[1];
    const msg = (message ?? "").slice(0, 1000);
    if (retryAfter) {
      await this.sql`
        update acme_keys set cooldown_until = now() + ${Math.ceil(Number(retryAfter))} * interval '1 second',
          last_error_code = ${code}, last_error = ${msg}, last_error_at = now(), failures = failures + 1
        where id = ${id}`;
    } else if (code === "E_QUOTA_DAILY") {
      // hạn mức ngày của Gemini làm mới lúc 0h giờ Thái Bình Dương
      await this.sql`
        update acme_keys set
          cooldown_until = (date_trunc('day', now() at time zone 'America/Los_Angeles') + interval '1 day') at time zone 'America/Los_Angeles',
          last_error_code = ${code}, last_error = ${msg}, last_error_at = now(), failures = failures + 1
        where id = ${id}`;
    } else {
      const seconds = code === "E_RATE_LIMIT" ? RATE_LIMIT_COOLDOWN_S : QUOTA_COOLDOWN_S;
      await this.sql`
        update acme_keys set cooldown_until = now() + ${seconds} * interval '1 second',
          last_error_code = ${code}, last_error = ${msg}, last_error_at = now(), failures = failures + 1
        where id = ${id}`;
    }
    this.logger.warn(`Key Acme #${id} hết hạn mức (${code}): tạm nghỉ`);
    return true;
  }

  private async markInvalid(id: number, code: string, message: string | null): Promise<void> {
    await this.sql`
      update acme_keys set invalid_at = now(), last_error_code = ${code}, last_error = ${(message ?? "").slice(0, 1000)},
        last_error_at = now(), failures = failures + 1
      where id = ${id}`;
    this.logger.warn(`Key Acme #${id} bị từ chối (${code}): ngừng dùng`);
  }

  private async row(id: number): Promise<AcmeKeyRow> {
    const [row] = await this.sql<AcmeKeyRow[]>`select * from acme_keys where id = ${id}`;
    if (!row) throw new NotFoundException(`Không có key #${id}`);
    return row;
  }

  static state(r: AcmeKeyRow): AcmeKeyState {
    if (!r.enabled) return "disabled";
    if (r.invalid_at) return "invalid";
    if (r.cooldown_until && r.cooldown_until.getTime() > Date.now()) return "cooldown";
    return "active";
  }

  static dto(r: AcmeKeyRow): AcmeKeyDto {
    const state = AcmeKeysService.state(r);
    return {
      id: Number(r.id),
      kind: r.kind,
      label: r.label,
      hint: r.hint,
      state,
      enabled: r.enabled,
      cooldownUntil: state === "cooldown" ? r.cooldown_until!.toISOString() : null,
      invalidAt: r.invalid_at ? r.invalid_at.toISOString() : null,
      lastError: r.last_error_at ? { code: r.last_error_code, message: r.last_error, at: r.last_error_at.toISOString() } : null,
      lastUsedAt: r.last_used_at ? r.last_used_at.toISOString() : null,
      uses: Number(r.uses),
      failures: Number(r.failures),
      createdAt: r.created_at.toISOString(),
    };
  }
}

function label(raw: unknown): string | null {
  return typeof raw === "string" && raw.trim() ? raw.trim().slice(0, 80) : null;
}
