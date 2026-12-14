"use client";

/**
 * Tài khoản và ví credit của người đang đăng nhập, lấy từ API (`GET /api/me`).
 * Một bản dùng chung cho cả trang (useSyncExternalStore); gọi `refreshAccount()` sau khi làm gì đổi số dư.
 */
import { useRouter } from "next/navigation";
import { useEffect, useSyncExternalStore } from "react";
import { priceFor, type GuideKey, type KeyMode, type MeDto, type PayMethod, type StoragePackDto, type StoragePlanId, type TopupOrderDto, type UserDto, type WalletDto } from "@media/shared";
import { api } from "@/client/api";

export type { KeyMode, PayMethod };
export { priceFor };

export interface AccountState {
  user: UserDto | null;
  wallet: WalletDto | null;
  firstRunAccepted: boolean;
  preferredKeys: KeyMode;
  acmeKeysBusy: boolean;
  paid: number;
  free: number;
  toppedUp: number;
  /** Gói dung lượng còn hạn, hết hạn sớm nhất trước. */
  storagePacks: StoragePackDto[];
}

const SIGNED_OUT: AccountState = {
  user: null,
  wallet: null,
  firstRunAccepted: false,
  preferredKeys: "acme",
  acmeKeysBusy: false,
  paid: 0,
  free: 0,
  toppedUp: 0,
  storagePacks: [],
};

let state: AccountState | null = null;
let loading: Promise<void> | null = null;
const listeners = new Set<() => void>();

function fromMe(me: MeDto | { user: null; wallet: null }): AccountState {
  if (!me.user || !me.wallet) return SIGNED_OUT;
  const w = me.wallet;
  return {
    user: me.user,
    wallet: w,
    firstRunAccepted: me.user.termsAccepted,
    preferredKeys: me.user.preferredKeys,
    acmeKeysBusy: w.acmeKeysBusy,
    paid: w.paid,
    free: w.free,
    toppedUp: w.toppedUp,
    storagePacks: w.storage.packs,
  };
}

function set(next: AccountState) {
  state = next;
  listeners.forEach((l) => l());
}

/** Tải lại tài khoản + ví từ server. */
export function refreshAccount(): Promise<void> {
  loading ??= api
    .me()
    .then((me) => set(fromMe(me)))
    .catch(() => {
      // mất kết nối: giữ trạng thái cũ (lần đầu thì coi như chưa đăng nhập)
      if (!state) set(SIGNED_OUT);
    })
    .finally(() => {
      loading = null;
    });
  return loading;
}

export function applyMe(me: MeDto) {
  set(fromMe(me));
}

function subscribe(l: () => void) {
  listeners.add(l);
  if (!state && !loading) void refreshAccount();
  const onFocus = () => void refreshAccount();
  window.addEventListener("focus", onFocus);
  return () => {
    listeners.delete(l);
    window.removeEventListener("focus", onFocus);
  };
}

/** `null` khi chưa tải xong (render phía server / lần đầu). */
export function useAccount(): AccountState | null {
  return useSyncExternalStore(
    subscribe,
    () => state,
    () => null,
  );
}

/** Trang cần đăng nhập: đã tải xong mà chưa đăng nhập thì chuyển sang /signin. */
export function useRequireSignIn(): void {
  const account = useAccount();
  const router = useRouter();
  useEffect(() => {
    if (account && !account.user) router.replace("/signin");
  }, [account, router]);
}

// ----- Đọc nhanh từ ví -----

export function balance(s: AccountState): number {
  return s.wallet?.balance ?? 0;
}

/** Số dùng được cho run mới (đã trừ credit đang giữ chỗ cho run chưa xong). */
export function available(s: AccountState): number {
  return s.wallet?.available ?? 0;
}

export function firstWeekEnds(s: AccountState): string | null {
  return s.wallet?.firstWeekEndsAt ?? null;
}

export function inFirstWeek(s: AccountState): boolean {
  return !!s.wallet?.inFirstWeek;
}

export function freeVideosLeft(s: AccountState): number {
  return s.wallet?.freeVideosLeft ?? 0;
}

export function nextWeeklyReset(s: AccountState): string {
  return s.wallet?.nextWeeklyResetAt ?? new Date().toISOString();
}

export function storagePackActive(s: AccountState): boolean {
  return s.storagePacks.some((p) => Date.parse(p.expiresAt) > Date.now());
}

// ----- Đăng nhập -----

export async function signOut(): Promise<void> {
  await api.signOut().catch(() => undefined);
  set(SIGNED_OUT);
}

export async function acceptFirstRun(): Promise<void> {
  applyMe(await api.acceptTerms());
}

/** Người dùng bấm xác nhận một hướng dẫn: ẩn ngay, rồi lưu lên server để không hiện lại ở máy khác. */
export async function markGuideSeen(key: GuideKey): Promise<void> {
  const user = state?.user;
  const seen = user?.guidesSeen ?? [];
  if (!state || !user || seen.includes(key)) return;
  set({ ...state, user: { ...user, guidesSeen: [...seen, key] } });
  // admin đang vào tài khoản này: chỉ ẩn trên máy admin, người dùng thật vẫn được xem hướng dẫn
  if (!user.impersonated) applyMe(await api.guideSeen(key));
}

export async function setPreferredKeys(keys: KeyMode): Promise<void> {
  if (state?.user) set({ ...state, preferredKeys: keys, user: { ...state.user, preferredKeys: keys } });
  applyMe(await api.updateMe({ preferredKeys: keys }));
}

// ----- Nạp tiền, dung lượng -----

export function createOrder(amount: number, method: PayMethod): Promise<TopupOrderDto> {
  return api.createTopup(amount, method);
}

/** Staging: giả lập nhận tiền / hết hạn. */
export async function simulateOrder(code: string, result: "paid" | "expired"): Promise<TopupOrderDto> {
  const order = await api.simulateTopup(code, result);
  await refreshAccount();
  return order;
}

export async function buyStoragePack(plan: StoragePlanId): Promise<void> {
  await api.buyStoragePack(plan);
  await refreshAccount();
}
