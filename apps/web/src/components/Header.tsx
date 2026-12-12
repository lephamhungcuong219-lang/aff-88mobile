"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { useLocale, useT } from "@/i18n/client";
import { LOCALE_COOKIE, LOCALES, type Locale } from "@/i18n/locale";
import { balance, useAccount, type AccountState } from "@/lib/account";
import { dayMonth } from "@/lib/format";
import { money } from "@/lib/pricing";
import { LocaleFlag } from "./Flags";
import { ChevronDownIcon, WalletIcon } from "./icons";

export function Header() {
  const t = useT();
  const account = useAccount();
  const pathname = usePathname();
  const search = useRef<HTMLInputElement>(null);

  // ⌘K / Ctrl+K: đưa con trỏ vào ô tìm kiếm (chưa có logic tìm kiếm)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        search.current?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  if (account && !account.user) {
    return (
      <header className="hdr">
        <Link href="/" className="brand">
          acme.
        </Link>
        <nav className="hdr__right" style={{ width: "auto" }}>
          <Link href="/docs" className="hdr__link hdr__link--plain">
            {t.header.docs}
          </Link>
          <Link href="/docs/credits-and-pricing" className="hdr__link hdr__link--plain">
            {t.header.pricing}
          </Link>
          <Link href="/signin" className="btn">
            {t.header.signIn}
          </Link>
          <Link href="/signup" className="btn btn--primary">
            {t.header.createAccount}
          </Link>
        </nav>
      </header>
    );
  }

  const active = (href: string) =>
    href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(`${href}/`);
  const nav = [
    { href: "/", label: t.header.nav.home },
    { href: "/docs", label: t.header.nav.products },
    { href: "/runs", label: t.header.nav.history },
  ];

  return (
    <>
    {account?.user?.impersonated && (
      <div className="impersonating" role="status">
        Admin đang xem dưới tài khoản #{account.user.id} {account.user.name} · Đăng xuất để thoát
      </div>
    )}
    <header className="hdr">
      <div className="hdr__left">
        <Link href="/" className="brand">
          acme.
        </Link>
      </div>
      <label className="hdr__search">
        <span className="sr-only">{t.header.search}</span>
        <input ref={search} type="search" placeholder={t.header.search} />
        <span className="hdr__kbd" aria-hidden>
          {t.header.searchShortcut}
        </span>
      </label>
      <nav className="hdr__right">
        {nav.map((n) => (
          <Link key={n.href} href={n.href} className={`hdr__link${active(n.href) ? " is-active" : ""}`} aria-current={active(n.href) ? "page" : undefined}>
            {n.label}
          </Link>
        ))}
        {account?.user && (
          <>
            <CreditPill account={account} />
            <AccountMenu initial={(account.user.name || "A").trim().charAt(0).toUpperCase()} />
          </>
        )}
      </nav>
    </header>
    </>
  );
}

/** Ô số dư credit; hover / focus thì mở thẻ chi tiết: credit miễn phí, credit đã nạp (+ bonus), video miễn phí. */
function CreditPill({ account }: { account: AccountState }) {
  const t = useT();
  const locale = useLocale();
  const c = t.header.creditCard;
  const w = account.wallet;
  return (
    <div className="credit-wrap">
      <Link href="/billing" className="credit" aria-label={`${t.header.credit}: ${money(balance(account))}`} aria-describedby="credit-card">
        <WalletIcon />
        {money(balance(account))}
      </Link>
      {w && (
        <div className="credit-card" id="credit-card" role="tooltip">
          <dl className="credit-card__rows">
            <div className="credit-card__row">
              <dt>{c.free}</dt>
              <dd>{money(w.free)}</dd>
            </div>
            <div className="credit-card__row">
              <dt>{c.paid}</dt>
              <dd>
                {money(w.paid)}
                {w.bonusTotal > 0 && (
                  <span className="credit-bonus" tabIndex={0} aria-describedby="credit-bonus-list">
                    +{money(w.bonusTotal)}
                    <span className="credit-bonus__card" id="credit-bonus-list" role="tooltip">
                      <span className="credit-bonus__title">{c.bonusTitle}</span>
                      {w.bonuses.map((b) => (
                        <span key={b.source} className="credit-bonus__row">
                          <span>{c.sources[b.source] ?? b.source}</span>
                          <span className="credit-bonus__amount">+{money(b.amount)}</span>
                        </span>
                      ))}
                      <span className="credit-bonus__hint">{c.bonusHint}</span>
                    </span>
                  </span>
                )}
              </dd>
            </div>
            {/* chỉ có trong 7 ngày đầu sau khi tạo tài khoản, không làm mới hằng tuần */}
            <div className="credit-card__row">
              <dt>
                {c.freeVideos}
                {w.inFirstWeek && <span className="credit-card__sub">{c.freeVideosEnds(dayMonth(w.firstWeekEndsAt, locale))}</span>}
              </dt>
              {w.inFirstWeek ? (
                <dd>
                  {w.freeVideosLeft}/{w.freeVideosTotal}
                </dd>
              ) : (
                <dd className="credit-card__muted">{c.freeVideosEnded}</dd>
              )}
            </div>
          </dl>
        </div>
      )}
    </div>
  );
}

