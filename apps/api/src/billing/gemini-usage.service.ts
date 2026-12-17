import { Injectable, Logger } from "@nestjs/common";
import {
  PRICE_ACME_KEYS,
  PRICE_OWN_KEYS,
  STEPS,
  geminiCostUsd,
  priceOn,
  type AttemptCost,
  type ChainEconomics,
  type EconomicsGroup,
  type EconomicsReport,
  type GeminiPrices,
  type GeminiTokens,
  type GeminiUsageReport,
  type GeminiUsageRow,
  type KeyMode,
  type RunAiCostDto,
  type StepKey,
  type UsageKeyMode,
} from "@media/shared";
import { DbService } from "../db/db.service.js";
import { SettingsService } from "./settings.service.js";

/** Ngày theo giờ VN: gom theo ngày khớp với "tháng này" của trần chi phí và với ngày hiệu lực của bảng giá. */
const VN_TZ = "Asia/Ho_Chi_Minh";

interface TokenSums {
  model: string;
  day: string;
  calls: string;
  input: string;
  cached: string;
  output: string;
  thoughts: string;
}

const empty = (): GeminiUsageRow => ({ calls: 0, input: 0, cached: 0, output: 0, thoughts: 0, costUsd: 0 });
const tokensOf = (s: TokenSums): GeminiTokens => ({
  input: Number(s.input),
  cached: Number(s.cached),
  output: Number(s.output),
  thoughts: Number(s.thoughts),
});
const modeOf = (keyMode: string, probe: boolean): UsageKeyMode => (probe ? "probe" : keyMode === "acme" ? "acme" : "own");
const today = () => new Date().toLocaleString("sv-SE", { timeZone: VN_TZ }).slice(0, 10);

/**
 * Lượt dùng Gemini đo thật (bảng gemini_usage): mỗi câu trả lời Gemini gửi về là một dòng số token.
 * Chi phí tính lúc xem: số token × giá của model tại ngày gọi (SettingsService.geminiPrices, có ngày hiệu lực).
 */
@Injectable()
export class GeminiUsageService {
  private readonly logger = new Logger(GeminiUsageService.name);

  constructor(
    private readonly db: DbService,
    private readonly settings: SettingsService,
  ) {}

  async record(
    entry: { runId: number; step: string; keyMode: KeyMode; probe: boolean; acmeKeyId: number | null; attempt: number; model: string } & GeminiTokens,
  ): Promise<void> {
    try {
      await this.db.sql`
        insert into gemini_usage (run_id, step, attempt, model, key_mode, probe, acme_key_id, input_tokens, cached_tokens, output_tokens, thought_tokens)
        values (${entry.runId}, ${entry.step}, ${entry.attempt}, ${entry.model}, ${entry.keyMode}, ${entry.probe}, ${entry.acmeKeyId},
          ${entry.input}, ${entry.cached}, ${entry.output}, ${entry.thoughts})`;
    } catch (err) {
      // không làm hỏng bước đang chạy vì không ghi được số đo
      this.logger.warn(`Run ${entry.runId}: không ghi được lượt dùng Gemini: ${(err as Error).message}`);
    }
  }

  /** Mốc đầu khoảng xem: `days` ngày gần nhất theo ngày giờ VN, gồm hôm nay. */
  private async since(days: number): Promise<Date> {
    const [row] = await this.db.sql<{ start: Date }[]>`
      select ((now() at time zone ${VN_TZ})::date - ${days - 1}::int)::timestamp at time zone ${VN_TZ} as start`;
    return row!.start;
  }

