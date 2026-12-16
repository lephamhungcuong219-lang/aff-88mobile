import { Injectable, Logger } from "@nestjs/common";
import { geminiCostUsd, type GeminiPrices, type GeminiTokens, type GeminiUsageReport, type GeminiUsageRow, type KeyMode } from "@media/shared";
import { DbService } from "../db/db.service.js";
import { SettingsService } from "./settings.service.js";

/** Ngày theo giờ VN, để gom theo ngày khớp với "tháng này" của trần chi phí. */
const VN_TZ = "Asia/Ho_Chi_Minh";

interface TokenSums {
  model: string;
  calls: string;
  input: string;
  cached: string;
  output: string;
  thoughts: string;
}

const empty = (): GeminiUsageRow => ({ calls: 0, input: 0, cached: 0, output: 0, thoughts: 0, costUsd: 0 });

/**
 * Lượt dùng Gemini đo thật (bảng gemini_usage): mỗi lần gọi Gemini có câu trả lời là một dòng số token.
 * Chi phí tính lúc xem: số token × giá hiện tại của model (SettingsService.geminiPrices).
 */
@Injectable()
export class GeminiUsageService {
  private readonly logger = new Logger(GeminiUsageService.name);

  constructor(
    private readonly db: DbService,
    private readonly settings: SettingsService,
  ) {}

  async record(entry: { runId: number; step: string; keyMode: KeyMode; acmeKeyId: number | null; model: string } & GeminiTokens): Promise<void> {
    try {
      await this.db.sql`
        insert into gemini_usage (run_id, step, model, key_mode, acme_key_id, input_tokens, cached_tokens, output_tokens, thought_tokens)
        values (${entry.runId}, ${entry.step}, ${entry.model}, ${entry.keyMode}, ${entry.acmeKeyId},
          ${entry.input}, ${entry.cached}, ${entry.output}, ${entry.thoughts})`;
    } catch (err) {
      // không làm hỏng bước đang chạy vì không ghi được số đo
      this.logger.warn(`Run ${entry.runId}: không ghi được lượt dùng Gemini: ${(err as Error).message}`);
    }
  }

