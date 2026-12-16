"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { useT } from "@/i18n/client";
import { api, ApiError } from "@/client/api";
import { applyMe, signOut, useAccount } from "@/lib/account";
import { FREE_VIDEOS_FIRST_WEEK, money, WEEKLY_FREE_CREDIT } from "@/lib/pricing";
import { GoogleIcon, PhoneIcon, SuccessCircle } from "./icons";
import { Checkbox, Dialog, useCountdown } from "./ui";

type Mode = "signup" | "signin";

/** Đã đăng nhập thì rời trang đăng nhập / đăng ký. */
function useLeaveIfSignedIn() {
  const account = useAccount();
  const router = useRouter();
  useEffect(() => {
    if (account?.user) router.replace("/");
  }, [account, router]);
}

function AuthShell({ children }: { children: React.ReactNode }) {
  return (
    <div className="auth">
      <div className="auth-card">{children}</div>
    </div>
  );
}

export function SignUpPage() {
  const t = useT();
  const router = useRouter();
  const [agreed, setAgreed] = useState(false);
  const [tried, setTried] = useState(false);
  useLeaveIfSignedIn();

  const go = (fn: () => void) => {
    setTried(true);
    if (!agreed) return;
    fn();
  };

  return (
    <AuthShell>
      <div>
        <h1 className="auth-card__title">{t.auth.signUpTitle}</h1>
        <p className="auth-card__sub">{t.auth.signUpSubtitle}</p>
      </div>
      <div className="callout callout--success">
        <span className="callout__title">{t.auth.firstWeekTitle}</span>
        <span>{t.auth.firstWeekBody(FREE_VIDEOS_FIRST_WEEK, money(WEEKLY_FREE_CREDIT))}</span>
      </div>
      <button
        type="button"
        className="provider"
        onClick={() =>
          go(() => router.push("/signin/google?mode=signup"))
        }
      >
        <GoogleIcon />
        {t.auth.google}
      </button>
      <button type="button" className="provider" onClick={() => go(() => router.push("/signup/phone?mode=signup"))}>
        <PhoneIcon />
        {t.auth.phone}
      </button>
      <div className="callout">
        <span className="callout__title">{t.auth.disclaimerTitle}</span>
        <span>{t.auth.disclaimer}</span>
        {/* tab mới: không mất bước đăng ký đang làm */}
        <a href="/docs/disclaimer" target="_blank" rel="noopener">
          {t.auth.disclaimerLink}
        </a>
      </div>
      <Checkbox checked={agreed} onChange={setAgreed}>
        {t.auth.agree}
      </Checkbox>
      {tried && !agreed && (
        <div className="callout callout--danger" role="alert">
          <span>{t.auth.agreeError}</span>
        </div>
      )}
      <p className="auth-alt">
        {t.auth.haveAccount}{" "}
        <Link href="/signin" className="link">
          {t.auth.signIn}
        </Link>
      </p>
    </AuthShell>
  );
}

export function SignInPage() {
  const t = useT();
  const router = useRouter();
  useLeaveIfSignedIn();
  return (
    <AuthShell>
      <div>
        <h1 className="auth-card__title">{t.auth.welcome}</h1>
        <p className="auth-card__sub">{t.auth.welcomeSubtitle}</p>
      </div>
      <button
        type="button"
        className="provider"
        onClick={() => router.push("/signin/google?mode=signin")}
      >
        <GoogleIcon />
        {t.auth.google}
      </button>
      <Link href="/signup/phone?mode=signin" className="provider">
        <PhoneIcon />
        {t.auth.phone}
      </Link>
      <p className="auth-alt">
        {t.auth.newHere}{" "}
        <Link href="/signup" className="link">
          {t.auth.createOne}
        </Link>
      </p>
    </AuthShell>
  );
}

const VN_PHONE = /^(?:\+?84|0)(3|5|7|8|9)\d{8}$/;

