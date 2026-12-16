"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { findParam, PARAMS, type EnumParam, type ParamValues, type VideoLookupDto } from "@media/shared";
import { useLocale, useT } from "@/i18n/client";
import type { Dict } from "@/i18n/en";
import { available, balance, freeVideosLeft, firstWeekEnds, priceFor, type AccountState, type KeyMode } from "@/lib/account";
import { date } from "@/lib/format";
import { money, MAX_VIDEOS_PER_RUN, PRICE_ACME_KEYS, PRICE_OWN_KEYS, FREE_VIDEOS_FIRST_WEEK } from "@/lib/pricing";
import { FEATURED_VOICES, parseVoices, VOICES } from "@/lib/voices";
import { CheckSmallIcon, ChevronDownIcon } from "./icons";

/** Giá trị trên form: số giữ dạng chuỗi khi đang gõ. */
export type Form = Record<string, string | boolean>;

export const ADVANCED_KEYS = [
  "REORDER_MAX_SCENE_USES",
  "REORDER_MAX_SHARED_PERCENT",
  "REORDER_MAX_SHARED_RUN_S",
  "REORDER_SOURCE_RUN_TARGET_S",
  "REORDER_SOURCE_RUN_MAX_S",
  "REORDER_AVOID_JUMP_CUTS",
  "REORDER_ONE_BLOCK_PER_SHOT",
  "REORDER_MAX_SWITCH_PERCENT",
  "REORDER_KEEP_TOPICS_TOGETHER",
  "SCENE_MAX_S",
  "SCENE_PART_S",
  "SCENE_TRIM_S",
  "compose_music",
  "compose_music_volume",
  "compose_original_volume",
  "compose_tint",
  "compose_no_subtitles",
  "AI_AUTO_RETRY",
];

export function formFromValues(values: ParamValues): Form {
  const form: Form = {};
  for (const def of PARAMS) {
    const v = values[def.key] ?? def.fallback;
    form[def.key] = def.kind === "bool" ? Boolean(v) : v === null ? "" : String(v);
  }
  return form;
}

export function valuesFromForm(form: Form): ParamValues {
  const values: ParamValues = {};
  for (const def of PARAMS) {
    const v = form[def.key];
    if (def.kind === "bool") values[def.key] = Boolean(v);
    else if (def.kind === "int" || def.kind === "number") {
      const n = Number(String(v ?? "").replace(",", "."));
      values[def.key] = String(v ?? "").trim() === "" || !Number.isFinite(n) ? null : n;
    } else values[def.key] = String(v ?? "");
  }
  return values;
}

const num = (form: Form, key: string) => {
  const n = Number(String(form[key] ?? "").replace(",", "."));
  return Number.isFinite(n) && String(form[key] ?? "").trim() !== "" ? n : null;
};

/** Quy tắc kiểm tra của panel (ghi chú tương tác trong Figma) + khoảng min/max của từng tham số. */
export function validate(form: Form, t: Dict): { key: string; message: string }[] {
  const issues: { key: string; message: string }[] = [];
  const target = num(form, "TARGET_VIDEO_S");
  const min = num(form, "TARGET_VIDEO_MIN_S");
  const max = num(form, "TARGET_VIDEO_MAX_S");
  if (target !== null && target !== 0) {
    if (min !== null && min > target) issues.push({ key: "TARGET_VIDEO_MIN_S", message: t.panel.errMinTarget });
    if (max !== null && max < target) issues.push({ key: "TARGET_VIDEO_MAX_S", message: t.panel.errMaxTarget });
  }
  const maxV = num(form, "REORDER_TARGET_VIDEOS");
  const minV = num(form, "REORDER_MIN_VIDEOS");
  if (maxV !== null && maxV !== 0 && minV !== null && minV > maxV) issues.push({ key: "REORDER_MIN_VIDEOS", message: t.panel.errMinMaxVideos });
  if (parseVoices(form.GEMINI_TTS_VOICES).length === 0) issues.push({ key: "GEMINI_TTS_VOICES", message: t.panel.errVoice });
  for (const def of PARAMS) {
    if (def.kind !== "int" && def.kind !== "number") continue;
    if (target === 0 && (def.key === "TARGET_VIDEO_MIN_S" || def.key === "TARGET_VIDEO_MAX_S")) continue;
    const v = num(form, def.key);
    if (v === null || v < def.min || v > def.max || (def.kind === "int" && !Number.isInteger(v))) {
      if (!issues.some((i) => i.key === def.key)) issues.push({ key: def.key, message: t.panel.errRange(labelFor(def.key, t), def.min, def.max) });
    }
  }
  return issues;
}