  /** Báo cáo cho trang admin: `days` ngày gần nhất (tính theo ngày giờ VN, gồm hôm nay). */
  async report(days: number): Promise<GeminiUsageReport> {
    const settings = await this.settings.get();
    const prices = settings.geminiPrices;
    const [{ start: from }] = await this.db.sql<{ start: Date }[]>`
      select ((now() at time zone ${VN_TZ})::date - ${days - 1}::int)::timestamp at time zone ${VN_TZ} as start`;
    const sums = this.db.sql`count(*) as calls, sum(input_tokens) as input, sum(cached_tokens) as cached,
      sum(output_tokens) as output, sum(thought_tokens) as thoughts`;
    const where = this.db.sql`g.created_at >= ${from}`;

    const [byModel, byStep, byKey, byDay, runs] = await Promise.all([
      this.db.sql<(TokenSums & { key_mode: string })[]>`
        select model, key_mode, ${sums} from gemini_usage g where ${where} group by model, key_mode`,
      this.db.sql<(TokenSums & { step: string; key_mode: string })[]>`
        select step, model, key_mode, ${sums} from gemini_usage g where ${where} group by step, model, key_mode`,
      this.db.sql<(TokenSums & { acme_key_id: string | null; hint: string | null; label: string | null })[]>`
        select g.acme_key_id, k.hint, k.label, g.model, ${sums}
        from gemini_usage g left join acme_keys k on k.id = g.acme_key_id
        where ${where} and g.key_mode = 'acme' group by g.acme_key_id, k.hint, k.label, g.model`,
      this.db.sql<(TokenSums & { day: string; key_mode: string })[]>`
        select to_char(g.created_at at time zone ${VN_TZ}, 'YYYY-MM-DD') as day, key_mode, model, ${sums}
        from gemini_usage g where ${where} group by 1, key_mode, model`,
      this.db.sql<(TokenSums & { run_id: string; key_mode: string; status: string | null; videos: number | null })[]>`
        select g.run_id, g.key_mode, r.status, r.charged_videos as videos, g.model, ${sums}
        from gemini_usage g left join runs r on r.id = g.run_id
        where ${where} and g.run_id is not null group by g.run_id, g.key_mode, r.status, r.charged_videos, g.model`,
    ]);

    const unpriced = new Set<string>();
    const add = (row: GeminiUsageRow, s: TokenSums) => {
      const tokens = { input: Number(s.input), cached: Number(s.cached), output: Number(s.output), thoughts: Number(s.thoughts) };
      const cost = geminiCostUsd(tokens, prices[s.model]);
      if (cost === null) unpriced.add(s.model);
      row.calls += Number(s.calls);
      row.input += tokens.input;
      row.cached += tokens.cached;
      row.output += tokens.output;
      row.thoughts += tokens.thoughts;
      row.costUsd = row.costUsd === null || cost === null ? null : row.costUsd + cost;
    };
    /** Gom các dòng (đã tách theo model) theo khoá `key`. */
    const group = <S extends TokenSums, T extends object>(rows: S[], key: (s: S) => string, base: (s: S) => T) => {
      const map = new Map<string, T & GeminiUsageRow>();
      for (const s of rows) {
        const k = key(s);
        let row = map.get(k);
        if (!row) map.set(k, (row = { ...base(s), ...empty() }));
        add(row, s);
      }
      return [...map.values()];
    };
    const mode = (v: string) => (v === "acme" ? "acme" : "own") as KeyMode;
    const byCost = (a: GeminiUsageRow, b: GeminiUsageRow) => (b.costUsd ?? Infinity) - (a.costUsd ?? Infinity) || b.calls - a.calls;

    const total = { acme: empty(), own: empty() };
    for (const s of byModel) add(total[mode(s.key_mode)], s);
    const days$ = new Map<string, { day: string; acme: GeminiUsageRow; own: GeminiUsageRow }>();
    for (const s of byDay) {
      let d = days$.get(s.day);
      if (!d) days$.set(s.day, (d = { day: s.day, acme: empty(), own: empty() }));
      add(d[mode(s.key_mode)], s);
    }

    return {
      from: from.toISOString(),
      days,
      usdVnd: settings.usdVnd,
      prices,
      unpriced: [...unpriced].sort(),
      total,
      byModel: group(byModel, (s) => `${s.model}|${s.key_mode}`, (s) => ({ model: s.model, keyMode: mode(s.key_mode) })).sort(byCost),
      byStep: group(byStep, (s) => `${s.step}|${s.key_mode}`, (s) => ({ step: s.step, keyMode: mode(s.key_mode) })).sort(byCost),
      byAcmeKey: group(byKey, (s) => s.acme_key_id ?? "-", (s) => ({
        acmeKeyId: s.acme_key_id === null ? null : Number(s.acme_key_id),
        hint: s.hint,
        label: s.label,
      })).sort(byCost),
      byDay: [...days$.values()].sort((a, b) => b.day.localeCompare(a.day)),
      topRuns: group(runs, (s) => s.run_id, (s) => ({ runId: Number(s.run_id), keyMode: mode(s.key_mode), status: s.status, videos: s.videos }))
        .sort(byCost)
        .slice(0, 20),
    };
  }

  /** Model đã dùng trong `days` ngày qua mà chưa có giá (để cảnh báo admin). */
  async unpricedModels(prices: GeminiPrices, days = 31): Promise<string[]> {
    const rows = await this.db.sql<{ model: string }[]>`
      select distinct model from gemini_usage where created_at >= now() - make_interval(days => ${days})`;
    return rows.map((r) => r.model).filter((m) => !prices[m]).sort();
  }
}