function AccountMenu({ initial }: { initial: string }) {
  const t = useT();
  const locale = useLocale();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
        trigger.current?.focus();
      }
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    root.current?.querySelector<HTMLElement>("[role^=menuitem]")?.focus();
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const items = [
    { label: t.accountMenu.profile, href: "/profile" },
    { label: t.accountMenu.billing, href: "/billing" },
    { label: t.accountMenu.settings, href: "/profile" },
    { label: t.accountMenu.help, href: "/docs" },
  ];

  const go = (href: string) => {
    setOpen(false);
    router.push(href);
  };

  // Ghi cookie ngôn ngữ (proxy.ts tôn trọng cookie có sẵn) rồi render lại phía server với ngôn ngữ mới
  const setLocale = (next: Locale) => {
    if (next === locale) return;
    document.cookie = `${LOCALE_COOKIE}=${next}; path=/; max-age=${60 * 60 * 24 * 365}; samesite=lax`;
    router.refresh();
  };

  const onMenuKey = (e: React.KeyboardEvent) => {
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp" && e.key !== "Home" && e.key !== "End") return;
    e.preventDefault();
    const all = Array.from(root.current?.querySelectorAll<HTMLElement>("[role^=menuitem]") ?? []);
    const i = all.indexOf(document.activeElement as HTMLElement);
    const next =
      e.key === "Home" ? 0 : e.key === "End" ? all.length - 1 : (i + (e.key === "ArrowDown" ? 1 : -1) + all.length) % all.length;
    all[next]?.focus();
  };

  return (
    <div
      className="user"
      ref={root}
      onBlur={(e) => {
        if (!root.current?.contains(e.relatedTarget as Node)) setOpen(false);
      }}
    >
      <button
        ref={trigger}
        type="button"
        className="user__trigger"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={t.header.accountMenu}
        onClick={() => setOpen((o) => !o)}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") {
            e.preventDefault();
            setOpen(true);
          }
        }}
      >
        <span className="avatar">{initial}</span>
        <ChevronDownIcon className={`chev${open ? " is-open" : ""}`} />
      </button>
      {open && (
        <div className="menu" role="menu" onKeyDown={onMenuKey}>
          <div className="menu__head">{t.accountMenu.heading}</div>
          {items.map((it) => (
            <button key={it.label} type="button" role="menuitem" className="menu__item" onClick={() => go(it.href)}>
              {it.label}
            </button>
          ))}
          <div className="menu__lang" role="group" aria-label={t.accountMenu.language}>
            <span className="menu__lang-label">{t.accountMenu.language}</span>
            <div className="lang-switch">
              {LOCALES.map((l) => (
                <button
                  key={l}
                  type="button"
                  role="menuitemradio"
                  aria-checked={l === locale}
                  lang={l}
                  title={t.accountMenu.languageNames[l]}
                  className={`lang-switch__opt${l === locale ? " is-active" : ""}`}
                  onClick={() => setLocale(l)}
                >
                  <LocaleFlag locale={l} className="lang-switch__flag" />
                  {l.toUpperCase()}
                </button>
              ))}
            </div>
          </div>
          <div className="menu__group">
            <button type="button" role="menuitem" className="menu__item" onClick={() => go("/signout")}>
              {t.accountMenu.signOut}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
