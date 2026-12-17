"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import { TX_GROUPS, type StoragePackDto, type StoragePlanId, type TopupOrderDto, type TxDto, type TxGroup } from "@media/shared";
import { api, ApiError } from "@/client/api";
import { useLocale, useT } from "@/i18n/client";
import {
  available,
  balance,
  buyStoragePack,
  createOrder,
  firstWeekEnds,
  freeVideosLeft,
  inFirstWeek,
  nextWeeklyReset,
  refreshAccount,
  simulateOrder,
  useAccount,
  useRequireSignIn,
  type AccountState,
  type PayMethod,
} from "@/lib/account";
import { date, dayMonth, fileSize, relativeWhen } from "@/lib/format";
import {
  BONUS_CAP_BASE,
  FREE_VIDEOS_FIRST_WEEK,
  money,
  PRICE_ACME_KEYS,
  PRICE_OWN_KEYS,
  signedMoney,
  STORAGE_PLANS,
  storagePlan,
  TOPUP_MIN,
  TOPUP_QUICK,
  topupBonus,
  WEEKLY_FREE_CREDIT,
} from "@/lib/pricing";
import { SuccessCircle, WarningCircle } from "./icons";
import { Select } from "./Select";
import { StorageArt } from "./StorageArt";
import { Badge, CopyButton, Dialog, useCountdown } from "./ui";

const METHOD_NAME: Record<PayMethod, string> = { vietqr: "VietQR", momo: "MoMo" };

/** Chưa đăng nhập: chuyển sang đăng nhập. Trả về account khi đã sẵn sàng. */
function useSignedIn(): AccountState | null {
  const account = useAccount();
  useRequireSignIn();
  return account?.user ? account : null;
}

