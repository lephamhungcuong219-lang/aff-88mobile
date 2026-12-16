import {
  isAiOutputError,
  isGeminiStep,
  paramSignature,
  suggestParams,
  type ParamComboDto,
  type ParamSuggestionDto,
  type ParamValues,
  type StepKey,
} from "@media/shared";

/** Một run của video, đủ để chấm điểm bộ tham số của nó. */
export interface ScoredRun {
  userId: number | null;
  params: ParamValues;
  status: string;
  failedStep: StepKey | null;
  errorCode: string | null;
  /** Số video thành phẩm (run thành công). */
  videos: number | null;
  /** Thời lượng thật (giây) từng video của run thành công; null: chưa biết. */
  durations?: number[] | null;
  /** Trung bình sao người dùng chấm cho run (feedback.ratings.result), null: chưa chấm. */
  rating: number | null;
  createdAt: Date;
}

/**
 * Cách chấm điểm một bộ tham số (trung bình có trọng số, kéo về PRIOR khi còn ít dữ liệu):
 * - run được chấm sao: điểm = số sao, trọng số 1 (đánh giá của người dùng là bằng chứng mạnh nhất);
 * - run thành công chưa chấm: 3,5 điểm, trọng số 0,5 (làm được, chưa biết có hài lòng không);
 * - run lỗi ở bước AI vì kế hoạch / lời thoại không đạt (tham số không hợp video): 1 điểm, trọng số 1;
 * - lỗi khác (key, mạng, hệ thống) không nói gì về bộ tham số: bỏ qua.
 * Ví dụ: một run 5 sao → (5 + 3) / 2 = 4; hai người cùng chấm 5 sao → 4,33; một run 3 sao → 3.
 */
export const SCORE = { prior: 3, priorWeight: 1, unratedSuccess: 3.5, unratedWeight: 0.5, fitFailure: 1 } as const;
/** Gợi ý cho người khác khi bộ tham số có ít nhất một run thành công và điểm từ mức này trở lên. */
export const MIN_SUGGEST_SCORE = 3;

/** Run lỗi vì tham số không hợp video: bước AI không làm ra kế hoạch / lời thoại đạt quy tắc. */
export function isFitFailure(run: Pick<ScoredRun, "status" | "failedStep" | "errorCode">): boolean {
  return run.status === "failed" && isGeminiStep(run.failedStep) && isAiOutputError(run.errorCode);
}

const round1 = (n: number) => Math.round(n * 10) / 10;

/** Gom các run của một video theo bộ tham số và chấm điểm; tốt nhất trước. */
export function scoreCombos(runs: ScoredRun[]): ParamComboDto[] {
  const groups = new Map<string, { params: ParamValues; runs: ScoredRun[] }>();
  for (const run of runs) {
    const params = suggestParams(run.params);
    const key = paramSignature(params);
    const g = groups.get(key) ?? { params, runs: [] };
    g.runs.push(run);
    groups.set(key, g);
  }
  const combos: ParamComboDto[] = [];
  for (const g of groups.values()) {
    let sum = SCORE.prior * SCORE.priorWeight;
    let weight = SCORE.priorWeight;
    let ratingSum = 0;
    let ratings = 0;
    let successes = 0;
    let fitFailures = 0;
    let videoSum = 0;
    let videoRuns = 0;
    let outputSum = 0;
    let outputRuns = 0;
    let last = 0;
    const users = new Set<string>();
    for (const r of g.runs) {
      users.add(String(r.userId));
      last = Math.max(last, r.createdAt.getTime());
      if (r.status === "success") {
        successes += 1;
        if (r.videos !== null) {
          videoSum += r.videos;
          videoRuns += 1;
        }
        if (r.durations?.length) {
          outputSum += r.durations.reduce((a, b) => a + b, 0);
          outputRuns += 1;
        }
      }
      if (r.rating !== null) {
        sum += r.rating;
        weight += 1;
        ratingSum += r.rating;
        ratings += 1;
      } else if (r.status === "success") {
        sum += SCORE.unratedSuccess * SCORE.unratedWeight;
        weight += SCORE.unratedWeight;
      } else if (isFitFailure(r)) {
        sum += SCORE.fitFailure;
        weight += 1;
        fitFailures += 1;
      }
    }
    combos.push({
      params: g.params,
      score: round1(sum / weight),
      avgRating: ratings ? round1(ratingSum / ratings) : null,
      ratings,
      runs: g.runs.length,
      successes,
      fitFailures,
      users: users.size,
      avgVideos: videoRuns ? round1(videoSum / videoRuns) : null,
      avgOutputS: outputRuns ? round1(outputSum / outputRuns) : null,
      lastAt: new Date(last).toISOString(),
    });
  }
  return combos.sort((a, b) => b.score - a.score || b.users - a.users || b.lastAt.localeCompare(a.lastAt));
}

/**
 * Bộ tham số nên gợi ý cho video này: điểm cao nhất trong các bộ đã có run thành công (và nếu đã được chấm thì trung bình
 * từ 3 sao). `exclude`: bỏ bộ tham số này (bộ vừa làm run của người dùng bị lỗi).
 */
export function bestSuggestion(combos: ParamComboDto[], exclude?: ParamValues): ParamSuggestionDto | null {
  const skip = exclude ? paramSignature(suggestParams(exclude)) : null;
  const best = combos.find(
    (c) => c.successes > 0 && c.score >= MIN_SUGGEST_SCORE && (c.avgRating === null || c.avgRating >= 3) && paramSignature(c.params) !== skip,
  );
  if (!best) return null;
  return {
    params: best.params,
    score: best.score,
    avgRating: best.avgRating,
    ratings: best.ratings,
    successes: best.successes,
    users: best.users,
    videos: best.avgVideos === null ? null : Math.max(1, Math.round(best.avgVideos)),
    outputS: best.avgOutputS,
  };
}
