"use client";

/**
 * Admin → Chi phí AI: lượt dùng Gemini đo thật (apps/api billing/gemini-usage.service.ts). Mỗi lần gọi Gemini có câu trả lời
 * là một dòng số token; chi phí = token × bảng giá ở đây (USD / 1 triệu token), quy ra đồng theo tỉ giá. Sửa giá thì cả lịch sử
 * tính lại. Phần key Acme cộng vào trần chi phí tháng (tab Tổng quan).
 */
import { useCallback, useEffect, useState } from "react";
import { isStepKey, stepLabel, type GeminiPrices, type GeminiUsageReport, type GeminiUsageRow } from "@media/shared";
import { request } from "@/client/api";
import { money } from "@/lib/pricing";

type Runner = <T>(fn: () => Promise<T>, ok?: string) => Promise<T | undefined>;

const adm = <T,>(path: string, init?: RequestInit) => request<T>(`/api/acmeemca/kratos${path}`, init);
const num = (n: number) => n.toLocaleString("vi-VN");
const usd = (n: number) => `$${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: n < 1 ? 4 : 2 })}`;
const mode = (m: "acme" | "own") => (m === "acme" ? "Key Acme" : "Key người dùng");

interface PriceDraft {
  model: string;
  input: string;
  output: string;
  cachedInput: string;
}

function Cost({ row, rate }: { row: GeminiUsageRow; rate: number }) {
  if (row.costUsd === null) return <span className="adm__err" title="Có model chưa có giá trong nhóm này">chưa đủ giá</span>;
  return (
    <>
      {money(Math.round(row.costUsd * rate))} <span className="adm__muted">· {usd(row.costUsd)}</span>
    </>
  );
}

/** Các cột số token chung của mọi bảng. */
function TokenCells({ row, rate }: { row: GeminiUsageRow; rate: number }) {
  return (
    <>
      <td>{num(row.calls)}</td>
      <td>
        {num(row.input)}
        {row.cached > 0 && <span className="adm__muted"> · cache {num(row.cached)}</span>}
      </td>
      <td>{num(row.output)}</td>
      <td>{num(row.thoughts)}</td>
      <td>
        <Cost row={row} rate={rate} />
      </td>
    </>
  );
}

const TOKEN_HEAD = (
  <>
    <th>Lần gọi</th>
    <th>Token vào</th>
    <th>Token ra</th>
    <th>Token suy nghĩ</th>
    <th>Chi phí</th>
  </>
);