function Loading() {
  const t = useT();
  return (
    <div className="main">
      <div className="content">
        <p className="phead__meta">{t.common.loading}</p>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- Billing

export function BillingPage() {
  const t = useT();
  const locale = useLocale();
  const account = useSignedIn();
  const [storageOpen, setStorageOpen] = useState(false);
  if (!account || !account.wallet) return <Loading />;

  const packs = account.storagePacks;
  const used = account.wallet.storage.usedBytes;
  const capacity = account.wallet.storage.quotaBytes;
  const pct = Math.min(100, (used / capacity) * 100);
  const bonusLeft = Math.max(0, BONUS_CAP_BASE - account.toppedUp);
  const weekEnds = firstWeekEnds(account);

  return (
    <div className="main billing">
      <div className="col-720">
        <div className="bill-head">
          <div>
            <h1>{t.billing.title}</h1>
            <p>{t.billing.subtitle}</p>
          </div>
          <Link href="/billing/topup" className="btn btn--primary">
            {t.billing.topUp}
          </Link>
        </div>

        {bonusLeft > 0 && (
          <div className="callout callout--info">
            <span className="callout__title">{t.billing.bonusTitle}</span>
            <span>
              {account.toppedUp === 0 ? t.billing.bonusBody(money(BONUS_CAP_BASE), money(BONUS_CAP_BASE * 0.2)) : t.billing.bonusLeft(money(bonusLeft))}
            </span>
          </div>
        )}

        <div className="stat-cards">
          <div className="stat-card">
            <span>{t.billing.balance}</span>
            <b>{money(balance(account))}</b>
            <span>{t.billing.balanceSplit(money(account.paid), money(account.free))}</span>
          </div>
          <div className="stat-card">
            <span>{t.billing.weekly}</span>
            <b>{money(account.free)}</b>
            <span>{t.billing.resets(money(WEEKLY_FREE_CREDIT), dayMonth(nextWeeklyReset(account), locale))}</span>
          </div>
          <div className="stat-card">
            <span>{t.billing.freeVideos}</span>
            <b>{inFirstWeek(account) ? t.billing.freeLeft(freeVideosLeft(account), FREE_VIDEOS_FIRST_WEEK) : "—"}</b>
            <span>{inFirstWeek(account) && weekEnds ? t.billing.freeEnds(dayMonth(weekEnds, locale)) : t.billing.freeEnded}</span>
          </div>
        </div>

        <section className="card storage">
          <div className="storage__head">
            <b>{t.billing.storage}</b>
            <span>{t.billing.storageUsed(fileSize(used), fileSize(capacity))}</span>
          </div>
          <div className="progress" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(pct)}>
            <i style={{ width: `${pct}%` }} />
          </div>
          {packs.length > 0 && <PackSummary packs={packs} />}
          <p>{packs.length ? t.billing.storageKeep : t.billing.storageFree}</p>
          <button type="button" className="btn" onClick={() => setStorageOpen(true)}>
            {t.billing.addStorage}
          </button>
        </section>

        <Transactions balance={account.wallet.balance} />
      </div>

      {storageOpen && <StorageDialog account={account} onClose={() => setStorageOpen(false)} />}
    </div>
  );
}

const TX_PAGE = 20;

/** Lịch sử giao dịch: tìm kiếm, lọc nhóm, lọc khoảng ngày (tính cả hai đầu) và phân trang, lọc ở server. */
function Transactions({ balance }: { balance: number }) {
  const t = useT();
  const [group, setGroup] = useState<TxGroup | "">("");
  const [search, setSearch] = useState("");
  const [q, setQ] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [page, setPage] = useState(0);
  const [list, setList] = useState<{ items: TxDto[]; total: number } | null>(null);
  const [loading, setLoading] = useState(false);

  // gõ tìm kiếm: đợi ngừng gõ 300 ms rồi mới gọi server
  useEffect(() => {
    const id = setTimeout(() => setQ(search.trim()), 300);
    return () => clearTimeout(id);
  }, [search]);
  // đổi bộ lọc thì về trang đầu
  useEffect(() => setPage(0), [group, q, from, to]);

  useEffect(() => {
    let live = true;
    setLoading(true);
    api
      .transactions({ limit: TX_PAGE, offset: page * TX_PAGE, group: group || undefined, q: q || undefined, from: from || undefined, to: to || undefined })
      .then((r) => live && setList(r))
      .catch(() => live && setList((cur) => cur ?? { items: [], total: 0 }))
      .finally(() => live && setLoading(false));
    return () => {
      live = false;
    };
    // tải lại khi số dư đổi (nạp, mua dung lượng, run xong)
  }, [group, q, from, to, page, balance]);

  const filtered = !!(group || q || from || to);
  const pages = list ? Math.max(1, Math.ceil(list.total / TX_PAGE)) : 1;
  const clear = () => {
    setGroup("");
    setSearch("");
    setQ("");
    setFrom("");
    setTo("");
  };

  return (
    <section className="card tx">
      <div className="tx__head">
        <h2 className="tx__title">{t.billing.transactions}</h2>
        {list && <span className="tx__count">{t.billing.txFilter.count(list.total)}</span>}
      </div>
      <div className="tx__filters">
        <label className="input tx__search">
          <input
            type="search"
            value={search}
            placeholder={t.billing.txFilter.search}
            aria-label={t.billing.txFilter.search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </label>
        <Select<TxGroup | "">
          className="tx__group"
          value={group}
          label={t.billing.txFilter.group}
          onChange={setGroup}
          options={[{ value: "", label: t.billing.txFilter.allGroups }, ...TX_GROUPS.map((g) => ({ value: g, label: t.billing.txFilter.groups[g] }))]}
        />
        <label className="input tx__date">
          <span>{t.billing.txFilter.from}</span>
          <input type="date" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} />
        </label>
        <label className="input tx__date">
          <span>{t.billing.txFilter.to}</span>
          <input type="date" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} />
        </label>
        {filtered && (
          <button type="button" className="btn btn--sm" onClick={clear}>
            {t.billing.txFilter.clear}
          </button>
        )}
      </div>
      <div className={`tx__list${loading && list ? " is-loading" : ""}`}>
        {list === null ? (
          <p className="card__empty">{t.common.loading}</p>
        ) : list.items.length === 0 ? (
          <p className="card__empty">{filtered ? t.billing.txFilter.noMatch : t.billing.noTransactions}</p>
        ) : (
          list.items.map((x) => <TxRow key={x.id} tx={x} />)
        )}
      </div>
      {list && list.total > TX_PAGE && (
        <div className="tx__pager">
          <button type="button" className="btn btn--sm" disabled={page === 0 || loading} onClick={() => setPage((p) => p - 1)}>
            ← {t.billing.txFilter.prev}
          </button>
          <span>{t.billing.txFilter.page(page + 1, pages)}</span>
          <button type="button" className="btn btn--sm" disabled={page + 1 >= pages || loading} onClick={() => setPage((p) => p + 1)}>
            {t.billing.txFilter.next} →
          </button>
        </div>
      )}
    </section>
  );
}