/** Nhãn hiển thị của từng tham số (theo ngôn ngữ). */
/** Giá trị tham số để hiện cho người dùng (bật/tắt theo ngôn ngữ). */
export function showValue(value: unknown, t: Dict): string {
  if (typeof value === "boolean") return value ? t.common.on : t.common.off;
  if (value === null || value === undefined || value === "") return "—";
  return String(value);
}

export function labelFor(key: string, t: Dict): string {
  const p = t.panel;
  const map: Record<string, string> = {
    REORDER_TARGET_VIDEOS: p.maxVideos,
    REORDER_MIN_VIDEOS: p.minVideos,
    TARGET_VIDEO_S: `${p.duration} · ${p.target}`,
    TARGET_VIDEO_MIN_S: `${p.duration} · ${p.min}`,
    TARGET_VIDEO_MAX_S: `${p.duration} · ${p.max}`,
    REORDER_USE_ALL_SCENES: p.useAll,
    GEMINI_TTS_VOICES: p.voiceSelection,
    GEMINI_TTS_ACCENT: p.accent,
    voiceover_rate: p.rate,
    tts_max_speedup: p.speedup,
    REORDER_MAX_SCENE_USES: p.sceneUses,
    REORDER_MAX_SHARED_PERCENT: p.sharedPercent,
    REORDER_MAX_SHARED_RUN_S: p.sharedRun,
    REORDER_SOURCE_RUN_TARGET_S: p.sourceTarget,
    REORDER_SOURCE_RUN_MAX_S: p.sourceMax,
    REORDER_AVOID_JUMP_CUTS: p.jumpCuts,
    REORDER_ONE_BLOCK_PER_SHOT: p.oneBlockPerShot,
    REORDER_MAX_SWITCH_PERCENT: p.switchPercent,
    REORDER_KEEP_TOPICS_TOGETHER: p.keepTopics,
    SCENE_MAX_S: p.sceneMax,
    SCENE_PART_S: p.scenePart,
    SCENE_TRIM_S: p.sceneTrim,
    compose_music: p.music,
    compose_music_volume: p.musicVolume,
    compose_original_volume: p.originalVolume,
    compose_tint: p.tint,
    compose_no_subtitles: p.noSubtitles,
    AI_AUTO_RETRY: p.autoRetry,
  };
  return map[key] ?? key;
}

/** Nhãn của giá trị enum (giọng vùng miền, màu tấm kính). */
export function enumLabel(key: string, value: string, t: Dict): string {
  if (key === "compose_tint") return value === "light" ? t.panel.tints.light : t.panel.tints.dark;
  if (key === "GEMINI_TTS_ACCENT") {
    const def = findParam(key) as EnumParam;
    const i = def.options.findIndex((o) => o.value === value);
    return [t.panel.accents.south, t.panel.accents.north, t.panel.accents.central, t.panel.accents.mekong, t.panel.accents.none][i] ?? value;
  }
  return value;
}

export function estimateVideos(form: Form, original: number): number {
  const target = num(form, "TARGET_VIDEO_S") ?? 0;
  const est = target > 0 && original > 0 ? Math.max(1, Math.round(original / target)) : 1;
  const max = num(form, "REORDER_TARGET_VIDEOS") ?? 0;
  return max > 0 ? Math.min(est, max) : est;
}