export function PhonePage() {
  const t = useT();
  const router = useRouter();
  const search = useSearchParams();
  const mode: Mode = search.get("mode") === "signin" ? "signin" : "signup";
  const [phone, setPhone] = useState(search.get("phone") ?? "");
  const [error, setError] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  useLeaveIfSignedIn();

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = phone.replace(/[\s.-]/g, "");
    if (!VN_PHONE.test(clean)) {
      setError(true);
      return;
    }
    setSending(true);
    setServerError(null);
    try {
      const sent = await api.otpStart(clean);
      rememberOtp(clean, sent.devCode ?? null, sent.resendAfterS);
    } catch (err) {
      // 429: mã vừa gửi vẫn dùng được, sang bước nhập mã
      if (!(err instanceof ApiError && err.status === 429)) {
        setServerError(err instanceof ApiError ? err.message : String(err));
        setSending(false);
        return;
      }
    }
    router.push(`/signup/verify?mode=${mode}&phone=${encodeURIComponent(clean)}`);
  };

  return (
    <AuthShell>
      <Link href={mode === "signin" ? "/signin" : "/signup"} className="back-link">
        {t.common.back}
      </Link>
      <div>
        <h1 className="auth-card__title auth-card__title--22">{t.auth.phoneTitle}</h1>
        <p className="auth-card__sub">{t.auth.phoneSubtitle}</p>
      </div>
      <form onSubmit={submit} style={{ display: "flex", flexDirection: "column", gap: 16 }}>
        <div className="field">
          <label className="label" htmlFor="phone">
            {t.auth.phoneLabel}
          </label>
          <input
            id="phone"
            className={`input${error ? " is-invalid" : ""}`}
            type="tel"
            inputMode="tel"
            autoComplete="tel"
            autoFocus
            placeholder={t.auth.phonePlaceholder}
            value={phone}
            aria-invalid={error}
            aria-describedby="phone-help"
            onChange={(e) => {
              setPhone(e.target.value);
              setError(false);
            }}
          />
          <span id="phone-help" className={error || serverError ? "error-text" : "help"}>
            {error ? t.auth.phoneInvalid : (serverError ?? t.auth.phoneHelp)}
          </span>
        </div>
        <button type="submit" className="btn btn--primary btn--block" disabled={!phone.trim() || sending}>
          {t.auth.sendCode}
        </button>
      </form>
    </AuthShell>
  );
}

const RESEND_S = 60;
const OTP_KEY = "acme_otp";

/** Staging: server trả mã OTP trong phản hồi (chưa gửi SMS thật), giữ để hiện ở bước nhập mã. */
function rememberOtp(phone: string, devCode: string | null, resendAfterS: number) {
  sessionStorage.setItem(OTP_KEY, JSON.stringify({ phone, devCode, resendAt: Date.now() + resendAfterS * 1000 }));
}

function recallOtp(phone: string): { devCode: string | null; resendAt: number } | null {
  try {
    const v = JSON.parse(sessionStorage.getItem(OTP_KEY) ?? "null") as { phone: string; devCode: string | null; resendAt: number } | null;
    return v && v.phone === phone ? v : null;
  } catch {
    return null;
  }
}

