import { Inject, Injectable } from "@nestjs/common";
import type { RunContext } from "@media/shared";
import { APP_CONFIG, type AppConfig } from "../config/config.js";

export class ApifyError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

type Item = Record<string, unknown>;

/** Thay node Apify "Run actor and get dataset" của workflow n8n cũ. */
@Injectable()
export class ApifyService {
  constructor(@Inject(APP_CONFIG) private readonly config: AppConfig) {}

  async fetchVideoInfo(douyinUrl: string, token: string, signal: AbortSignal, log: (line: string) => void): Promise<RunContext> {
    const { actorId, memoryMb, timeoutS } = this.config.apify;

    const url = new URL(`https://api.apify.com/v2/acts/${encodeURIComponent(actorId)}/run-sync-get-dataset-items`);
    url.searchParams.set("memory", String(memoryMb));
    url.searchParams.set("timeout", String(timeoutS));
    log(`Gọi Apify actor ${actorId} (tối đa ${timeoutS}s)`);

    let response: Response;
    try {
      response = await fetch(url, {
        method: "POST",
        headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
        body: JSON.stringify({ startUrls: [douyinUrl] }),
        signal: AbortSignal.any([signal, AbortSignal.timeout((timeoutS + 30) * 1000)]),
      });
    } catch (err) {
      if (signal.aborted) throw err;
      throw new ApifyError("E_NETWORK", `Không kết nối được Apify: ${(err as Error).message}`);
    }
    const text = await response.text();
    if (!response.ok) {
      // 402: tài khoản Apify hết hạn mức tháng / hết tiền; 429: quá nhiều request
      const code = response.status === 401 || response.status === 403 ? "E_AUTH"
        : response.status === 402 ? "E_QUOTA"
        : response.status === 429 ? "E_RATE_LIMIT"
        : response.status >= 500 ? "E_SERVER"
        : response.status === 408 ? "E_TIMEOUT"
        : "E_BAD_REQUEST";
      throw new ApifyError(code, `Apify HTTP ${response.status}: ${text.slice(0, 300)}`);
    }

    let items: unknown;
    try {
      items = JSON.parse(text);
    } catch {
      throw new ApifyError("E_NO_OUTPUT", "Apify trả về dữ liệu không phải JSON");
    }
    const item = (Array.isArray(items) ? items : []).find((i): i is Item => !!i && typeof i === "object" && "awemeId" in i);
    if (!item) throw new ApifyError("E_NO_OUTPUT", "Apify không trả về video nào (kiểm tra lại đường dẫn Douyin)");

    const awemeId = String(item.awemeId ?? "");
    const videoUrl = str(item.videoUrlNoWatermark);
    const musicUrl = str(item.musicUrl);
    if (!/^[A-Za-z0-9_-]+$/.test(awemeId)) throw new ApifyError("E_INPUT", `awemeId không hợp lệ: ${awemeId}`);
    if (!videoUrl) throw new ApifyError("E_NO_OUTPUT", "Apify không có videoUrlNoWatermark");
    if (!musicUrl) throw new ApifyError("E_NO_OUTPUT", "Apify không có musicUrl");

    const context: RunContext = {
      awemeId,
      videoUrl,
      musicUrl,
      durationS: durationSeconds(item),
      title: str(item.desc) ?? str(item.title) ?? null,
    };
    log(`awemeId=${awemeId}${context.durationS ? `, dài ${context.durationS}s` : ""}`);
    return context;
  }
}

function str(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

/** Thời lượng video nếu actor có trả về (giây hoặc mili giây, tuỳ trường). */
function durationSeconds(item: Item): number | null {
  const video = item.video && typeof item.video === "object" ? (item.video as Item) : {};
  for (const raw of [item.duration, item.videoDuration, video.duration]) {
    const n = typeof raw === "string" ? Number(raw) : raw;
    if (typeof n === "number" && Number.isFinite(n) && n > 0) {
      return Math.round((n > 1000 ? n / 1000 : n) * 10) / 10;
    }
  }
  return null;
}