export interface CostState {
  keys: KeyMode;
  videos: number;
  free: boolean;
  freeLeft: number;
  total: number;
  /**
   * Credit server giữ chỗ khi tạo run: đủ cho số video tối đa (chỉ trừ đúng số video thật khi xong).
   * `enough` so với số này, giống kiểm tra ở server.
   */
  hold: number;
  enough: boolean;
  /** Key của bạn được chọn nhưng profile chưa đủ hai key. */
  missingKeys: boolean;
}

/** Số video tối đa của run theo form (0 = Gemini tự quyết: tối đa MAX_VIDEOS_PER_RUN). */
export function maxVideosFor(form: Form): number {
  const target = Number(form.REORDER_TARGET_VIDEOS) || 0;
  return target > 0 ? Math.min(target, MAX_VIDEOS_PER_RUN) : MAX_VIDEOS_PER_RUN;
}

export function costState(account: AccountState | null, keys: KeyMode, videos: number, ownKeysReady: boolean | null, maxVideos = videos): CostState {
  const freeLeft = account ? freeVideosLeft(account) : 0;
  const free = keys === "acme" && freeLeft > 0;
  const paidVideos = free ? Math.max(0, videos - freeLeft) : videos;
  const total = paidVideos * priceFor(keys);
  const max = Math.max(maxVideos, videos);
  const hold = (free ? Math.max(0, max - freeLeft) : max) * priceFor(keys);
  return {
    keys,
    videos,
    free,
    freeLeft,
    total,
    hold,
    enough: !account?.wallet || available(account) >= hold,
    missingKeys: keys === "own" && ownKeysReady === false,
  };
}

interface PanelProps {
  form: Form;
  setForm: (f: Form) => void;
  defaults: Form;
  url: string;
  account: AccountState | null;
  keys: KeyMode;
  setKeys: (k: KeyMode) => void;
  ownKeysReady: boolean | null;
  submitting: boolean;
  submitError: string | null;
  onClose: () => void;
  onExecute: () => void;
  /** Thời lượng video gốc (giây) để ước tính số video. */
  original: string;
  setOriginal: (v: string) => void;
  /** Video của link (đã có trên Acme chưa, cấu hình được người khác chấm cao): gợi ý cạnh "Số video ước tính". */
  insight?: VideoLookupDto | null;
}

/** Form đã khớp mọi tham số trong gợi ý. */
function matchesSuggestion(form: Form, params: ParamValues): boolean {
  const f = formFromValues({ ...valuesFromForm(form), ...params });
  return Object.keys(params).every((k) => String(f[k]) === String(form[k]));
}