function TxRow({ tx }: { tx: TxDto }) {
  const t = useT();
  const locale = useLocale();
  const when = relativeWhen(tx.at, locale);
  const m = tx.meta;
  let title: string;
  let detail: string;
  switch (tx.kind) {
    case "topup":
      title = t.billing.tx.topup(METHOD_NAME[m.method ?? "vietqr"]);
      detail = t.billing.tx.topupDetail(when, money(tx.amount - (m.bonus ?? 0)), m.bonus ? money(m.bonus) : null);
      break;
    case "run": {
      const n = m.videos ?? 0;
      title = t.billing.tx.run(tx.runId ?? 0, n);
      const paidVideos = n - (m.freeVideos ?? 0);
      detail =
        m.keys === "own"
          ? t.billing.tx.runOwn(when, n, money(PRICE_OWN_KEYS))
          : paidVideos === 0
            ? t.billing.tx.runAcmeFree(when)
            : t.billing.tx.runAcme(when, paidVideos, money(PRICE_ACME_KEYS));
      break;
    }
    case "run_cancel":
      title = t.billing.tx.runCancelled(tx.runId ?? 0);
      detail = m.freeCancel ? t.billing.tx.cancelFree(when) : t.billing.tx.cancelFee(when, Number(m.geminiSteps ?? 0));
      break;
    case "run_failed":
      title = t.billing.tx.runFailed(tx.runId ?? 0);
      detail = t.billing.tx.notCharged(when);
      break;
    case "weekly":
      title = t.billing.tx.weekly;
      detail = t.billing.tx.weeklyDetail(when, money(WEEKLY_FREE_CREDIT));
      break;
    case "storage":
      title = t.billing.tx.storage(
        t.billing.planName[(m.plan as StoragePlanId | undefined) ?? "1gb"] ?? String(m.plan),
        fileSize(typeof m.bytes === "number" ? m.bytes : (storagePlan(m.plan)?.bytes ?? 0)),
      );
      detail = t.billing.tx.storageDetail(when, m.until ? date(m.until, locale) : "—");
      break;
    case "refund":
      title = t.billing.tx.refund(tx.runId ?? 0);
      detail = tx.note ? `${when} · ${tx.note}` : when;
      break;
    case "adjust":
    default:
      title = t.billing.tx.adjust;
      detail = tx.note ? `${when} · ${tx.note}` : when;
      break;
  }
  const amount = tx.amount;
  return (
    <div className="tx__row">
      <div className="tx__text">
        <b>{title}</b>
        <span>{detail}</span>
      </div>
      <span className={`tx__amount${amount > 0 ? " is-plus" : ""}`}>{amount === 0 ? money(0) : signedMoney(amount)}</span>
    </div>
  );
}

/**
 * Gói còn hạn, gọn: một dòng tổng (số gói, dung lượng cộng thêm, gói sắp hết hạn), chi tiết gộp theo loại gói + ngày
 * hết hạn (mua nhiều gói cùng loại trong một ngày thành một dòng "× n") và chỉ hiện khi bấm mở.
 */
