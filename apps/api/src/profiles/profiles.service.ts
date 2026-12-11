import {
  BadRequestException,
  Inject,
  Injectable,
  InternalServerErrorException,
  Logger,
  NotFoundException,
  type OnApplicationBootstrap,
} from "@nestjs/common";
import { PROFILE_SECRETS, isProfileSecretKey, type ProfileDto, type ProfileSecretKey, type SecretState } from "@media/shared";
import { APP_CONFIG, type AppConfig } from "../config/config.js";
import { DbService } from "../db/db.service.js";
import { SecretBox, secretHint } from "./secret-box.js";

type StoredSecrets = Partial<Record<ProfileSecretKey, { sealed: string; hint: string }>>;

interface ProfileRow {
  id: string;
  name: string;
  note: string | null;
  secrets: StoredSecrets;
  kind: "acme" | "user";
  user_id: string | null;
  created_at: Date;
  updated_at: Date;
}

/** Key đã giải mã của profile, chỉ dùng trong server khi chạy. */
export interface ProfileSecrets {
  id: number;
  name: string;
  values: Partial<Record<ProfileSecretKey, string>>;
  /** Có lưu nhưng không giải mã được (APP_SECRET đã đổi). */
  unreadable: ProfileSecretKey[];
  /** Profile của Acme: key lấy từ kho acme_keys theo từng bước (xoay vòng), không lấy từ `values`. */
  pool: boolean;
}

const MAX_SECRET = 500;
const ACME_NAME = "Key của Acme";

/**
 * Profile = bộ key API (Apify, Gemini), mã hoá trong DB.
 * - Một profile "acme": gắn với run chọn "key của Acme"; key nằm trong kho acme_keys, chỉ admin (ADMIN_TOKEN) sửa được.
 * - Mỗi người dùng một profile riêng (tạo khi cần), dùng cho run chọn "key của bạn".
 */
@Injectable()
export class ProfilesService implements OnApplicationBootstrap {
  private readonly logger = new Logger(ProfilesService.name);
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

  /** Tạo profile của Acme nếu chưa có. Key của Acme nằm trong kho acme_keys (AcmeKeysService), không ở đây. */
  async onApplicationBootstrap(): Promise<void> {
    const [existing] = await this.sql<{ id: string }[]>`select id from profiles where kind = 'acme' order by id limit 1`;
    if (existing) return;
    const now = new Date();
    await this.sql`
      insert into profiles (name, kind, secrets, created_at, updated_at)
      values (${ACME_NAME}, 'acme', ${this.sql.json({} as never)}, ${now}, ${now})`;
    this.logger.log(`Đã tạo profile "${ACME_NAME}"`);
  }

  // ----- Profile của người dùng -----

  async get(userId: number): Promise<ProfileDto> {
    return this.dto(await this.userRow(userId));
  }

  async setKey(userId: number, key: string, body: unknown): Promise<ProfileDto> {
    await this.setKeyOn(await this.userRow(userId), key, body);
    return this.get(userId);
  }

  async deleteKey(userId: number, key: string): Promise<ProfileDto> {
    await this.deleteKeyOn(await this.userRow(userId), key);
    return this.get(userId);
  }

  /** Id profile của người dùng (tạo nếu chưa có). */
  async userProfileId(userId: number): Promise<number> {
    return Number((await this.userRow(userId)).id);
  }

  // ----- Key của Acme (admin) -----

  async acmeId(): Promise<number> {
    return Number((await this.acmeRow()).id);
  }

  /** Profile có đủ mọi key cần để chạy. */
  async hasAllKeys(profileId: number): Promise<boolean> {
    const [row] = await this.sql<ProfileRow[]>`select * from profiles where id = ${profileId}`;
    return !!row && PROFILE_SECRETS.every(({ key }) => !!row.secrets?.[key]);
  }

  /** Key đã giải mã, cho pipeline. null nếu profile không còn. */
  async secretsFor(id: number | null): Promise<ProfileSecrets | null> {
    if (id === null) return null;
    const [row] = await this.sql<ProfileRow[]>`select * from profiles where id = ${id}`;
    if (!row) return null;
    const values: ProfileSecrets["values"] = {};
    const unreadable: ProfileSecretKey[] = [];
    for (const { key } of PROFILE_SECRETS) {
      const stored = row.secrets?.[key];
      if (!stored) continue;
      const plain = this.box?.open(stored.sealed) ?? null;
      if (plain) values[key] = plain;
      else unreadable.push(key);
    }
    return { id, name: row.name, values, unreadable, pool: row.kind === "acme" };
  }

  private def(key: string) {
    const def = isProfileSecretKey(key) ? PROFILE_SECRETS.find((s) => s.key === key) : undefined;
    if (!def) throw new NotFoundException(`Không có key "${key}"`);
    return def;
  }

  private async setKeyOn(row: ProfileRow, key: string, body: unknown): Promise<void> {
    const def = this.def(key);
    const raw = (body as { value?: unknown } | null)?.value;
    const value = typeof raw === "string" ? raw.trim() : "";
    if (!value) throw new BadRequestException(`Chưa nhập ${def.label}`);
    if (value.length > MAX_SECRET || /\s/.test(value)) throw new BadRequestException(`${def.label} không hợp lệ (không được có khoảng trắng)`);
    if (!this.box) throw new InternalServerErrorException("Server chưa có APP_SECRET trong .env nên không lưu được key");
    const secrets: StoredSecrets = { ...row.secrets, [def.key]: { sealed: this.box.seal(value), hint: secretHint(value) } };
    await this.save(row.id, secrets);
  }

  private async deleteKeyOn(row: ProfileRow, key: string): Promise<void> {
    const def = this.def(key);
    const secrets: StoredSecrets = { ...row.secrets };
    delete secrets[def.key];
    await this.save(row.id, secrets);
  }

  private async save(id: string, secrets: StoredSecrets): Promise<void> {
    await this.sql`update profiles set secrets = ${this.sql.json(secrets as never)}, updated_at = ${new Date()} where id = ${id}`;
  }

  private async acmeRow(): Promise<ProfileRow> {
    const [row] = await this.sql<ProfileRow[]>`select * from profiles where kind = 'acme' order by id limit 1`;
    if (!row) throw new InternalServerErrorException("Chưa có profile key của Acme (server chưa khởi động xong?)");
    return row;
  }

  private async userRow(userId: number): Promise<ProfileRow> {
    const [row] = await this.sql<ProfileRow[]>`select * from profiles where user_id = ${userId}`;
    if (row) return row;
    const now = new Date();
    const [created] = await this.sql<ProfileRow[]>`
      insert into profiles (name, kind, user_id, secrets, created_at, updated_at)
      values (${"Key của tôi"}, 'user', ${userId}, ${this.sql.json({} as never)}, ${now}, ${now})
      on conflict (user_id) do update set updated_at = profiles.updated_at
      returning *`;
    return created!;
  }

  private dto(row: ProfileRow): ProfileDto {
    const secrets = {} as Record<ProfileSecretKey, SecretState>;
    for (const { key } of PROFILE_SECRETS) {
      const stored = row.secrets?.[key];
      secrets[key] = { set: !!stored, hint: stored?.hint ?? null };
    }
    return {
      id: Number(row.id),
      name: row.name,
      note: row.note,
      secrets,
      createdAt: row.created_at.toISOString(),
      updatedAt: row.updated_at.toISOString(),
    };
  }
}
