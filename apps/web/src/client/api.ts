import type {
  RunQueueDto,
  AuthConfigDto,
  CleanResultDto,
  KeyMode,
  MeDto,
  OtpStartDto,
  PayMethod,
  TopupOrderDto,
  TxListDto,
  WalletDto,
  DeleteResultDto,
  FinalVideosDto,
  ParamDef,
  CreateFeedbackRequest,
  FeedbackDto,
  GuideKey,
  ParamGroup,
  ParamIssue,
  ParamValues,
  ProfileDto,
  ProfileSecretKey,
  RunDetailDto,
  RunListDto,
  RunStatus,
  RunStorageDto,
  StepKey,
  StoragePlanId,
  TxQuery,
  ParamSuggestionDto,
  VideoLookupDto,
  SupportListDto,
  SupportThreadDetailDto,
} from "@media/shared";

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly issues: ParamIssue[] = [],
    /** Mã lỗi của server (E_INSUFFICIENT_CREDIT, E_STORAGE_FULL, E_SIGNED_OUT...). */
    readonly code: string | null = null,
    readonly body: Record<string, unknown> = {},
  ) {
    super(message);
  }
}

export async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, {
      ...init,
      headers: init?.body ? { "content-type": "application/json", ...init.headers } : init?.headers,
      cache: "no-store",
    });
  } catch {
    throw new ApiError("Không kết nối được server", 0);
  }
  const text = await res.text();
  const data = text ? safeJson(text) : null;
  if (!res.ok) {
    const body = (data && typeof data === "object" ? data : {}) as { message?: unknown; issues?: ParamIssue[]; code?: unknown };
    const message = Array.isArray(body.message) ? body.message.join(", ") : typeof body.message === "string" ? body.message : `Lỗi ${res.status}`;
    throw new ApiError(message, res.status, body.issues ?? [], typeof body.code === "string" ? body.code : null, body as Record<string, unknown>);
  }
  return data as T;
}

function safeJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

export interface ParamsSchema {
  params: ParamDef[];
  groups: { key: ParamGroup; label: string; advanced: boolean }[];
  defaults: ParamValues;
}

export type MeResponse = MeDto | { user: null; wallet: null };

const post = (body?: unknown): RequestInit => ({ method: "POST", body: body === undefined ? undefined : JSON.stringify(body) });