export function ProcessSettingsPanel(props: PanelProps) {
  const { form, setForm, defaults, url, onClose, onExecute } = props;
  const t = useT();
  const p = t.panel;
  const { original, setOriginal } = props;
  const [advancedOpen, setAdvancedOpen] = useState(true);

  const set = (key: string, value: string | boolean) => {
    const next = { ...form, [key]: value };
    // tối đa 0 (Gemini tự quyết) thì tối thiểu cũng là 0
    if (key === "REORDER_TARGET_VIDEOS" && num(next, key) === 0) next.REORDER_MIN_VIDEOS = "0";
    setForm(next);
  };
  // cài đặt đã lưu có tối đa 0 mà tối thiểu khác 0: đưa tối thiểu về 0
  const maxZero = num(form, "REORDER_TARGET_VIDEOS") === 0;
  useEffect(() => {
    if (maxZero && num(form, "REORDER_MIN_VIDEOS") !== 0) setForm({ ...form, REORDER_MIN_VIDEOS: "0" });
  }, [maxZero, form, setForm]);
  const issues = useMemo(() => validate(form, t), [form, t]);
  const invalid = new Set(issues.map((i) => i.key));
  // lỗi hiện ngay khi nhập sai (không đợi bấm Chạy): dưới ô bị sai, và tóm tắt ở chân panel
  const errorOf = (key: string) => issues.find((i) => i.key === key)?.message;
  const targetZero = num(form, "TARGET_VIDEO_S") === 0;
  const suggestion = props.insight?.suggestion ?? null;
  const usingSuggestion = !!suggestion && matchesSuggestion(form, suggestion.params);
  // đang dùng đúng cấu hình cộng đồng gợi ý: số video ước tính lấy từ số video các run đó thật sự làm ra
  const estimate = usingSuggestion && suggestion.videos ? Math.min(suggestion.videos, maxVideosFor(form)) : estimateVideos(form, Number(original));
  const applySuggested = () => {
    if (suggestion) setForm(formFromValues({ ...valuesFromForm(form), ...suggestion.params }));
  };
  const advancedChanged = ADVANCED_KEYS.some((k) => String(form[k]) !== String(defaults[k]));
  const cost = costState(props.account, props.keys, estimate, props.ownKeysReady, maxVideosFor(form));
  const blocked = !url.trim() || props.submitting || !cost.enough || cost.missingKeys || (props.keys === "acme" && !!props.account?.acmeKeysBusy);

  // Esc đóng panel; Ctrl/⌘+Enter chạy
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // hộp thoại hoặc hướng dẫn đang mở: Esc thuộc về chúng, không đóng panel
      if (e.key === "Escape" && !document.querySelector(".scrim, .guide")) onClose();
      if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        document.getElementById("panel-execute")?.click();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const execute = () => {
    if (issues.length) return;
    onExecute();
  };

  const numberField = (key: string, label: string, opts: { suffix?: string; help?: string; disabled?: boolean } = {}) => {
    const def = findParam(key);
    const step = def && "step" in def ? def.step : 1;
    return (
      <div className="field">
        <label className="label" htmlFor={`f-${key}`}>
          {label}
        </label>
        <div className={`input${invalid.has(key) ? " is-invalid" : ""}${opts.disabled ? " is-disabled" : ""}`}>
          <input
            id={`f-${key}`}
            inputMode="decimal"
            type="number"
            step={step ?? 1}
            min={def && "min" in def ? def.min : undefined}
            max={def && "max" in def ? def.max : undefined}
            value={String(form[key] ?? "")}
            disabled={opts.disabled}
            onChange={(e) => set(key, e.target.value)}
          />
          {opts.suffix && <span className="input__suffix">{opts.suffix}</span>}
        </div>
        {errorOf(key) ? (
          <p className="field__error" role="alert">
            {errorOf(key)}
          </p>
        ) : (
          opts.help && <p className="help">{opts.help}</p>
        )}
      </div>
    );
  };

  const toggle = (key: string, label: string, help?: string) => (
    <label className="toggle">
      <span className="toggle__text">
        <span className="label">{label}</span>
        {help && <span className="help">{help}</span>}
      </span>
      <input className="sr-only" type="checkbox" role="switch" checked={Boolean(form[key])} onChange={(e) => set(key, e.target.checked)} />
      <span className="switch" aria-hidden />
    </label>
  );

  const select = (key: string, label: string, width?: number) => {
    const def = findParam(key) as EnumParam;
    return (
      <div className="field" style={width ? { width, flexShrink: 0 } : undefined}>
        <label className="label" htmlFor={`f-${key}`}>
          {label}
        </label>
        <div className="input input--select">
          <select id={`f-${key}`} value={String(form[key] ?? "")} onChange={(e) => set(key, e.target.value)}>
            {def.options.map((o) => (
              <option key={o.value} value={o.value}>
                {enumLabel(key, o.value, t)}
              </option>
            ))}
          </select>
          <ChevronDownIcon />
        </div>
      </div>
    );
  };

  const slider = (key: string, label: string, opts: { disabled?: boolean; help?: string } = {}) => {
    const v = Number(form[key] ?? 0);
    return (
      <div className={`slider-field${opts.disabled ? " is-disabled" : ""}`}>
        <label className="label" htmlFor={`s-${key}`}>
          {label}
        </label>
        <div className="slider-row">
          <input
            id={`s-${key}`}
            className="range"
            type="range"
            min={0}
            max={1}
            step={0.01}
            value={Number.isFinite(v) ? v : 0}
            disabled={opts.disabled}
            style={{ "--fill": `${(Number.isFinite(v) ? v : 0) * 100}%` } as React.CSSProperties}
            onChange={(e) => set(key, e.target.value)}
          />
          <div className={`input${invalid.has(key) ? " is-invalid" : ""}`}>
            <input type="number" step={0.01} min={0} max={1} value={String(form[key] ?? "")} disabled={opts.disabled} onChange={(e) => set(key, e.target.value)} aria-label={label} />
          </div>
        </div>
        {errorOf(key) ? (
          <p className="field__error" role="alert">
            {errorOf(key)}
          </p>
        ) : (
          opts.help && <p className="help">{opts.help}</p>
        )}
      </div>
    );
  };

  return (
    <>
      <div className="panel-catcher" onMouseDown={onClose} aria-hidden />
      <aside className="panel" role="dialog" aria-modal="false" aria-labelledby="panel-title">
        <div className="panel__head">
          <div>
            <h2 className="panel__title" id="panel-title">
              {p.title}
            </h2>
            <p className="panel__sub">{p.subtitle}</p>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label={p.close}>
            ×
          </button>
        </div>

        <div className="panel__body">
          {/* 01 — Basic */}
          <section className="sec" data-guide="welcome-basic">
            <SectionHead n="01" title={p.basic.title} description={p.basic.description} />
            <div className="grid2">
              {numberField("REORDER_TARGET_VIDEOS", p.maxVideos, { help: p.maxVideosHelp })}
              {numberField("REORDER_MIN_VIDEOS", p.minVideos, {
                help: maxZero ? p.minVideosAuto : p.minVideosHelp,
                disabled: maxZero,
              })}
            </div>
            <div style={{ height: 22 }} />
            <p className="label">{p.duration}</p>
            <div style={{ height: 12 }} />
            <div className="grid3">
              {numberField("TARGET_VIDEO_MIN_S", p.min, { suffix: p.seconds, disabled: targetZero })}
              {numberField("TARGET_VIDEO_S", p.target, { suffix: p.seconds })}
              {numberField("TARGET_VIDEO_MAX_S", p.max, { suffix: p.seconds, disabled: targetZero })}
            </div>
            <p className="help" style={{ marginTop: 9 }}>
              {p.durationHelp}
            </p>
            <div style={{ height: 20 }} />
            {toggle("REORDER_USE_ALL_SCENES", p.useAll, p.useAllHelp)}
            <div style={{ height: 22 }} />
            <div className="estimate">
              <div className="estimate__col">
                <span className="estimate__label">{p.estimate}</span>
                <span className="estimate__value">{p.estimateValue(estimate)}</span>
              </div>
              <div className="estimate__col" style={{ gap: 5 }}>
                <label className="estimate__label" htmlFor="f-original">
                  {p.originalDuration}
                </label>
                <div className="input">
                  <input id="f-original" type="number" min={1} value={original} onChange={(e) => setOriginal(e.target.value)} />
                </div>
              </div>
              <button
                type="button"
                className="btn"
                onClick={() => setForm({ ...form, REORDER_TARGET_VIDEOS: String(estimate), REORDER_MIN_VIDEOS: String(estimate) })}
              >
                {p.useN(estimate)}
              </button>
            </div>
            {props.insight?.known && (
              <div className="callout community" data-testid="community-suggestion">
                <span className="callout__title">{p.community.title}</span>
                {suggestion ? (
                  <span>{p.community.body(suggestion.videos, suggestion.avgRating, suggestion.ratings, suggestion.users)}</span>
                ) : (
                  <span>{p.community.known(props.insight.runs)}</span>
                )}
                {props.insight.stored && <span className="help">{p.community.stored}</span>}
                {suggestion && (
                  <span>
                    <button type="button" className="btn btn--sm" disabled={usingSuggestion} onClick={applySuggested}>
                      {usingSuggestion ? p.community.applied : p.community.apply}
                    </button>
                  </span>
                )}
              </div>
            )}
          </section>

          {/* 02 — Voiceover */}
          <section className="sec" data-guide="welcome-voice">
            <SectionHead n="02" title={p.voice.title} description={p.voice.description} />
            <VoicePicker value={String(form.GEMINI_TTS_VOICES ?? "")} onChange={(v) => set("GEMINI_TTS_VOICES", v)} invalid={invalid.has("GEMINI_TTS_VOICES")} />
            {errorOf("GEMINI_TTS_VOICES") && (
              <p className="field__error" role="alert">
                {errorOf("GEMINI_TTS_VOICES")}
              </p>
            )}
            <div style={{ height: 22 }} />
            <div className="grid3">
              {select("GEMINI_TTS_ACCENT", p.accent)}
              {numberField("voiceover_rate", p.rate, { suffix: p.rateUnit, help: p.rateHelp })}
              {numberField("tts_max_speedup", p.speedup, { suffix: "×", help: p.speedupHelp })}
            </div>
          </section>

          {/* 03 — Advanced */}
          <section className="sec">
            <button type="button" className="adv-head" data-guide="welcome-advanced" aria-expanded={advancedOpen} onClick={() => setAdvancedOpen((o) => !o)} aria-label={advancedOpen ? p.collapse : p.expand}>
              <span className="adv-head__title">
                <span className="sec__badge">03</span>
                <span className="sec__title">{p.advanced}</span>
                {advancedChanged && <span className="mod-dot" aria-hidden />}
              </span>
              <span className="adv-head__sign" aria-hidden>
                {advancedOpen ? "−" : "+"}
              </span>
            </button>
            {advancedOpen && (
              <div className="stack gap-12" style={{ marginTop: 24 }}>
                <div className="group">
                  <p className="group__title">{p.reuse}</p>
                  <div className="grid3">
                    {numberField("REORDER_MAX_SCENE_USES", p.sceneUses, { suffix: p.videosUnit, help: p.sceneUsesAll })}
                    {numberField("REORDER_MAX_SHARED_PERCENT", p.sharedPercent, { suffix: "%", help: p.noLimit100 })}
                    {numberField("REORDER_MAX_SHARED_RUN_S", p.sharedRun, { suffix: p.seconds, help: p.noLimit0 })}
                  </div>
                </div>
                <div className="group">
                  <p className="group__title">{p.source}</p>
                  <div className="grid2">
                    {numberField("REORDER_SOURCE_RUN_TARGET_S", p.sourceTarget, { suffix: p.seconds })}
                    {numberField("REORDER_SOURCE_RUN_MAX_S", p.sourceMax, { suffix: p.seconds, help: p.noLimit0 })}
                  </div>
                  <div style={{ height: 16 }} />
                  {toggle("REORDER_AVOID_JUMP_CUTS", p.jumpCuts)}
                  <div style={{ height: 12 }} />
                  {toggle("REORDER_ONE_BLOCK_PER_SHOT", p.oneBlockPerShot)}
                </div>
                <div className="group">
                  <p className="group__title">{p.coherence}</p>
                  <div className="grid2" style={{ alignItems: "center" }}>
                    {numberField("REORDER_MAX_SWITCH_PERCENT", p.switchPercent, { suffix: "%", help: p.noLimit100 })}
                    {toggle("REORDER_KEEP_TOPICS_TOGETHER", p.keepTopics)}
                  </div>
                </div>
                <div className="group">
                  <p className="group__title">{p.scenes}</p>
                  <div className="grid3">
                    {numberField("SCENE_MAX_S", p.sceneMax, { suffix: p.seconds, help: p.sceneMaxHelp })}
                    {numberField("SCENE_PART_S", p.scenePart, { suffix: p.seconds })}
                    {numberField("SCENE_TRIM_S", p.sceneTrim, { suffix: p.seconds })}
                  </div>
                </div>
                <div className="group">
                  <p className="group__title">{p.output}</p>
                  {toggle("compose_music", p.music)}
                  <div style={{ height: 18 }} />
                  {slider("compose_music_volume", p.musicVolume, { disabled: !form.compose_music })}
                  <div style={{ height: 18 }} />
                  {slider("compose_original_volume", p.originalVolume, { help: p.originalVolumeHelp })}
                  <div style={{ height: 18 }} />
                  {select("compose_tint", p.tint, 320)}
                  <div style={{ height: 16 }} />
                  {toggle("compose_no_subtitles", p.noSubtitles)}
                </div>
                <div className="group">
                  <p className="group__title">{p.gemini}</p>
                  {toggle("AI_AUTO_RETRY", p.autoRetry, p.autoRetryHelp)}
                  <div style={{ height: 16 }} />
                  <div className="infobox">
                    <span className="infobox__icon" aria-hidden>
                      i
                    </span>
                    <div>
                      <p>{p.autoRetryInfo1}</p>
                      <p>{p.autoRetryInfo2}</p>
                    </div>
                  </div>
                </div>
              </div>
            )}
          </section>
        </div>

        <div className="panel__foot">
          {issues.length > 0 && (
            <div className="validation" role="alert">
              <p className="validation__title">{p.fixTitle}</p>
              <ul>
                {issues.map((i) => (
                  <li key={i.key}>{i.message}</li>
                ))}
              </ul>
            </div>
          )}
          {props.account?.user && <RunCost cost={cost} account={props.account} setKeys={props.setKeys} />}
          {props.submitError && (
            <p className="error-text" role="alert" style={{ paddingTop: 10 }}>
              {props.submitError}
            </p>
          )}
          <div className="panel__actions">
            {props.account?.user && !cost.enough && (
              <Link href="/billing/topup" className="btn">
                {t.cost.topUp}
              </Link>
            )}
            <button
              id="panel-execute"
              data-guide="welcome-run"
              type="button"
              className="btn btn--primary"
              disabled={blocked || issues.length > 0}
              title={!url.trim() ? p.urlMissing : p.shortcut}
              onClick={execute}
            >
              {props.submitting ? t.common.loading : p.execute}
            </button>
            <button
              type="button"
              className="btn"
              onClick={() => {
                setForm(defaults);
              }}
            >
              {p.reset}
            </button>
          </div>
        </div>
      </aside>
    </>
  );
}

