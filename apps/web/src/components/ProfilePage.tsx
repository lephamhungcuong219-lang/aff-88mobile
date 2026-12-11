"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { PROFILE_SECRETS, type ProfileDto, type ProfileSecretKey } from "@media/shared";
import { api, ApiError } from "@/client/api";
import { useLocale, useT } from "@/i18n/client";
import { relativeWhen } from "@/lib/format";
import { Badge, Dialog } from "./ui";

const META: Record<ProfileSecretKey, { dict: "apify" | "gemini"; docs: string }> = {
  apifyToken: { dict: "apify", docs: "/docs/apify-token" },
  geminiApiKey: { dict: "gemini", docs: "/docs/gemini-api-key" },
};

export function ProfilePage() {
  const t = useT();
  const locale = useLocale();
  const [profile, setProfile] = useState<ProfileDto | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api.profile().then(setProfile, (e: Error) => setError(e instanceof ApiError && e.status === 0 ? t.common.serverDown : e.message));
  }, [t]);

  const missing = profile ? PROFILE_SECRETS.filter((s) => !profile.secrets[s.key].set) : [];

  return (
    <div className="main">
      <div className="content col-720">
        <div className="phead">
          <div className="phead__title-wrap">
            <h1 className="phead__title">{t.profile.title}</h1>
            <p className="phead__meta">{t.profile.subtitle}</p>
          </div>
        </div>

        {error && !profile && (
          <div className="banner banner--danger" role="alert">
            <span>{error}</span>
          </div>
        )}

        {missing.length > 0 && (
          <div className="banner banner--warning">
            <span className="banner__title">{t.profile.missingTitle(t.profile[META[missing[0]!.key].dict].label)}</span>
            <span>{t.profile.missingBody}</span>
          </div>
        )}

        {!profile ? (
          !error && <p className="phead__meta">{t.common.loading}</p>
        ) : (
          <section className="card">
            <div className="keys__head">
              <h2 className="keys__title">{t.profile.keys}</h2>
              <span className="keys__meta">{t.profile.meta(relativeWhen(profile.updatedAt, locale))}</span>
            </div>
            {PROFILE_SECRETS.map((s) => (
              <KeyRow key={s.key} keyName={s.key} profile={profile} onChange={setProfile} />
            ))}
          </section>
        )}
      </div>
    </div>
  );
}

function KeyRow({ keyName, profile, onChange }: { keyName: ProfileSecretKey; profile: ProfileDto; onChange: (p: ProfileDto) => void }) {
  const t = useT();
  const meta = META[keyName];
  const text = t.profile[meta.dict];
  const state = profile.secrets[keyName];
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState("");
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputId = `key-${keyName}`;

  const close = () => {
    setEditing(false);
    setValue("");
    setShow(false);
    setError(null);
  };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy || !value.trim()) return;
    setBusy(true);
    setError(null);
    try {
      onChange(await api.setProfileKey(keyName, value.trim()));
      close();
    } catch (err) {
      setError(err instanceof ApiError && err.status === 0 ? t.common.serverDown : (err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    setBusy(true);
    try {
      onChange(await api.deleteProfileKey(keyName));
      setConfirm(false);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="key">
      <div className="key__top">
        <label className="key__label" htmlFor={inputId}>
          {text.label}
        </label>
        {state.set ? <Badge tone="success">{t.profile.saved(state.hint ?? "")}</Badge> : <Badge tone="warning">{t.profile.notSet}</Badge>}
        <span style={{ flex: 1 }} />
        {!editing && (
          <div className="key__actions">
            {state.set ? (
              <>
                <button type="button" className="btn" onClick={() => setEditing(true)}>
                  {t.profile.replace}
                </button>
                <button type="button" className="btn" onClick={() => setConfirm(true)}>
                  {t.profile.remove}
                </button>
              </>
            ) : (
              <>
                <Link href={meta.docs} className="link">
                  {t.profile.howTo}
                </Link>
                <button type="button" className="btn btn--primary" onClick={() => setEditing(true)}>
                  {t.profile.add}
                </button>
              </>
            )}
          </div>
        )}
      </div>
      <p className="key__help">{text.help}</p>
      {editing && (
        <form className="key__field" onSubmit={save}>
          <input
            id={inputId}
            className={`input${error ? " is-invalid" : ""}`}
            type={show ? "text" : "password"}
            autoComplete="off"
            spellCheck={false}
            autoFocus
            placeholder={state.set ? t.profile.placeholderReplace : t.profile.placeholderNew}
            value={value}
            onChange={(e) => setValue(e.target.value)}
            onKeyDown={(e) => e.key === "Escape" && close()}
          />
          <button type="button" className="btn" onClick={() => setShow(!show)}>
            {show ? t.common.hide : t.common.show}
          </button>
          <button type="submit" className="btn btn--primary" disabled={busy || !value.trim()}>
            {t.common.save}
          </button>
          <button type="button" className="btn" disabled={busy} onClick={close}>
            {t.common.cancel}
          </button>
        </form>
      )}
      {error && <p className="error-text">{error}</p>}
      {confirm && (
        <Dialog onClose={() => !busy && setConfirm(false)} size="sm" labelledBy={`${inputId}-rm`}>
          <h2 className="dialog__title" id={`${inputId}-rm`}>
            {t.profile.remove} {text.label}
          </h2>
          <p className="dialog__body">{t.profile.removeConfirm(text.label)}</p>
          <div className="dialog__actions">
            <button type="button" className="btn" disabled={busy} onClick={() => setConfirm(false)}>
              {t.common.cancel}
            </button>
            <button type="button" className="btn btn--danger" disabled={busy} onClick={remove}>
              {t.profile.remove}
            </button>
          </div>
        </Dialog>
      )}
    </div>
  );
}
