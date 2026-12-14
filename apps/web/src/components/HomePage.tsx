"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { lighterParams, PARAMS, type ParamValues } from "@media/shared";
import { api, ApiError } from "@/client/api";
import { rememberRun } from "@/client/run-cache";
import { useT } from "@/i18n/client";
import { apiErrorText } from "@/lib/errors";
import { acceptFirstRun, refreshAccount, setPreferredKeys, useAccount, type KeyMode } from "@/lib/account";
import { money, PRICE_ACME_KEYS, PRICE_OWN_KEYS } from "@/lib/pricing";
import { ArrowRightIcon, SlidersIcon } from "./icons";
import { costState, estimateVideos, formFromValues, labelFor, maxVideosFor, showValue, ProcessSettingsPanel, validate, valuesFromForm, type Form } from "./ProcessSettings";
import { Checkbox, Dialog } from "./ui";

const FALLBACK: ParamValues = Object.fromEntries(PARAMS.map((p) => [p.key, p.fallback]));
const DRAFT_KEY = "acme_draft_url";

export function HomePage() {
  const t = useT();
  const router = useRouter();
  const search = useSearchParams();
  const account = useAccount();
  const [url, setUrl] = useState("");
  const [defaults, setDefaults] = useState<Form>(() => formFromValues(FALLBACK));
  const [form, setForm] = useState<Form>(defaults);
  const [panelOpen, setPanelOpen] = useState(false);
  const [ownKeysReady, setOwnKeysReady] = useState<boolean | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [disclaimer, setDisclaimer] = useState(false);
  const [original, setOriginal] = useState("40");
  /** Về từ một run bị khoá (bước Gemini hết lượt chạy lại): cấu hình nhẹ hơn đã điền sẵn. */
  const [prefill, setPrefill] = useState<{ runId: number; changed: string[]; before: ParamValues; after: ParamValues } | null>(null);
  const keys: KeyMode = account?.acmeKeysBusy ? "own" : (account?.preferredKeys ?? "acme");

  // Giá trị mặc định lấy từ .env của server; không kết nối được thì dùng mặc định của script
  useEffect(() => {
    const from = Number(search.get("from")) || null;
    void (async () => {
      const s = await api.params().catch(() => null);
      const d = formFromValues({ ...FALLBACK, ...(s?.defaults ?? {}) });
      setDefaults(d);
      setForm(d);
      if (!from) return;
      // ?from=<runId>: cấu hình của run đó, nhẹ hơn ở đúng bước đã lỗi (packages/shared retry.ts)
      const old = await api.run(from).catch(() => null);
      if (!old) return;
      const failed = old.retry.blockedStep ?? old.steps.find((x) => x.status === "failed")?.key ?? null;
      const { params, changed } = lighterParams({ ...FALLBACK, ...(s?.defaults ?? {}), ...old.params }, failed);
      setForm(formFromValues(params));
      setPrefill({ runId: old.id, changed, before: old.params, after: params });
    })();
    // Link đã dán trước khi phải đăng nhập / mở lại từ "Chạy lại"
    const draft = search.get("url") ?? sessionStorage.getItem(DRAFT_KEY);
    if (draft) setUrl(draft);
    if (search.get("settings") === "1") setPanelOpen(true);
  }, [search]);

  // Key riêng đã đủ chưa (chỉ khi đã đăng nhập)
  const userId = account?.user?.id ?? null;
  useEffect(() => {
    if (!userId) return;
    api
      .profile()
      .then((p) => setOwnKeysReady(p.secrets.apifyToken.set && p.secrets.geminiApiKey.set))
      .catch(() => setOwnKeysReady(null));
  }, [userId]);

  const validUrl = /^https?:\/\/\S+$/i.test(url.trim());

  const run = async () => {
    setSubmitting(true);
    setError(null);
    try {
      const created = await api.create(url.trim(), valuesFromForm(form), keys);
      void refreshAccount();
      sessionStorage.removeItem(DRAFT_KEY);
      rememberRun(created); // trang run mở ra có ngay dữ liệu, không chờ SSE
      router.push(`/runs/${created.id}`);
    } catch (e) {
      const message = apiErrorText(t, e);
      // số dư / dung lượng / trạng thái key của Acme có thể đã đổi: tải lại để panel hiện đúng
      if (e instanceof ApiError && e.code) void refreshAccount();
      setError(message);
      setPanelOpen(true);
      setSubmitting(false);
    }
  };

  /** Chạy: cần đăng nhập, hợp lệ, đủ credit, và đồng ý miễn trừ trách nhiệm ở lần chạy đầu. */
  const execute = () => {
    if (!validUrl) {
      setError(t.home.invalidUrl);
      return;
    }
    if (!account?.user) {
      sessionStorage.setItem(DRAFT_KEY, url.trim());
      router.push("/signup");
      return;
    }
    const cost = costState(account, keys, estimateVideos(form, Number(original)), ownKeysReady, maxVideosFor(form));
    if (validate(form, t).length || !cost.enough || cost.missingKeys) {
      setPanelOpen(true);
      return;
    }
    if (!account.firstRunAccepted) {
      setDisclaimer(true);
      return;
    }
    void run();
  };

  return (
    <section className="home">
      <div className="hero">
        <p className="hero__eyebrow">{t.home.eyebrow}</p>
        <h1 className="hero__title">{t.home.title}</h1>
        <p className="hero__sub">{t.home.subtitle}</p>
        <form
          className="urlform"
          onSubmit={(e) => {
            e.preventDefault();
            execute();
          }}
        >
          <label htmlFor="source-url" className="sr-only">
            {t.home.title}
          </label>
          <input
            id="source-url"
            type="url"
            inputMode="url"
            autoComplete="off"
            placeholder={t.home.placeholder}
            value={url}
            onChange={(e) => {
              setUrl(e.target.value);
              setError(null);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
                e.preventDefault();
                execute();
              }
            }}
          />
          <button type="submit" className="urlform__submit" disabled={!url.trim() || submitting} aria-label={t.home.submit}>
            <ArrowRightIcon />
          </button>
        </form>
        {prefill && (
          <div className="callout hero__prefill">
            <span className="callout__title">{t.home.retryPrefill(prefill.runId)}</span>
            {prefill.changed.length > 0 && (
              <span>
                {t.home.retryChanged}{" "}
                {prefill.changed
                  .map((key) => `${labelFor(key, t)} ${showValue(prefill.before[key], t)} → ${showValue(prefill.after[key], t)}`)
                  .join(" · ")}
              </span>
            )}
          </div>
        )}
        <div className={`hero__helper${error && !panelOpen ? " is-error" : ""}`}>
          <span>{error && !panelOpen ? error : t.home.helper}</span>
          <button type="button" className="settings-btn" onClick={() => setPanelOpen(true)} aria-expanded={panelOpen}>
            <SlidersIcon />
            {t.home.settings}
          </button>
        </div>
      </div>

      {panelOpen && (
        <ProcessSettingsPanel
          form={form}
          setForm={setForm}
          defaults={defaults}
          url={url}
          account={account}
          keys={keys}
          setKeys={setPreferredKeys}
          ownKeysReady={ownKeysReady}
          submitting={submitting}
          submitError={error}
          onClose={() => setPanelOpen(false)}
          onExecute={execute}
          original={original}
          setOriginal={setOriginal}
        />
      )}

      {disclaimer && (
        <FirstRunDialog
          onCancel={() => setDisclaimer(false)}
          onAgree={() => {
            void acceptFirstRun();
            setDisclaimer(false);
            void run();
          }}
        />
      )}
    </section>
  );
}

function FirstRunDialog({ onCancel, onAgree }: { onCancel: () => void; onAgree: () => void }) {
  const t = useT();
  const [agreed, setAgreed] = useState(false);
  return (
    <Dialog onClose={onCancel} labelledBy="first-run-title">
      <h2 className="dialog__title" id="first-run-title">
        {t.firstRun.title}
      </h2>
      <p className="dialog__body">
        {t.firstRun.body}{" "}
        <a href="/docs/disclaimer" target="_blank" rel="noopener">
          {t.firstRun.disclaimerLink}
        </a>
      </p>
      <div className="callout">
        <span className="callout__title">{t.firstRun.chargedTitle}</span>
        <span>{t.firstRun.chargedBody(money(PRICE_OWN_KEYS), money(PRICE_ACME_KEYS))}</span>
      </div>
      <Checkbox checked={agreed} onChange={setAgreed}>
        {t.firstRun.agree}
      </Checkbox>
      <div className="dialog__actions">
        <button type="button" className="btn" onClick={onCancel}>
          {t.common.cancel}
        </button>
        <button type="button" className="btn btn--primary" disabled={!agreed} onClick={onAgree}>
          {t.firstRun.run}
        </button>
      </div>
    </Dialog>
  );
}