  /** Báo cáo lượt dùng cho trang admin. */
  async report(days: number): Promise<GeminiUsageReport> {
    const settings = await this.settings.get();
    const prices = settings.geminiPrices;
    const from = await this.since(days);
    const sums = this.db.sql`to_char(g.created_at at time zone ${VN_TZ}, 'YYYY-MM-DD') as day, g.model, count(*) as calls,
      sum(g.input_tokens) as input, sum(g.cached_tokens) as cached, sum(g.output_tokens) as output, sum(g.thought_tokens) as thoughts`;
    const where = this.db.sql`g.created_at >= ${from}`;
    type Mode = { key_mode: string; probe: boolean };

    const [byModel, byStep, byKey, runs] = await Promise.all([
      this.db.sql<(TokenSums & Mode)[]>`
        select g.key_mode, g.probe, ${sums} from gemini_usage g where ${where} group by 1, 2, 3, 4`,
      this.db.sql<(TokenSums & Mode & { step: string })[]>`
        select g.step, g.key_mode, g.probe, ${sums} from gemini_usage g where ${where} group by 1, 2, 3, 4, 5`,
      this.db.sql<(TokenSums & { acme_key_id: string | null; hint: string | null; label: string | null })[]>`
        select g.acme_key_id, k.hint, k.label, ${sums}
        from gemini_usage g left join acme_keys k on k.id = g.acme_key_id
        where ${where} and g.key_mode = 'acme' group by 1, 2, 3, 4, 5`,
      this.db.sql<(TokenSums & Mode & { run_id: string; status: string | null; videos: number | null })[]>`
        select g.run_id, g.key_mode, g.probe, r.status, r.charged_videos as videos, ${sums}
        from gemini_usage g left join runs r on r.id = g.run_id
        where ${where} and g.run_id is not null group by 1, 2, 3, 4, 5, 6, 7`,
    ]);

    const unpriced = new Set<string>();
    const add = (row: GeminiUsageRow, s: TokenSums) => {
      const tokens = tokensOf(s);
      const cost = geminiCostUsd(tokens, priceOn(prices[s.model], s.day));
      if (cost === null) unpriced.add(s.model);
      row.calls += Number(s.calls);
      row.input += tokens.input;
      row.cached += tokens.cached;
      row.output += tokens.output;
      row.thoughts += tokens.thoughts;
      row.costUsd = row.costUsd === null || cost === null ? null : row.costUsd + cost;
    };
    /** Gom các dòng (đã tách theo model và ngày) theo khoá `key`. */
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
    const byCost = (a: GeminiUsageRow, b: GeminiUsageRow) => (b.costUsd ?? Infinity) - (a.costUsd ?? Infinity) || b.calls - a.calls;

    const total = { acme: empty(), own: empty(), probe: empty() };
    const days$ = new Map<string, { day: string; acme: GeminiUsageRow; own: GeminiUsageRow; probe: GeminiUsageRow }>();
    for (const s of byModel) {
      const mode = modeOf(s.key_mode, s.probe);
      add(total[mode], s);
      let d = days$.get(s.day);
      if (!d) days$.set(s.day, (d = { day: s.day, acme: empty(), own: empty(), probe: empty() }));
      add(d[mode], s);
    }

    return {
      from: from.toISOString(),
      days,
      usdVnd: settings.usdVnd,
      prices,
      unpriced: [...unpriced].sort(),
      total,
      byModel: group(byModel, (s) => `${s.model}|${modeOf(s.key_mode, s.probe)}`, (s) => ({ model: s.model, keyMode: modeOf(s.key_mode, s.probe) })).sort(byCost),
      byStep: group(byStep, (s) => `${s.step}|${modeOf(s.key_mode, s.probe)}`, (s) => ({ step: s.step, keyMode: modeOf(s.key_mode, s.probe) })).sort(byCost),
      byAcmeKey: group(byKey, (s) => s.acme_key_id ?? "-", (s) => ({
        acmeKeyId: s.acme_key_id === null ? null : Number(s.acme_key_id),
        hint: s.hint,
        label: s.label,
      })).sort(byCost),
      byDay: [...days$.values()].sort((a, b) => b.day.localeCompare(a.day)),
      topRuns: group(runs, (s) => s.run_id, (s) => ({ runId: Number(s.run_id), keyMode: modeOf(s.key_mode, s.probe), status: s.status, videos: s.videos }))
        .sort(byCost)
        .slice(0, 20),
    };
  }