export function VerifyPage() {
  const t = useT();
  const router = useRouter();
  const search = useSearchParams();
  const phone = search.get("phone") ?? "";
  const mode: Mode = search.get("mode") === "signin" ? "signin" : "signup";
  const [digits, setDigits] = useState<string[]>(Array(6).fill(""));
  const [resendAt, setResendAt] = useState(() => new Date(Date.now() + RESEND_S * 1000).toISOString());
  const [canResend, setCanResend] = useState(false);
  const [devCode, setDevCode] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const saved = recallOtp(phone);
    if (!saved) return;
    setDevCode(saved.devCode);
    setResendAt(new Date(saved.resendAt).toISOString());
  }, [phone]);
  const left = useCountdown(resendAt, () => setCanResend(true));
  const inputs = useRef<(HTMLInputElement | null)[]>([]);
  useLeaveIfSignedIn();

  const complete = digits.every((d) => /^\d$/.test(d));
  const display = phone.replace(/^(\d{4})(\d{3})(\d{3})$/, "$1 $2 $3");

  const setAt = (i: number, value: string) => {
    const only = value.replace(/\D/g, "");
    if (only.length > 1) {
      // dán cả mã
      const next = [...digits];
      only
        .slice(0, 6 - i)
        .split("")
        .forEach((d, k) => (next[i + k] = d));
      setDigits(next);
      inputs.current[Math.min(5, i + only.length)]?.focus();
      return;
    }
    const next = [...digits];
    next[i] = only;
    setDigits(next);
    if (only && i < 5) inputs.current[i + 1]?.focus();
  };

  const verify = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!complete || busy) return;
    setBusy(true);
    setError(null);
    try {
      applyMe(await api.otpVerify(phone, digits.join("")));
      sessionStorage.removeItem(OTP_KEY);
      router.push("/");
    } catch (err) {
      setError(err instanceof ApiError && err.status === 400 && err.message === "Mã không đúng" ? t.auth.codeWrong : err instanceof ApiError ? err.message : String(err));
      setBusy(false);
    }
  };

  const resend = async () => {
    setCanResend(false);
    setError(null);
    try {
      const sent = await api.otpStart(phone);
      rememberOtp(phone, sent.devCode ?? null, sent.resendAfterS);
      setDevCode(sent.devCode ?? null);
      setResendAt(new Date(Date.now() + sent.resendAfterS * 1000).toISOString());
    } catch (err) {
      const wait = err instanceof ApiError ? Number(err.body.resendAfterS) : NaN;
      setResendAt(new Date(Date.now() + (Number.isFinite(wait) ? wait : RESEND_S) * 1000).toISOString());
      setError(err instanceof ApiError ? err.message : String(err));
    }
  };

  return (
    <AuthShell>
      <Link href={`/signup/phone?mode=${mode}&phone=${encodeURIComponent(phone)}`} className="back-link">
        {t.common.back}
      </Link>
      <div>
        <h1 className="auth-card__title auth-card__title--22">{t.auth.codeTitle}</h1>
        <p className="auth-card__sub">
          {t.auth.codeSent(display)}{" "}
          <Link href={`/signup/phone?mode=${mode}&phone=${encodeURIComponent(phone)}`} className="link">
            {t.auth.change}
          </Link>
        </p>
      </div>
      <form onSubmit={verify} style={{ display: "flex", flexDirection: "column", gap: 16 }}>
        <div className="otp" role="group" aria-label={t.auth.codeTitle}>
          {digits.map((d, i) => (
            <input
              key={i}
              ref={(el) => {
                inputs.current[i] = el;
              }}
              value={d}
              inputMode="numeric"
              autoComplete={i === 0 ? "one-time-code" : "off"}
              maxLength={6}
              autoFocus={i === 0}
              aria-label={`${i + 1}`}
              onChange={(e) => setAt(i, e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Backspace" && !d && i > 0) inputs.current[i - 1]?.focus();
                if (e.key === "ArrowLeft" && i > 0) inputs.current[i - 1]?.focus();
                if (e.key === "ArrowRight" && i < 5) inputs.current[i + 1]?.focus();
              }}
            />
          ))}
        </div>
        {error && (
          <div className="callout callout--danger" role="alert">
            <span>{error}</span>
          </div>
        )}
        <button type="submit" className="btn btn--primary btn--block" disabled={!complete || busy}>
          {t.auth.verify}
        </button>
      </form>
      <p className="auth-alt">
        {canResend ? (
          <button
            type="button"
            className="link"
            onClick={() => void resend()}
          >
            {t.auth.resend}
          </button>
        ) : (
          t.auth.resendIn(left)
        )}
      </p>
      {devCode && <p className="staging">{t.auth.demoCode(devCode)}</p>}
    </AuthShell>
  );
}