function PackSummary({ packs }: { packs: StoragePackDto[] }) {
  const t = useT();
  const locale = useLocale();
  const total = packs.reduce((n, p) => n + p.bytes, 0);
  // packs đã xếp theo hạn: gói đầu là gói sắp hết hạn; gộp mọi gói hết hạn cùng ngày với nó
  const nextDay = date(packs[0]!.expiresAt, locale);
  const nextBytes = packs.filter((p) => date(p.expiresAt, locale) === nextDay).reduce((n, p) => n + p.bytes, 0);
  const groups: { key: string; plan: StoragePlanId; granted: boolean; day: string; count: number; bytes: number }[] = [];
  for (const p of packs) {
    const day = date(p.expiresAt, locale);
    const key = `${p.plan}|${p.granted}|${day}`;
    const g = groups.find((x) => x.key === key);
    if (g) {
      g.count++;
      g.bytes += p.bytes;
    } else groups.push({ key, plan: p.plan, granted: p.granted, day, count: 1, bytes: p.bytes });
  }
  return (
    <div className="storage__packs">
      <span className="storage__packs-sum">
        <b>{t.billing.packSummary(packs.length, fileSize(total))}</b>
        <span>{t.billing.packNext(fileSize(nextBytes), nextDay)}</span>
      </span>
      {groups.length > 1 && (
        <details>
          <summary>{t.billing.packDetails}</summary>
          <ul>
            {groups.map((g) => (
              <li key={g.key}>
                {t.billing.packRow(t.billing.planName[g.plan] ?? g.plan, g.count, fileSize(g.bytes), g.day)}
                {g.granted && <span className="badge">{t.billing.packGranted}</span>}
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

function StorageDialog({ account, onClose }: { account: AccountState; onClose: () => void }) {
  const t = useT();
  const locale = useLocale();
  const [planId, setPlanId] = useState<StoragePlanId>(STORAGE_PLANS[0]!.id);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const plan = storagePlan(planId) ?? STORAGE_PLANS[0]!;
  const bal = balance(account);
  const usable = available(account);
  const quota = account.wallet?.storage.quotaBytes ?? 0;
  const until = new Date(Date.now() + plan.days * 86_400_000).toISOString();
  const enough = usable >= plan.price;
  // giá mỗi GB mỗi tháng thấp nhất: gắn nhãn "Hời nhất"
  const perGbMonth = (p: (typeof STORAGE_PLANS)[number]) => p.price / (p.bytes / 1024 ** 3) / (p.days / 30);
  const best = STORAGE_PLANS.reduce((a, b) => (perGbMonth(b) < perGbMonth(a) ? b : a)).id;
  return (
    <Dialog onClose={onClose} size="xl" labelledBy="storage-title">
      <div>
        <h2 className="dialog__title" id="storage-title">
          {t.billing.storageDialog.title}
        </h2>
        <p className="dialog__body">{t.billing.storageDialog.body}</p>
      </div>
      <div className="plans" role="radiogroup" aria-label={t.billing.storageDialog.plans}>
        {STORAGE_PLANS.map((p) => {
          const on = p.id === planId;
          return (
            <button
              key={p.id}
              type="button"
              role="radio"
              aria-checked={on}
              className={`plan plan--${p.id}${on ? " is-selected" : ""}`}
              onClick={() => {
                setPlanId(p.id);
                setError(null);
              }}
            >
              {p.id === best && <span className="plan__badge">{t.billing.storageDialog.bestValue}</span>}
              <span className="plan__check" aria-hidden>
                <svg width="12" height="12" viewBox="0 0 14 14" fill="none">
                  <path d="M3 7.2L5.8 10L11 4.5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </span>
              <span className="plan__art">
                <StorageArt plan={p.id} />
              </span>
              <span className="plan__body">
                <b className="plan__name">{t.billing.planName[p.id]}</b>
                <span className="plan__tagline">{t.billing.storageDialog.tagline[p.id]}</span>
                <span className="plan__size">
                  +{fileSize(p.bytes)}
                  <small>· {t.billing.storageDialog.days(p.days)}</small>
                </span>
                <span className="plan__price">
                  <b>{money(p.price)}</b>
                  <small>{t.billing.storageDialog.planNote(money(Math.round(perGbMonth(p) / 100) * 100))}</small>
                </span>
              </span>
            </button>
          );
        })}
      </div>
      <div className="plans__foot">
        <div className="plans__summary">
          <span>
            {t.billing.storageDialog.capacity}
            <b>
              {fileSize(quota)} → {fileSize(quota + plan.bytes)}
            </b>
          </span>
          <span>
            {t.billing.storageDialog.paidFrom}
            <b>
              {money(bal)} → {money(bal - plan.price)}
            </b>
          </span>
          <span>
            {t.billing.storageDialog.activeUntil}
            <b>{date(until, locale)}</b>
          </span>
        </div>
        <div className="dialog__actions">
          <button type="button" className="btn" onClick={onClose}>
            {t.common.cancel}
          </button>
          <button
            type="button"
            className="btn btn--primary"
            disabled={!enough || busy}
            onClick={() => {
              setBusy(true);
              buyStoragePack(plan.id)
                .then(onClose)
                .catch((e) => {
                  setError(e instanceof ApiError ? e.message : String(e));
                  setBusy(false);
                });
            }}
          >
            {t.billing.storageDialog.pay(money(plan.price))}
          </button>
        </div>
      </div>
      {(!enough || error) && (
        <div className="callout callout--danger">
          <span>{error ?? t.billing.storageDialog.notEnough(money(plan.price))}</span>
          <Link href="/billing/topup" className="link">
            {t.billing.topUp} →
          </Link>
        </div>
      )}
      <p className="help">{t.billing.storageDialog.note}</p>
    </Dialog>
  );
}

// ---------------------------------------------------------------- Top up

export function TopupPage() {
  const t = useT();
  const router = useRouter();
  const search = useSearchParams();
  const account = useSignedIn();
  const initial = Number(search.get("amount")) || 100_000;
  const [amount, setAmount] = useState<number>(initial);
  const [custom, setCustom] = useState(TOPUP_QUICK.includes(initial) ? "" : String(initial));
  const [method, setMethod] = useState<PayMethod>(search.get("method") === "momo" ? "momo" : "vietqr");
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!account) return <Loading />;

  const value = custom ? Number(custom.replace(/\D/g, "")) : amount;
  const valid = value >= TOPUP_MIN;
  const bonus = valid ? topupBonus(value, account.toppedUp) : 0;

  const go = async () => {
    setTried(true);
    if (!valid || busy) return;
    setBusy(true);
    setError(null);
    try {
      const order = await createOrder(value, method);
      router.push(`/billing/topup/pay?code=${encodeURIComponent(order.code)}`);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : String(e));
      setBusy(false);
    }
  };

  return (
    <div className="main billing">
      <div className="pay-card">
        <Link href="/billing" className="back-link">
          {t.topup.back}
        </Link>
        <div>
          <h1 className="auth-card__title">{t.topup.title}</h1>
          <p className="auth-card__sub">{t.topup.subtitle}</p>
        </div>

        <div className="field">
          <span className="label">{t.topup.amount}</span>
          <div className="amounts" role="radiogroup" aria-label={t.topup.amount}>
            {TOPUP_QUICK.map((v) => (
              <button
                key={v}
                type="button"
                role="radio"
                aria-checked={!custom && amount === v}
                className={`amount${!custom && amount === v ? " is-selected" : ""}`}
                onClick={() => {
                  setAmount(v);
                  setCustom("");
                }}
              >
                {money(v)}
              </button>
            ))}
          </div>
        </div>

        <div className="field">
          <label className="label" htmlFor="custom-amount">
            {t.topup.other}
          </label>
          <input
            id="custom-amount"
            className={`input${tried && !valid ? " is-invalid" : ""}`}
            inputMode="numeric"
            placeholder={money(TOPUP_MIN)}
            value={custom ? Number(custom).toLocaleString("en-US") : ""}
            onChange={(e) => setCustom(e.target.value.replace(/\D/g, "").slice(0, 9))}
          />
          <span className={tried && !valid ? "error-text" : "help"}>{tried && !valid ? t.topup.tooLow(money(TOPUP_MIN)) : t.topup.minimum(money(TOPUP_MIN))}</span>
        </div>

        <div className="kv">
          <div className="kv__row">
            {t.topup.youPay}
            <span className="kv__value">{money(valid ? value : 0)}</span>
          </div>
          {bonus > 0 && (
            <div className="kv__row">
              {t.topup.bonus}
              <span className="kv__value kv__value--ok">+{money(bonus)}</span>
            </div>
          )}
          <div className="kv__row">
            {t.topup.youGet}
            <span className="kv__value">{money(valid ? value + bonus : 0)}</span>
          </div>
        </div>

        <div className="field">
          <span className="label">{t.topup.payWith}</span>
          <div role="radiogroup" aria-label={t.topup.payWith} style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            {(["vietqr", "momo"] as const).map((m) => (
              <button
                key={m}
                type="button"
                role="radio"
                aria-checked={method === m}
                className={`method${method === m ? " is-selected" : ""}`}
                onClick={() => setMethod(m)}
              >
                <span className={`method__logo${m === "momo" ? " method__logo--momo" : ""}`}>{m === "momo" ? "MoMo" : "QR"}</span>
                <span className="method__text">
                  <b>{m === "momo" ? t.topup.momo : t.topup.vietqr}</b>
                  <span>{m === "momo" ? t.topup.momoNote : t.topup.vietqrNote}</span>
                </span>
                <span className="radio" style={method === m ? { border: "5px solid var(--action-primary)" } : undefined} />
              </button>
            ))}
          </div>
        </div>

        {error && (
          <div className="callout callout--danger" role="alert">
            <span>{error}</span>
          </div>
        )}
        <button type="button" className="btn btn--primary btn--block" onClick={() => void go()} disabled={busy}>
          {t.topup.continue}
        </button>
        <p className="help">{t.topup.terms}</p>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- Pay

export function PayPage() {
  const t = useT();
  const router = useRouter();
  const search = useSearchParams();
  const code = search.get("code") ?? "";
  const account = useSignedIn();
  const { order, missing, reload, setOrder } = useOrder(code, true);
  const left = useCountdown(order?.status === "pending" ? order.expiresAt : null, reload);

  // Đơn đã xong / hết hạn: sang trang kết quả
  useEffect(() => {
    if (order && order.status !== "pending") {
      void refreshAccount();
      router.replace(`/billing/topup/result?code=${encodeURIComponent(order.code)}`);
    }
  }, [order, router]);

  if (!account || (!order && !missing)) return <Loading />;
  if (!order) {
    return (
      <div className="main billing">
        <div className="pay-card pay-card--480">
          <p className="dialog__body">{t.topup.noOrder}</p>
          <Link href="/billing/topup" className="btn btn--primary btn--block">
            {t.billing.topUp}
          </Link>
        </div>
      </div>
    );
  }

  const simulate = (result: "paid" | "expired") => {
    void simulateOrder(order.code, result).then(setOrder).catch(() => reload());
  };
  const staging = order.simulate && (
    <div className="staging">
      <span>{t.topup.staging}</span>
      <button type="button" className="btn btn--sm" onClick={() => simulate("paid")}>
        {t.topup.simulatePaid}
      </button>
      <button type="button" className="btn btn--sm" onClick={() => simulate("expired")}>
        {t.topup.simulateExpired}
      </button>
    </div>
  );

  if (order.method === "momo") {
    return (
      <div className="main billing">
        <div className="pay-card pay-card--480">
          <div className="pay-head">
            <h1>{t.topup.momoTitle(money(order.amount))}</h1>
            <Badge tone="warning">{t.topup.waiting(left)}</Badge>
          </div>
          <p className="help">{t.topup.momoBody}</p>
          <div style={{ display: "flex", justifyContent: "center" }}>
            <div className="qr qr--momo">
              <MockQr seed={order.code} />
            </div>
          </div>
          <div className="kv">
            <div className="kv__row">
              {t.topup.youPay}
              <span className="kv__value">{money(order.amount)}</span>
            </div>
            <div className="kv__row">
              {t.topup.order}
              <span className="kv__value">{order.code}</span>
            </div>
            <div className="kv__row">
              {t.topup.youGet}
              <span className="kv__value kv__value--ok">{t.topup.youGetCredit(money(order.amount + order.bonus))}</span>
            </div>
          </div>
          <button type="button" className="btn btn--primary btn--block" style={{ background: "#a50064", borderColor: "#a50064" }} disabled title="Staging">
            {t.topup.openMomo}
          </button>
          <Link href={`/billing/topup?amount=${order.amount}&method=vietqr`} className="btn btn--block">
            {t.topup.otherMethod}
          </Link>
          {staging}
        </div>
      </div>
    );
  }

  const bank = order.bank;
  const qr = bank
    ? `https://vietqr.app/img?acc=${encodeURIComponent(bank.account)}&bank=${encodeURIComponent(bank.code)}&amount=${order.amount}&des=${encodeURIComponent(order.transferContent)}&template=compact`
    : null;

  return (
    <div className="main billing">
      <div className="pay-card">
        <div className="pay-head">
          <h1>{t.topup.scanTitle(money(order.amount))}</h1>
          <Badge tone="warning">{t.topup.waiting(left)}</Badge>
        </div>
        <p className="help">{t.topup.scanBody}</p>
        <div className="pay-qr">
          <div className="qr">
            {qr ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={qr} alt={`VietQR ${order.code}`} width={200} height={200} />
            ) : (
              <MockQr seed={order.code} />
            )}
          </div>
          <div className="pay-details">
            {bank ? (
              <>
                <CopyField label={t.topup.bank} value={bank.name} />
                <CopyField label={t.topup.accountName} value={bank.holder} />
                <CopyField label={t.topup.accountNumber} value={bank.account.replace(/^(\d{4})(\d{3})(\d+)$/, "$1 $2 $3")} copy={bank.account} />
              </>
            ) : (
              <p className="staging">{t.topup.noBank}</p>
            )}
            <CopyField label={t.topup.youPay} value={money(order.amount)} copy={String(order.amount)} />
            <CopyField label={t.topup.transferContent} value={order.transferContent} />
          </div>
        </div>
        <div className="callout callout--warning">
          <span className="callout__title">{t.topup.keepContentTitle}</span>
          <span>{t.topup.keepContentBody}</span>
        </div>
        <Link href="/billing/topup" className="btn btn--block">
          {t.common.cancel}
        </Link>
        {staging}
      </div>
    </div>
  );
}

/** Đơn nạp từ API; `poll`: hỏi lại mỗi 3 giây khi đang chờ (để nhận kết quả từ webhook ngân hàng). */
function useOrder(code: string, poll: boolean) {
  const [order, setOrder] = useState<TopupOrderDto | null>(null);
  const [missing, setMissing] = useState(false);
  const reload = useCallback(() => {
    if (!code) {
      setMissing(true);
      return;
    }
    api
      .topup(code)
      .then((o) => {
        setOrder(o);
        setMissing(false);
      })
      .catch((e) => {
        if (e instanceof ApiError && e.status === 404) setMissing(true);
      });
  }, [code]);
  useEffect(() => reload(), [reload]);
  const pending = order?.status === "pending";
  useEffect(() => {
    if (!poll || !pending) return;
    const timer = setInterval(reload, 3000);
    return () => clearInterval(timer);
  }, [poll, pending, reload]);
  return { order, missing, reload, setOrder };
}

function CopyField({ label, value, copy }: { label: string; value: string; copy?: string }) {
  const t = useT();
  return (
    <div className="copy-row">
      <span>
        {label}
        <br />
        <b>{value}</b>
      </span>
      <CopyButton text={copy ?? value} label={t.common.copy} className="copy-btn" />
    </div>
  );
}

/** QR giả cho MoMo ở staging (chưa có payUrl thật): hoa văn cố định theo mã đơn. */
function MockQr({ seed }: { seed: string }) {
  const cells = useMemo(() => {
    let h = 0;
    for (const c of seed) h = (h * 31 + c.charCodeAt(0)) >>> 0;
    const out: boolean[] = [];
    for (let i = 0; i < 21 * 21; i++) {
      h = (h * 1103515245 + 12345) >>> 0;
      out.push((h >>> 16) % 2 === 0);
    }
    return out;
  }, [seed]);
  const finder = (x: number, y: number) => {
    for (const [fx, fy] of [
      [0, 0],
      [14, 0],
      [0, 14],
    ] as const) {
      if (x >= fx && x < fx + 7 && y >= fy && y < fy + 7) {
        const dx = x - fx;
        const dy = y - fy;
        return dx === 0 || dy === 0 || dx === 6 || dy === 6 || (dx >= 2 && dx <= 4 && dy >= 2 && dy <= 4) ? 1 : 0;
      }
    }
    return -1;
  };
  return (
    <svg width={180} height={180} viewBox="0 0 21 21" shapeRendering="crispEdges" aria-label="MoMo QR (staging)" role="img">
      <rect width={21} height={21} fill="#fff" />
      {cells.map((on, i) => {
        const x = i % 21;
        const y = Math.floor(i / 21);
        const f = finder(x, y);
        return (f === 1 || (f === -1 && on)) && <rect key={i} x={x} y={y} width={1} height={1} fill="#111827" />;
      })}
    </svg>
  );
}

// ---------------------------------------------------------------- Result

export function TopupResultPage() {
  const t = useT();
  const search = useSearchParams();
  const code = search.get("code") ?? "";
  const account = useSignedIn();
  const { order, missing } = useOrder(code, false);

  if (!account || (!order && !missing)) return <Loading />;
  if (!order || order.status === "pending") {
    return (
      <div className="main billing">
        <div className="pay-card pay-card--480">
          <p className="dialog__body">{t.topup.noOrder}</p>
          <Link href="/billing" className="btn btn--block">
            {t.topup.viewBilling}
          </Link>
        </div>
      </div>
    );
  }

  if (order.status === "paid") {
    return (
      <div className="main billing">
        <div className="pay-card pay-card--480" style={{ alignItems: "center", textAlign: "center" }}>
          <SuccessCircle size={48} />
          <div>
            <h1 className="auth-card__title">{t.topup.receivedTitle}</h1>
            <p className="auth-card__sub">{t.topup.receivedBody(money(order.amount + order.bonus))}</p>
          </div>
          <div className="kv" style={{ alignSelf: "stretch", textAlign: "left" }}>
            <div className="kv__row">
              {t.topup.paidVia(METHOD_NAME[order.method])}
              <span className="kv__value">{money(order.amount)}</span>
            </div>
            {order.bonus > 0 && (
              <div className="kv__row">
                {t.topup.bonusShort}
                <span className="kv__value kv__value--ok">+{money(order.bonus)}</span>
              </div>
            )}
            <div className="kv__row">
              {t.topup.newBalance}
              <span className="kv__value">{money(order.balanceAfter ?? balance(account))}</span>
            </div>
          </div>
          <Link href="/" className="btn btn--primary btn--block">
            {t.topup.backToVideos}
          </Link>
          <Link href="/billing" className="btn btn--block">
            {t.topup.viewBilling}
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="main billing">
      <div className="pay-card pay-card--480" style={{ alignItems: "center", textAlign: "center" }}>
        <WarningCircle size={48} />
        <div>
          <h1 className="auth-card__title">{t.topup.notCompletedTitle}</h1>
          <p className="auth-card__sub">{t.topup.notCompletedBody}</p>
        </div>
        <div className="callout" style={{ alignSelf: "stretch", textAlign: "left" }}>
          <span className="callout__title">{t.topup.alreadyTitle}</span>
          <span>{t.topup.alreadyBody(order.code)}</span>
        </div>
        <Link href={`/billing/topup?amount=${order.amount}&method=${order.method}`} className="btn btn--primary btn--block">
          {t.common.tryAgain}
        </Link>
        <a href={`mailto:support@acme.vn?subject=${encodeURIComponent(order.code)}`} className="btn btn--block">
          {t.common.contactUs}
        </a>
      </div>
    </div>
  );
}