  /**
   * Thu chi theo chuỗi chạy tiếp (run gốc + các lần "Chạy tiếp" khi run trước chưa thành công): chuỗi có run tạo
   * trong `days` ngày qua. Thu = tiền trừ ví của các run trong chuỗi; chi = Gemini đo thật (key Acme và run đo chi phí;
   * run dùng key của người dùng thì chi là tiền người dùng trả Google, Acme không mất).
   */
  async economics(days: number): Promise<EconomicsReport> {
    const settings = await this.settings.get();
    const prices = settings.geminiPrices;
    const from = await this.since(days);

    const [runs, usage] = await Promise.all([
      this.db.sql<
        { id: string; root: string; status: string; key_mode: string; probe: boolean; charged: string | null; delivered: number }[]
      >`
        with recursive chain as (
          select r.id, r.id as root from runs r
          where r.resumed_from is null or not exists (select 1 from runs p where p.id = r.resumed_from and p.status <> 'success')
          union all
          select r.id, c.root from runs r
          join chain c on r.resumed_from = c.id
          join runs p on p.id = c.id
          where p.status <> 'success'
        )
        select r.id, c.root, r.status, r.key_mode, r.probe, r.charged_amount as charged,
          case when r.status = 'success' then coalesce(jsonb_array_length(r.result->'videos'), 0) else 0 end as delivered
        from chain c join runs r on r.id = c.id
        where c.root in (select c2.root from chain c2 join runs r2 on r2.id = c2.id where r2.created_at >= ${from})`,
      this.db.sql<(TokenSums & { run_id: string; step: string; attempt: number; step_status: string | null })[]>`
        select g.run_id, g.step, g.attempt, s.status as step_status, to_char(g.created_at at time zone ${VN_TZ}, 'YYYY-MM-DD') as day,
          g.model, count(*) as calls, sum(g.input_tokens) as input, sum(g.cached_tokens) as cached,
          sum(g.output_tokens) as output, sum(g.thought_tokens) as thoughts
        from gemini_usage g left join run_steps s on s.run_id = g.run_id and s.step_key = g.step
        where g.run_id is not null and g.created_at >= ${new Date(from.getTime() - 30 * 86_400_000)}
        group by 1, 2, 3, 4, 5, 6`,
    ]);

    const unpriced = new Set<string>();
    const vnd = (s: TokenSums, day = s.day) => {
      const cost = geminiCostUsd(tokensOf(s), priceOn(prices[s.model], day));
      if (cost === null) unpriced.add(s.model);
      return (cost ?? 0) * settings.usdVnd;
    };

    // chi phí theo run (giá ngày gọi, và giá của mốc sắp tới nếu có)
    const now = today();
    const upcomingDay =
      Object.values(prices)
        .flat()
        .map((p) => p.from)
        .filter((d): d is string => !!d && d > now)
        .sort()[0] ?? null;
    const runCost = new Map<string, { vnd: number; upcoming: number; calls: number }>();
    for (const u of usage) {
      const c = runCost.get(u.run_id) ?? { vnd: 0, upcoming: 0, calls: 0 };
      c.vnd += vnd(u);
      if (upcomingDay) c.upcoming += vnd(u, upcomingDay);
      c.calls += Number(u.calls);
      runCost.set(u.run_id, c);
    }

    // gom run thành chuỗi
    const chains = new Map<string, ChainEconomics & { upcoming: number }>();
    for (const r of runs) {
      let c = chains.get(r.root);
      if (!c) {
        c = { rootId: Number(r.root), runIds: [], keyMode: "own", status: r.status, videos: 0, revenueVnd: 0, costVnd: 0, marginVnd: 0, calls: 0, upcoming: 0 };
        chains.set(r.root, c);
      }
      c.runIds.push(Number(r.id));
      if (Number(r.id) >= Math.max(...c.runIds)) c.status = r.status;
      if (r.probe) c.keyMode = "probe";
      else if (c.keyMode !== "probe" && r.key_mode === "acme") c.keyMode = "acme";
      c.videos += Number(r.delivered);
      c.revenueVnd += Number(r.charged ?? 0);
      const cost = runCost.get(r.id);
      if (cost) {
        c.costVnd += cost.vnd;
        c.upcoming += cost.upcoming;
        c.calls += cost.calls;
      }
    }

    const group = (): EconomicsGroup & { upcoming: number } => ({
      chains: 0,
      succeeded: 0,
      videos: 0,
      revenueVnd: 0,
      costVnd: 0,
      marginVnd: 0,
      costPerVideo: null,
      marginPerVideo: null,
      lostVnd: 0,
      upcoming: 0,
    });
    const groups = { acme: group(), own: group(), probe: group() };
    const list: ChainEconomics[] = [];
    for (const c of chains.values()) {
      c.runIds.sort((a, b) => a - b);
      c.costVnd = Math.round(c.costVnd);
      // key của người dùng: Gemini do người dùng trả, Acme không mất
      c.marginVnd = c.revenueVnd - (c.keyMode === "own" ? 0 : c.costVnd);
      const g = groups[c.keyMode];
      g.chains += 1;
      if (c.status === "success") g.succeeded += 1;
      g.videos += c.videos;
      g.revenueVnd += c.revenueVnd;
      g.costVnd += c.costVnd;
      g.marginVnd += c.marginVnd;
      g.upcoming += c.upcoming;
      if (c.videos === 0 && c.status !== "queued" && c.status !== "running") g.lostVnd += c.costVnd;
      const { upcoming: _u, ...plain } = c;
      list.push(plain);
    }
    for (const g of Object.values(groups)) {
      g.costPerVideo = g.videos ? Math.round(g.costVnd / g.videos) : null;
      g.marginPerVideo = g.videos ? Math.round(g.marginVnd / g.videos) : null;
    }
    const acme = groups.acme;
    const upcoming = upcomingDay
      ? {
          from: upcomingDay,
          costPerVideo: acme.videos ? Math.round(acme.upcoming / acme.videos) : null,
          marginPerVideo: acme.videos ? Math.round((acme.revenueVnd - acme.upcoming) / acme.videos) : null,
        }
      : null;

    // chi phí theo lần chạy thứ mấy của từng bước Gemini (chỉ các run trong khoảng xem)
    const inWindow = new Set(runs.map((r) => r.id));
    const maxAttempt = new Map<string, number>();
    for (const u of usage) {
      if (!inWindow.has(u.run_id)) continue;
      const k = `${u.run_id}|${u.step}`;
      maxAttempt.set(k, Math.max(maxAttempt.get(k) ?? 0, u.attempt));
    }
    const attempts = new Map<string, AttemptCost & { runs: Set<string> }>();
    const okSeen = new Set<string>();
    for (const u of usage) {
      if (!inWindow.has(u.run_id)) continue;
      const k = `${u.step}|${u.attempt}`;
      let a = attempts.get(k);
      if (!a) attempts.set(k, (a = { step: u.step, attempt: u.attempt, calls: 0, ok: 0, failed: 0, costVnd: 0, avgVnd: 0, runs: new Set() }));
      a.calls += Number(u.calls);
      a.costVnd += vnd(u);
      const runStep = `${u.run_id}|${u.step}|${u.attempt}`;
      if (a.runs.has(runStep)) continue;
      a.runs.add(runStep);
      const last = maxAttempt.get(`${u.run_id}|${u.step}`) === u.attempt;
      if (last && u.step_status === "success") {
        a.ok += 1;
        okSeen.add(runStep);
      } else if (!last || u.step_status === "failed" || u.step_status === "cancelled") {
        a.failed += 1;
      }
    }
    const attemptList = [...attempts.values()]
      .map(({ runs: r, ...a }) => ({ ...a, costVnd: Math.round(a.costVnd), avgVnd: r.size ? Math.round(a.costVnd / r.size) : 0 }))
      .sort((a, b) => a.step.localeCompare(b.step) || a.attempt - b.attempt);

    return {
      from: from.toISOString(),
      days,
      usdVnd: settings.usdVnd,
      unpriced: [...unpriced].sort(),
      price: { acme: PRICE_ACME_KEYS, own: PRICE_OWN_KEYS },
      groups: {
        acme: strip(groups.acme),
        own: strip(groups.own),
        probe: strip(groups.probe),
      },
      attempts: attemptList,
      worstChains: list
        .filter((c) => c.keyMode !== "own")
        .sort((a, b) => a.marginVnd - b.marginVnd)
        .slice(0, 20),
      upcoming,
    };
  }

