import { Inject, Injectable, Logger } from "@nestjs/common";
import type { SystemEventDto, SystemEventListDto } from "@media/shared";
import { APP_CONFIG, type AppConfig } from "../config/config.js";
import { DbService } from "../db/db.service.js";

export type AlertLevel = "error" | "warn";

/** Cùng một sự cố (cùng fingerprint, chưa xử lý) chỉ gửi cảnh báo lại sau chừng này. */
const REALERT_MS = 30 * 60_000;
const SEND_TIMEOUT_MS = 10_000;

interface EventRow {
  id: string;
  level: AlertLevel;
  kind: string;
  fingerprint: string;
  message: string;
  detail: Record<string, unknown>;
  count: number;
  first_at: Date;
  last_at: Date;
  alerted_at: Date | null;
  resolved_at: Date | null;
}

/**
 * Sự kiện hệ thống (lỗi, cảnh báo vận hành): lưu vào bảng system_events (trang admin → Hệ thống) và gửi tới kênh
 * cảnh báo (Telegram, webhook Slack / Discord) nếu đã cấu hình. Gộp sự cố lặp lại theo fingerprint: chỉ tăng bộ đếm,
 * gửi lại tối đa mỗi 30 phút. Không bao giờ ném lỗi ra ngoài (ghi sự kiện không được làm hỏng việc đang làm).
 */
@Injectable()
export class AlertsService {
  private readonly logger = new Logger("Alerts");
  /** Khi DB lỗi: vẫn gửi cảnh báo, chống gửi dồn bằng bộ nhớ. */
  private readonly sentAt = new Map<string, number>();

  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly db: DbService,
  ) {}

  /** Kênh cảnh báo đang bật. */
  channels(): string[] {
    const out: string[] = [];
    if (this.config.alerts.telegram) out.push("telegram");
    if (this.config.alerts.webhookUrl) out.push("webhook");
    return out;
  }

  /**
   * Ghi một sự kiện. `fingerprint` gộp các lần lặp lại của cùng sự cố (mặc định: kind + message).
   * `notify: false`: chỉ lưu, không gửi kênh cảnh báo.
   */
  async record(
    level: AlertLevel,
    kind: string,
    message: string,
    detail: Record<string, unknown> = {},
    opts: { fingerprint?: string; notify?: boolean } = {},
  ): Promise<void> {
    const text = message.slice(0, 1000);
    const fingerprint = (opts.fingerprint ?? `${kind}:${text}`).slice(0, 300);
    (level === "error" ? this.logger.error : this.logger.warn).call(this.logger, `[${kind}] ${text}`);
    let row: EventRow | undefined;
    try {
      [row] = await this.db.sql<EventRow[]>`
        insert into system_events (level, kind, fingerprint, message, detail)
        values (${level}, ${kind}, ${fingerprint}, ${text}, ${this.db.sql.json(detail as never)})
        on conflict (fingerprint) where resolved_at is null do update
          set count = system_events.count + 1, last_at = now(), level = excluded.level,
              message = excluded.message, detail = excluded.detail
        returning *`;
    } catch (err) {
      this.logger.error(`Không ghi được sự kiện vào DB: ${(err as Error).message}`);
    }
    if (opts.notify === false) return;
    // đã ghi được vào DB: chống gửi dồn theo sự kiện đang mở (sự cố đã xử lý rồi quay lại = sự kiện mới, báo ngay);
    // DB lỗi: theo bộ nhớ
    const last = row ? (row.alerted_at?.getTime() ?? 0) : (this.sentAt.get(fingerprint) ?? 0);
    if (Date.now() - last < REALERT_MS) return;
    this.sentAt.set(fingerprint, Date.now());
    if (row) {
      await this.db.sql`update system_events set alerted_at = now() where id = ${row.id}`.catch(() => undefined);
    }
    const count = row && row.count > 1 ? ` (lần thứ ${row.count})` : "";
    await this.send(`${level === "error" ? "🔴" : "🟠"} ${kind}${count}\n${text}`);
  }

  /** Sự cố đã hết (ví dụ ổ đĩa đã trống lại): đóng sự kiện đang mở cùng fingerprint. */
  async resolve(fingerprint: string): Promise<void> {
    this.sentAt.delete(fingerprint);
    await this.db.sql`update system_events set resolved_at = now() where fingerprint = ${fingerprint} and resolved_at is null`
      .catch(() => undefined);
  }

  async resolveById(id: number, resolved: boolean): Promise<void> {
    if (resolved) await this.db.sql`update system_events set resolved_at = now() where id = ${id} and resolved_at is null`;
    else {
      // mở lại: chỉ khi chưa có sự kiện đang mở cùng fingerprint (chỉ mục duy nhất)
      await this.db.sql`
        update system_events e set resolved_at = null where id = ${id}
          and not exists (select 1 from system_events o where o.fingerprint = e.fingerprint and o.resolved_at is null)`;
    }
  }

  async list(options: { open?: boolean; limit: number; offset: number }): Promise<SystemEventListDto> {
    const where = options.open ? this.db.sql`where resolved_at is null` : this.db.sql``;
    const rows = await this.db.sql<EventRow[]>`
      select * from system_events ${where} order by resolved_at is null desc, last_at desc limit ${options.limit} offset ${options.offset}`;
    const [{ total, open }] = await this.db.sql<{ total: number; open: number }[]>`
      select count(*)::int as total, count(*) filter (where resolved_at is null)::int as open from system_events`;
    return { items: rows.map(toDto), total, open, channels: this.channels() };
  }

  /** Gửi tin thật tới mọi kênh (nút "Gửi thử" ở trang admin). Trả về kênh đã gửi được. */
  async test(): Promise<{ sent: string[]; failed: string[] }> {
    return this.send(`✅ Thử cảnh báo từ Acme (${this.config.alerts.env}): kênh này đang nhận được cảnh báo.`);
  }

  private async send(body: string): Promise<{ sent: string[]; failed: string[] }> {
    const text = `[Acme · ${this.config.alerts.env}] ${body}`.slice(0, 3900);
    const sent: string[] = [];
    const failed: string[] = [];
    const { telegram, webhookUrl } = this.config.alerts;
    const jobs: Promise<void>[] = [];
    if (telegram) {
      jobs.push(
        post(`https://api.telegram.org/bot${telegram.token}/sendMessage`, { chat_id: telegram.chatId, text, disable_web_page_preview: true })
          .then(() => void sent.push("telegram"))
          .catch((err) => {
            failed.push("telegram");
            this.logger.warn(`Không gửi được Telegram: ${(err as Error).message}`);
          }),
      );
    }
    if (webhookUrl) {
      jobs.push(
        // Slack đọc "text", Discord đọc "content"
        post(webhookUrl, { text, content: text })
          .then(() => void sent.push("webhook"))
          .catch((err) => {
            failed.push("webhook");
            this.logger.warn(`Không gửi được webhook cảnh báo: ${(err as Error).message}`);
          }),
      );
    }
    await Promise.all(jobs);
    return { sent, failed };
  }
}

async function post(url: string, body: unknown): Promise<void> {
  const res = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
}

function toDto(r: EventRow): SystemEventDto {
  return {
    id: Number(r.id),
    level: r.level,
    kind: r.kind,
    message: r.message,
    detail: r.detail ?? {},
    count: r.count,
    firstAt: r.first_at.toISOString(),
    lastAt: r.last_at.toISOString(),
    alertedAt: r.alerted_at?.toISOString() ?? null,
    resolvedAt: r.resolved_at?.toISOString() ?? null,
  };
}