export function SignOutPage() {
  const t = useT();
  const router = useRouter();
  const cancel = () => (window.history.length > 1 ? router.back() : router.push("/"));
  return (
    <Dialog onClose={cancel} size="sm" labelledBy="signout-title">
      <h2 className="dialog__title" id="signout-title">
        {t.auth.signOutTitle}
      </h2>
      <p className="dialog__body">{t.auth.signOutBody}</p>
      <div className="dialog__actions">
        <button type="button" className="btn" onClick={cancel}>
          {t.common.cancel}
        </button>
        <button
          type="button"
          className="btn btn--primary"
          onClick={() => {
            void signOut().then(() => router.replace("/signed-out"));
          }}
        >
          {t.auth.signOut}
        </button>
      </div>
    </Dialog>
  );
}

export function SignedOutPage() {
  const t = useT();
  return (
    <AuthShell>
      <span className="result-icon">
        <SuccessCircle size={40} />
      </span>
      <div>
        <h1 className="auth-card__title">{t.auth.signedOutTitle}</h1>
        <p className="auth-card__sub">{t.auth.signedOutBody}</p>
      </div>
      <Link href="/signin" className="btn btn--primary btn--block">
        {t.auth.signInAgain}
      </Link>
    </AuthShell>
  );
}

/**
 * "Tiếp tục với Google": khi server đã cấu hình Google OAuth thì chuyển thẳng sang /api/auth/google/start
 * (server làm cả luồng và quay về trang chủ). Lỗi quay về đây với ?error=. Staging chưa cấu hình Google thì
 * đăng nhập bằng email để thử (mỗi email một tài khoản).
 */
export function GooglePage() {
  const t = useT();
  const router = useRouter();
  const search = useSearchParams();
  const mode: Mode = search.get("mode") === "signin" ? "signin" : "signup";
  const googleError = search.get("error");
  const [config, setConfig] = useState<{ devLogin: boolean; google: boolean } | null>(null);
  const devLogin = config ? config.devLogin && !config.google : null;
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useLeaveIfSignedIn();
  const startGoogle = () => window.location.assign(`/api/auth/google/start?mode=${mode}`);

  useEffect(() => {
    api
      .authConfig()
      .then((c) => {
        setConfig({ devLogin: c.devLogin, google: !!c.google });
        if (c.google && !googleError) startGoogle();
      })
      .catch(() => setConfig({ devLogin: false, google: false }));
    // chỉ chạy một lần khi mở trang
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      applyMe(await api.devLogin(email.trim(), name.trim()));
      router.push("/");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : String(err));
      setBusy(false);
    }
  };

  return (
    <AuthShell>
      <Link href={mode === "signin" ? "/signin" : "/signup"} className="back-link">
        {t.common.back}
      </Link>
      <div>
        <h1 className="auth-card__title auth-card__title--22">{t.auth.google}</h1>
        <p className="auth-card__sub">
          {config?.google
            ? googleError
              ? ""
              : t.auth.googleRedirecting
            : devLogin === false
              ? t.auth.googleUnavailable
              : t.auth.devLoginBody}
        </p>
      </div>
      {googleError && (
        <div className="callout callout--danger" role="alert">
          <span>{t.auth.googleErrors[googleError] ?? t.auth.googleErrors.failed}</span>
        </div>
      )}
      {config?.google && googleError && (
        <button type="button" className="provider" onClick={startGoogle}>
          <GoogleIcon />
          {t.auth.googleRetry}
        </button>
      )}
      {devLogin && (
        <form onSubmit={submit} style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          <div className="field">
            <label className="label" htmlFor="dev-email">
              {t.auth.email}
            </label>
            <input
              id="dev-email"
              className="input"
              type="email"
              autoComplete="email"
              autoFocus
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </div>
          <div className="field">
            <label className="label" htmlFor="dev-name">
              {t.auth.name}
            </label>
            <input id="dev-name" className="input" autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          {error && (
            <div className="callout callout--danger" role="alert">
              <span>{error}</span>
            </div>
          )}
          <button type="submit" className="btn btn--primary btn--block" disabled={!email.trim() || busy}>
            {t.common.continue}
          </button>
          <p className="staging">{t.auth.devLoginNote}</p>
        </form>
      )}
    </AuthShell>
  );
}