  /** Chi phí Gemini của một run (trang run, chỉ cho Dev / admin xem). */
  async runCost(runId: number): Promise<RunAiCostDto> {
    const settings = await this.settings.get();
    const rows = await this.db.sql<(TokenSums & { step: StepKey; attempt: number })[]>`
      select g.step, g.attempt, to_char(g.created_at at time zone ${VN_TZ}, 'YYYY-MM-DD') as day, g.model, count(*) as calls,
        sum(g.input_tokens) as input, sum(g.cached_tokens) as cached, sum(g.output_tokens) as output, sum(g.thought_tokens) as thoughts
      from gemini_usage g where g.run_id = ${runId} group by 1, 2, 3, 4`;
    const unpriced = new Set<string>();
    const steps = new Map<string, { step: StepKey; attempt: number; calls: number; vnd: number }>();
    for (const r of rows) {
      const usd = geminiCostUsd(tokensOf(r), priceOn(settings.geminiPrices[r.model], r.day));
      if (usd === null) unpriced.add(r.model);
      const k = `${r.step}|${r.attempt}`;
      const s = steps.get(k) ?? { step: r.step, attempt: r.attempt, calls: 0, vnd: 0 };
      s.calls += Number(r.calls);
      s.vnd += (usd ?? 0) * settings.usdVnd;
      steps.set(k, s);
    }
    const list = [...steps.values()]
      .map((s) => ({ ...s, vnd: Math.round(s.vnd) }))
      .sort((a, b) => STEPS.findIndex((x) => x.key === a.step) - STEPS.findIndex((x) => x.key === b.step) || a.attempt - b.attempt);
    return {
      vnd: list.reduce((n, s) => n + s.vnd, 0),
      calls: list.reduce((n, s) => n + s.calls, 0),
      unpriced: [...unpriced].sort(),
      steps: list,
    };
  }

  /** Model đã dùng trong `days` ngày qua mà chưa có giá (để cảnh báo admin). */
  async unpricedModels(prices: GeminiPrices, days = 31): Promise<string[]> {
    const rows = await this.db.sql<{ model: string }[]>`
      select distinct model from gemini_usage where created_at >= now() - make_interval(days => ${days})`;
    return rows.map((r) => r.model).filter((m) => !prices[m]?.length).sort();
  }
}

function strip(g: EconomicsGroup & { upcoming: number }): EconomicsGroup {
  const { upcoming: _u, ...rest } = g;
  return { ...rest, costVnd: Math.round(rest.costVnd), marginVnd: Math.round(rest.marginVnd), lostVnd: Math.round(rest.lostVnd) };
}