export function GeminiUsageTab({ run }: { run: Runner }) {
  const [days, setDays] = useState(30);
  const [data, setData] = useState<GeminiUsageReport | null>(null);
  const [prices, setPrices] = useState<PriceDraft[]>([]);
  const [rate, setRate] = useState("");
  const load = useCallback(() => {
    void run(() => adm<GeminiUsageReport>(`/gemini-usage?days=${days}`)).then((d) => {
      if (!d) return;
      setData(d);
      setRate(String(d.usdVnd));
      const drafts: PriceDraft[] = Object.entries(d.prices).map(([model, p]) => ({
        model,
        input: String(p.input),
        output: String(p.output),
        cachedInput: p.cachedInput === undefined ? "" : String(p.cachedInput),
      }));
      // model đã dùng mà chưa có giá: thêm sẵn một dòng để nhập
      for (const m of d.unpriced) drafts.push({ model: m, input: "", output: "", cachedInput: "" });
      setPrices(drafts);
    });
  }, [run, days]);
  useEffect(load, [load]);

  if (!data) return <p className="adm__muted">Đang tải…</p>;
  const r = data.usdVnd;
  const setPrice = (i: number, patch: Partial<PriceDraft>) => setPrices(prices.map((p, j) => (j === i ? { ...p, ...patch } : p)));
  const save = () => {
    const out: GeminiPrices = {};
    for (const p of prices) {
      const model = p.model.trim();
      if (!model || (p.input.trim() === "" && p.output.trim() === "")) continue;
      out[model] = { input: Number(p.input), output: Number(p.output), ...(p.cachedInput.trim() !== "" ? { cachedInput: Number(p.cachedInput) } : {}) };
    }
    void run(
      () => adm("/settings", { method: "PUT", body: JSON.stringify({ geminiPrices: out, usdVnd: Number(rate) }) }),
      "Đã lưu bảng giá",
    ).then(load);
  };

  return (
    <div className="adm__grid">
      <section className="adm__card adm__wide">
        <div className="adm__row">
          <h3 style={{ margin: 0, marginRight: "auto" }}>Lượt dùng Gemini (đo thật)</h3>
          <label>
            Khoảng xem{" "}
            <select value={days} onChange={(e) => setDays(Number(e.target.value))}>
              {[1, 7, 30, 90].map((d) => (
                <option key={d} value={d}>
                  {d === 1 ? "Hôm nay" : `${d} ngày`}
                </option>
              ))}
            </select>
          </label>
        </div>
        <p className="adm__muted">
          Mỗi lần gọi Gemini có câu trả lời được ghi số token, kể cả run lỗi, câu trả lời sai quy tắc và các lần tự chạy lại (Google tính tiền
          cả những lần đó). Lần gọi lỗi HTTP (hết hạn mức, key hỏng) không tốn tiền nên không ghi. Chi phí = token × bảng giá bên dưới, quy ra
          đồng theo tỉ giá {num(r)}đ/USD. Từ {new Date(data.from).toLocaleDateString("vi-VN")}.
        </p>
        {data.unpriced.length > 0 && (
          <p className="adm__warn">
            Model chưa có giá: <b>{data.unpriced.join(", ")}</b>. Chi phí của chúng chưa được tính (cả vào trần key Acme). Nhập giá ở bảng giá
            bên dưới.
          </p>
        )}
        <table className="adm__table">
          <thead>
            <tr>
              <th />
              {TOKEN_HEAD}
            </tr>
          </thead>
          <tbody>
            {(["acme", "own"] as const).map((m) => (
              <tr key={m}>
                <td>{mode(m)}</td>
                <TokenCells row={data.total[m]} rate={r} />
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section className="adm__card adm__wide">
        <h3>Theo bước</h3>
        {data.byStep.length === 0 ? (
          <p className="adm__muted">Chưa có lượt gọi nào trong khoảng này.</p>
        ) : (
          <table className="adm__table">
            <thead>
              <tr>
                <th>Bước</th>
                <th>Key</th>
                {TOKEN_HEAD}
              </tr>
            </thead>
            <tbody>
              {data.byStep.map((s) => (
                <tr key={`${s.step}|${s.keyMode}`}>
                  <td>{isStepKey(s.step) ? stepLabel(s.step) : s.step}</td>
                  <td>{mode(s.keyMode)}</td>
                  <TokenCells row={s} rate={r} />
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <section className="adm__card adm__wide">
        <h3>Theo model</h3>
        {data.byModel.length === 0 ? (
          <p className="adm__muted">—</p>
        ) : (
          <table className="adm__table">
            <thead>
              <tr>
                <th>Model</th>
                <th>Key</th>
                {TOKEN_HEAD}
              </tr>
            </thead>
            <tbody>
              {data.byModel.map((s) => (
                <tr key={`${s.model}|${s.keyMode}`}>
                  <td className="adm__mono">{s.model}</td>
                  <td>{mode(s.keyMode)}</td>
                  <TokenCells row={s} rate={r} />
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <section className="adm__card adm__wide">
        <h3>Theo key Gemini của Acme</h3>
        <p className="adm__muted">Đối chiếu với trang Usage / Billing của từng project trong Google AI Studio.</p>
        {data.byAcmeKey.length === 0 ? (
          <p className="adm__muted">—</p>
        ) : (
          <table className="adm__table">
            <thead>
              <tr>
                <th>Key</th>
                {TOKEN_HEAD}
              </tr>
            </thead>
            <tbody>
              {data.byAcmeKey.map((k) => (
                <tr key={k.acmeKeyId ?? "-"}>
                  <td>
                    {k.acmeKeyId === null ? (
                      <span className="adm__muted">key đã xoá</span>
                    ) : (
                      <>
                        #{k.acmeKeyId} <span className="adm__mono">{k.hint}</span> {k.label && <span className="adm__muted">· {k.label}</span>}
                      </>
                    )}
                  </td>
                  <TokenCells row={k} rate={r} />
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <section className="adm__card">
        <h3>Theo ngày</h3>
        <table className="adm__table">
          <thead>
            <tr>
              <th>Ngày</th>
              <th>Key Acme</th>
              <th>Key người dùng</th>
            </tr>
          </thead>
          <tbody>
            {data.byDay.map((d) => (
              <tr key={d.day}>
                <td>{new Date(`${d.day}T00:00:00`).toLocaleDateString("vi-VN")}</td>
                <td>
                  <Cost row={d.acme} rate={r} /> <span className="adm__muted">· {num(d.acme.calls)} lần</span>
                </td>
                <td>
                  <Cost row={d.own} rate={r} /> <span className="adm__muted">· {num(d.own.calls)} lần</span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section className="adm__card">
        <h3>Run tốn nhiều nhất</h3>
        <table className="adm__table">
          <thead>
            <tr>
              <th>Run</th>
              <th>Key</th>
              <th>Kết quả</th>
              <th>Lần gọi</th>
              <th>Chi phí</th>
            </tr>
          </thead>
          <tbody>
            {data.topRuns.map((t) => (
              <tr key={t.runId}>
                <td>#{t.runId}</td>
                <td>{mode(t.keyMode)}</td>
                <td>
                  {t.status ?? "—"}
                  {t.videos ? <span className="adm__muted"> · {t.videos} video</span> : null}
                </td>
                <td>{num(t.calls)}</td>
                <td>
                  <Cost row={t} rate={r} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section className="adm__card adm__wide">
        <h3>Bảng giá Gemini</h3>
        <p className="adm__muted">
          USD cho 1 triệu token, theo trang giá của Google (ai.google.dev/pricing). Token suy nghĩ tính theo giá output; model TTS: output là
          token âm thanh. Để trống giá cache thì tính như input. Giá mặc định lấy từ trang tổng hợp, cần đối chiếu lại.
        </p>
        <table className="adm__table">
          <thead>
            <tr>
              <th>Model</th>
              <th>Input</th>
              <th>Output</th>
              <th>Input từ cache</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {prices.map((p, i) => (
              <tr key={i}>
                <td>
                  <input className="adm__mono" value={p.model} onChange={(e) => setPrice(i, { model: e.target.value })} placeholder="gemini-..." />
                </td>
                <td>
                  <input inputMode="decimal" value={p.input} onChange={(e) => setPrice(i, { input: e.target.value })} />
                </td>
                <td>
                  <input inputMode="decimal" value={p.output} onChange={(e) => setPrice(i, { output: e.target.value })} />
                </td>
                <td>
                  <input inputMode="decimal" value={p.cachedInput} onChange={(e) => setPrice(i, { cachedInput: e.target.value })} />
                </td>
                <td>
                  <button type="button" className="btn btn--sm" onClick={() => setPrices(prices.filter((_, j) => j !== i))}>
                    Bỏ
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="adm__row">
          <button type="button" className="btn btn--sm" onClick={() => setPrices([...prices, { model: "", input: "", output: "", cachedInput: "" }])}>
            Thêm model
          </button>
          <label>
            Tỉ giá (đ/USD) <input value={rate} onChange={(e) => setRate(e.target.value.replace(/\D/g, ""))} />
          </label>
          <button type="button" className="btn btn--sm btn--primary" onClick={save}>
            Lưu bảng giá
          </button>
        </div>
      </section>
    </div>
  );
}