export const api = {
  // ----- Tài khoản -----
  me: () => request<MeResponse>("/api/me"),
  authConfig: () => request<AuthConfigDto>("/api/auth/config"),
  otpStart: (phone: string) => request<OtpStartDto>("/api/auth/otp/start", post({ phone })),
  otpVerify: (phone: string, code: string) => request<MeDto>("/api/auth/otp/verify", post({ phone, code })),
  devLogin: (email: string, name: string) => request<MeDto>("/api/auth/dev", post({ email, name })),
  signOut: () => request<{ ok: true }>("/api/auth/signout", post()),
  updateMe: (patch: { name?: string; preferredKeys?: KeyMode }) =>
    request<MeDto>("/api/me", { method: "PATCH", body: JSON.stringify(patch) }),
  acceptTerms: () => request<MeDto>("/api/me/accept-terms", post()),
  guideSeen: (key: GuideKey) => request<MeDto>(`/api/me/guides/${key}`, post()),
  // ----- Ví, nạp tiền -----
  transactions: (query: TxQuery = {}) => {
    const params = new URLSearchParams();
    for (const [k, v] of Object.entries(query)) if (v !== undefined && v !== "") params.set(k, String(v));
    return request<TxListDto>(`/api/billing/transactions?${params}`);
  },
  createTopup: (amount: number, method: PayMethod) => request<TopupOrderDto>("/api/billing/topups", post({ amount, method })),
  topup: (code: string) => request<TopupOrderDto>(`/api/billing/topups/${encodeURIComponent(code)}`),
  simulateTopup: (code: string, result: "paid" | "expired") =>
    request<TopupOrderDto>(`/api/billing/topups/${encodeURIComponent(code)}/simulate`, post({ result })),
  buyStoragePack: (plan: StoragePlanId) => request<WalletDto>("/api/billing/storage-pack", post({ plan })),
  // ----- Run -----
  params: () => request<ParamsSchema>("/api/params"),
  runs: (q: { status?: RunStatus | ""; limit?: number; offset?: number } = {}) => {
    const sp = new URLSearchParams();
    if (q.status) sp.set("status", q.status);
    if (q.limit) sp.set("limit", String(q.limit));
    if (q.offset) sp.set("offset", String(q.offset));
    return request<RunListDto>(`/api/runs?${sp}`);
  },
  run: (id: number) => request<RunDetailDto>(`/api/runs/${id}`),
  create: (sourceUrl: string, params: ParamValues, keyMode?: KeyMode, probe?: boolean) =>
    request<RunDetailDto>("/api/runs", { method: "POST", body: JSON.stringify({ sourceUrl, params, keyMode, ...(probe ? { probe: true } : {}) }) }),
  cancel: (id: number) => request<RunDetailDto>(`/api/runs/${id}/cancel`, { method: "POST" }),
  /** Vị trí trong hàng đợi (1 = chạy tiếp theo) khi run đang chờ; null khi không còn chờ. */
  queue: (id: number) => request<{ queue: RunQueueDto | null }>(`/api/runs/${id}/queue`),
  resume: (id: number, body: { fromStep?: StepKey; params?: ParamValues; keyMode?: KeyMode; salvage?: boolean } = {}) =>
    request<RunDetailDto>(`/api/runs/${id}/resume`, { method: "POST", body: JSON.stringify(body) }),
  rerun: (id: number, params?: ParamValues) =>
    request<RunDetailDto>(`/api/runs/${id}/rerun`, { method: "POST", body: JSON.stringify(params ? { params } : {}) }),
  remove: (id: number) => request<DeleteResultDto>(`/api/runs/${id}`, { method: "DELETE" }),
  clean: (id: number) => request<CleanResultDto>(`/api/runs/${id}/clean`, { method: "POST" }),
  storage: (id: number) => request<RunStorageDto>(`/api/runs/${id}/storage`),
  videos: (id: number) => request<FinalVideosDto>(`/api/runs/${id}/videos`),
  feedback: (id: number) => request<FeedbackDto[]>(`/api/runs/${id}/feedback`),
  /** Link này là video nào, đã có trên Acme chưa, cấu hình được người khác chấm cao (gợi ý ở Cài đặt xử lý). */
  videoLookup: (url: string) => request<VideoLookupDto>(`/api/videos/lookup?url=${encodeURIComponent(url)}`),
  /** Cấu hình người khác đã chạy cùng video thành công (khác cấu hình của run này). */
  runSuggestion: (id: number) => request<{ suggestion: ParamSuggestionDto | null }>(`/api/runs/${id}/suggestion`),
  sendFeedback: (id: number, body: CreateFeedbackRequest) => request<FeedbackDto>(`/api/runs/${id}/feedback`, post(body)),
  // ----- Hộp thư hỗ trợ (nút chuông ở góc phải dưới) -----
  supportThreads: () => request<SupportListDto>("/api/support/threads"),
  /** Mở chủ đề: server đánh dấu đã đọc. */
  supportThread: (id: number) => request<SupportThreadDetailDto>(`/api/support/threads/${id}`),
  supportCreate: (body: string) => request<SupportThreadDetailDto>("/api/support/threads", post({ body })),
  supportSend: (id: number, body: string) => request<SupportThreadDetailDto>(`/api/support/threads/${id}/messages`, post({ body })),
  stepLog: async (id: number, step: StepKey): Promise<string> => {
    const res = await fetch(`/api/runs/${id}/steps/${step}/log`, { cache: "no-store" });
    if (!res.ok) throw new ApiError(res.status === 404 ? "Bước này chưa có log" : `Lỗi ${res.status}`, res.status);
    return res.text();
  },
  profile: () => request<ProfileDto>("/api/profile"),
  setProfileKey: (key: ProfileSecretKey, value: string) =>
    request<ProfileDto>(`/api/profile/keys/${key}`, { method: "PUT", body: JSON.stringify({ value }) }),
  deleteProfileKey: (key: ProfileSecretKey) => request<ProfileDto>(`/api/profile/keys/${key}`, { method: "DELETE" }),
  fileUrl: (id: number, name: string, download = false) =>
    `/api/runs/${id}/files/${encodeURIComponent(name)}${download ? "?download=1" : ""}`,
};