function SectionHead({ n, title, description }: { n: string; title: string; description: string }) {
  return (
    <div className="sec__head">
      <span className="sec__badge">{n}</span>
      <div>
        <h3 className="sec__title">{title}</h3>
        <p className="sec__desc">{description}</p>
      </div>
    </div>
  );
}

function VoicePicker({ value, onChange, invalid }: { value: string; onChange: (v: string) => void; invalid: boolean }) {
  const t = useT();
  const locale = useLocale();
  const p = t.panel;
  const selected = parseVoices(value);
  const [expanded, setExpanded] = useState(() => selected.some((v) => VOICES.findIndex((x) => x.name === v) >= FEATURED_VOICES));
  const [query, setQuery] = useState("");
  const toggleVoice = (name: string) =>
    onChange((selected.includes(name) ? selected.filter((v) => v !== name) : [...selected, name]).join(","));
  const featured = VOICES.slice(0, FEATURED_VOICES);
  const rest = VOICES.slice(FEATURED_VOICES).filter((v) => {
    const q = query.trim().toLowerCase();
    return !q || v.name.toLowerCase().includes(q) || v[locale].toLowerCase().includes(q);
  });
  const option = (v: (typeof VOICES)[number]) => {
    const checked = selected.includes(v.name);
    return (
      <label key={v.name} className="voice">
        <input type="checkbox" checked={checked} onChange={() => toggleVoice(v.name)} />
        <span className="checkbox">{checked && <CheckSmallIcon />}</span>
        <span className="voice__text">
          <span className="voice__name">{v.name}</span>
          <span className="voice__desc">{v[locale]}</span>
        </span>
      </label>
    );
  };
  return (
    <div>
      <div className="voice-head">
        <span className="label">{p.voiceSelection}</span>
        <button type="button" className="voice-toggle" aria-expanded={expanded} onClick={() => setExpanded((e) => !e)}>
          {expanded ? p.fewerVoices : p.moreVoices}
          <span className="voice-toggle__count">{p.selected(selected.length)}</span>
          <span aria-hidden>{expanded ? "▴" : "▾"}</span>
        </button>
      </div>
      <div className="voice-box" style={invalid ? { borderColor: "var(--danger-border)", background: "var(--danger-bg)" } : undefined}>
        <div className="voice-grid">{featured.map(option)}</div>
      </div>
      {expanded && (
        <div className="voice-browser">
          <div className="input input--lg">
            <input type="search" placeholder={p.searchVoices} value={query} onChange={(e) => setQuery(e.target.value)} aria-label={p.searchVoices} />
          </div>
          <div className="voice-browser__list">
            {rest.length ? <div className="voice-grid">{rest.map(option)}</div> : <p className="help--12">{p.noVoices}</p>}
          </div>
        </div>
      )}
      <p className="help" style={{ marginTop: 9 }}>
        {p.voiceHelp}
      </p>
    </div>
  );
}

