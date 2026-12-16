"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import { applySuggestion, lighterParams, PARAMS, WELCOME_GUIDES, type GuideKey, type ParamValues, type VideoLookupDto } from "@media/shared";
import { api, ApiError } from "@/client/api";
import { rememberRun } from "@/client/run-cache";
import { useT } from "@/i18n/client";
import { apiErrorText } from "@/lib/errors";
import { acceptFirstRun, markGuideSeen, refreshAccount, setPreferredKeys, useAccount, type KeyMode } from "@/lib/account";
import { FREE_VIDEOS_FIRST_WEEK, money, PRICE_ACME_KEYS, PRICE_OWN_KEYS, WEEKLY_FREE_CREDIT } from "@/lib/pricing";
import { GuideTour, type GuideStep } from "./GuideTour";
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
  const [original, setOriginalState] = useState("40");
  /** Người dùng đã tự gõ thời lượng video gốc: không ghi đè bằng thời lượng biết được từ link. */
  const [originalTouched, setOriginalTouched] = useState(false);
  const setOriginal = useCallback((v: string) => {
    setOriginalTouched(true);
    setOriginalState(v);
  }, []);
  /** Video của link đang dán (đã từng có người chạy chưa, dài bao nhiêu, cấu hình được chấm cao). */
  const [insight, setInsight] = useState<VideoLookupDto | null>(null);
  /**
   * Về từ một run bị khoá / lỗi: cấu hình đã điền sẵn. `community`: cấu hình người khác đã chạy cùng video thành công
   * (apps/api videos/suggestions.ts); không có thì cấu hình nhẹ hơn tự tính (retry.ts).
   */
  const [prefill, setPrefill] = useState<{ runId: number; changed: string[]; before: ParamValues; after: ParamValues; community: boolean } | null>(null);
  const keys: KeyMode = account?.acmeKeysBusy ? "own" : (account?.preferredKeys ?? "acme");
  /**
   * Hướng dẫn làm quen: tự hiện cho tài khoản chưa xem (mỗi bước một khoá trong users.guides_seen), hoặc khi người
   * dùng bấm "Xem lại hướng dẫn" (replay: không ghi gì lên server). Khoá `n` đổi để mở lại GuideTour từ đầu.
   * Xong (hoặc bỏ qua) thì giữ `done`: không tự mở lại trong lần xem trang này, kể cả khi còn bước chưa ghi nhận.
   */
  const [tour, setTour] = useState<{ replay: boolean; n: number; done?: boolean } | null>(null);
  const guidesSeen = account?.user ? (account.user.guidesSeen ?? []) : null;
  const welcomeLeft = useMemo(() => (guidesSeen ? WELCOME_GUIDES.filter((k) => !guidesSeen.includes(k)) : []), [guidesSeen]);
  const autoTour = !!account?.user && welcomeLeft.length > 0;
  useEffect(() => {
    // không chen vào giữa lúc đang chạy / hộp thoại điều khoản
    if (autoTour && !tour && !disclaimer && !submitting) setTour({ replay: false, n: 1 });
  }, [autoTour, tour, disclaimer, submitting]);
  const openPanel = useCallback(() => setPanelOpen(true), []);
  const tourSteps = useMemo<GuideStep[]>(() => {
    const w = t.welcome;
    const all: GuideStep[] = [
      { key: "welcome-url", anchor: "welcome-url", title: w.urlTitle, body: w.urlBody },
      { key: "welcome-settings", anchor: "welcome-settings", title: w.settingsTitle, body: w.settingsBody },
      { key: "welcome-basic", anchor: "welcome-basic", title: w.basicTitle, body: w.basicBody, prepare: openPanel },
      { key: "welcome-voice", anchor: "welcome-voice", title: w.voiceTitle, body: w.voiceBody, prepare: openPanel },
      { key: "welcome-advanced", anchor: "welcome-advanced", title: w.advancedTitle, body: w.advancedBody, prepare: openPanel },
      {
        key: "welcome-keys",
        anchor: "welcome-keys",
        title: w.keysTitle,
        body: w.keysBody(money(PRICE_ACME_KEYS), money(PRICE_OWN_KEYS), FREE_VIDEOS_FIRST_WEEK),
        prepare: openPanel,
      },
      { key: "welcome-cost", anchor: "welcome-cost", title: w.costTitle, body: w.costBody(money(WEEKLY_FREE_CREDIT)), prepare: openPanel },
      { key: "welcome-run", anchor: "welcome-run", title: w.runTitle, body: w.runBody, prepare: openPanel },
    ];
    // tài khoản đã xem vài bước (ví dụ rời trang giữa chừng): chỉ hiện các bước còn lại
    return tour?.replay ? all : all.filter((s) => (welcomeLeft as readonly GuideKey[]).includes(s.key));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- danh sách bước chốt lúc mở tour (GuideTour giữ bản đầu)
  }, [t, tour?.n, openPanel]);
  const seeGuide = (key: GuideKey) => {
    if (!tour?.replay) void markGuideSeen(key);
  };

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
      const [old, suggested] = await Promise.all([
        api.run(from).catch(() => null),
        api.runSuggestion(from).then((r) => r.suggestion, () => null),
      ]);
      if (!old) return;
      const failed = old.retry.blockedStep ?? old.steps.find((x) => x.status === "failed")?.key ?? null;
      const base = { ...FALLBACK, ...(s?.defaults ?? {}), ...old.params };
      const { params, changed } = suggested ? applySuggestion(base, suggested) : lighterParams(base, failed);
      setForm(formFromValues(params));
      setPrefill({ runId: old.id, changed, before: old.params, after: params, community: !!suggested });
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

  // Link vừa dán: video đã biết thì điền sẵn thời lượng video gốc và hiện gợi ý cấu hình (chỉ khi đã đăng nhập)
  const lookupUrl = userId && validUrl ? url.trim() : "";
  useEffect(() => {
    if (!lookupUrl) {
      setInsight(null);
      return;
    }
    let live = true;
    const timer = setTimeout(() => {
      api.videoLookup(lookupUrl).then(
        (v) => live && setInsight(v),
        () => live && setInsight(null),
      );
    }, 400);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [lookupUrl]);
  const knownDuration = insight?.durationS ?? null;
  useEffect(() => {
    if (knownDuration && !originalTouched) setOriginalState(String(Math.round(knownDuration)));
  }, [knownDuration, originalTouched]);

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
          data-guide="welcome-url"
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
            <span className="callout__title">{prefill.community ? t.home.retrySuggested(prefill.runId) : t.home.retryPrefill(prefill.runId)}</span>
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
          <span className="hero__actions">
            {account?.user && !autoTour && (
              <button type="button" className="hero__tour" onClick={() => setTour((x) => ({ replay: true, n: (x?.n ?? 0) + 1 }))}>
                {t.welcome.replay}
              </button>
            )}
            <button type="button" className="settings-btn" data-guide="welcome-settings" onClick={() => setPanelOpen(true)} aria-expanded={panelOpen}>
              <SlidersIcon />
              {t.home.settings}
            </button>
          </span>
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
          insight={insight}
        />
      )}

      {tour && !tour.done && tourSteps.length > 0 && (
        <GuideTour
          key={tour.n}
          steps={tourSteps}
          onDone={seeGuide}
          onSkip={(rest) => rest.forEach(seeGuide)}
          onFinish={() => setTour((x) => (x ? { ...x, done: true } : x))}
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