function RunCost({ cost, account, setKeys }: { cost: CostState; account: AccountState; setKeys: (k: KeyMode) => void }) {
  const t = useT();
  const locale = useLocale();
  const c = t.cost;
  const busy = account.acmeKeysBusy;
  const ends = firstWeekEnds(account);
  const need = Math.max(cost.hold - available(account), 0);
  return (
    <div className="runcost">
      <div className="runcost__head">
        <span className="runcost__title">{c.runWith}</span>
        <span>{c.balance(money(balance(account)))}</span>
      </div>
      <div className="keychoice" data-guide="welcome-keys" role="radiogroup" aria-label={c.runWith}>
        <button type="button" role="radio" aria-checked={cost.keys === "acme"} disabled={busy} className={`keyopt${cost.keys === "acme" ? " is-selected" : ""}`} onClick={() => setKeys("acme")}>
          <span className="keyopt__title">{c.acme}</span>
          <span className="keyopt__note">{c.acmeNote(money(PRICE_ACME_KEYS))}</span>
        </button>
        <button type="button" role="radio" aria-checked={cost.keys === "own"} className={`keyopt${cost.keys === "own" ? " is-selected" : ""}`} onClick={() => setKeys("own")}>
          <span className="keyopt__title">{c.own}</span>
          <span className="keyopt__note">{c.ownNote(money(PRICE_OWN_KEYS))}</span>
        </button>
      </div>
      {busy && cost.keys === "own" && (
        <div className="callout callout--warning">
          <span className="callout__title">{c.busyTitle}</span>
          <span>{c.busyBody}</span>
        </div>
      )}
      {cost.missingKeys && (
        <div className="callout callout--warning">
          <span className="callout__title">{c.missingKeysTitle}</span>
          <span>
            {c.missingKeysBody}{" "}
            <Link href="/profile" className="link">
              {c.openProfile}
            </Link>
          </span>
        </div>
      )}
      {cost.free && cost.enough && (
        <div className="callout callout--success">
          <span className="callout__title">{c.freeTitle(cost.freeLeft, FREE_VIDEOS_FIRST_WEEK)}</span>
          <span>{c.freeBody(date(ends, locale))}</span>
        </div>
      )}
      {!cost.enough && (
        <div className="callout callout--danger">
          <span className="callout__title">{c.notEnoughTitle}</span>
          <span>{cost.keys === "acme" ? c.notEnoughBody(money(need), money(PRICE_OWN_KEYS)) : c.notEnoughOwnBody(money(need))}</span>
        </div>
      )}
      <div className="runcost__estimate" data-guide="welcome-cost">
        <div className="stack" style={{ gap: 2 }}>
          <span>{c.estimated}</span>
          <span>
            {cost.free && cost.total === 0
              ? c.freeEstimate(cost.videos, Math.max(cost.freeLeft - cost.videos, 0))
              : !cost.enough
                ? c.shortEstimate(cost.videos, money(priceFor(cost.keys)), money(balance(account)))
                : c.paidEstimate(cost.videos, money(priceFor(cost.keys)))}
          </span>
        </div>
        <span className="runcost__amount">{cost.total === 0 ? t.common.free : `~${money(cost.total)}`}</span>
      </div>
    </div>
  );
}
