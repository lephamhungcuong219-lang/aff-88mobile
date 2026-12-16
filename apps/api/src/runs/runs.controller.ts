import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  Param,
  ParseIntPipe,
  Post,
  Query,
  Res,
  Sse,
  UseGuards,
  NotFoundException,
  type MessageEvent,
} from "@nestjs/common";
import type { Response } from "express";
import { PARAM_GROUPS, PARAMS, type RunEvent } from "@media/shared";
import { concat, defer, filter, interval, map, merge, mergeMap, type Observable } from "rxjs";
import { CurrentUser, UserGuard } from "../auth/auth.guard.js";
import type { AuthedUser } from "../auth/auth.service.js";
import { PipelineService } from "../pipeline/pipeline.service.js";
import { FeedbackService } from "./feedback.service.js";
import { RunsService } from "./runs.service.js";
import { VideosService } from "../videos/videos.service.js";

/** Giữ kết nối SSE qua proxy (Caddy / Next dev) khi lâu không có sự kiện. */
const keepAlive = () => interval(25_000).pipe(map((): MessageEvent => ({ type: "ping", data: "" })));

/** Định nghĩa form (không cần đăng nhập): các tham số, nhóm, và giá trị mặc định lấy từ .env. */
@Controller("api/params")
export class ParamsController {
  constructor(private readonly runs: RunsService) {}

  @Get()
  params() {
    return { params: PARAMS, groups: PARAM_GROUPS, defaults: this.runs.defaults() };
  }
}

@Controller("api")
@UseGuards(UserGuard)
export class RunsController {
  constructor(
    private readonly runs: RunsService,
    private readonly pipeline: PipelineService,
    private readonly feedback: FeedbackService,
    private readonly videoInsights: VideosService,
  ) {}

  /** Link này là video nào (đã có trong kho chưa, dài bao nhiêu) và cấu hình được cộng đồng chấm cao cho video đó. */
  @Get("videos/lookup")
  lookupVideo(@Query("url") url: string | undefined) {
    return this.videoInsights.lookup(typeof url === "string" ? url.slice(0, 2000) : "");
  }

  @Get("runs")
  list(@CurrentUser() user: AuthedUser, @Query() query: { limit?: string; offset?: string; status?: string }) {
    return this.runs.list(query, user.id);
  }

  @Post("runs")
  create(@CurrentUser() user: AuthedUser, @Body() body: unknown) {
    return this.runs.create(user.id, body);
  }

  /** Cập nhật trạng thái mọi run (cho trang lịch sử). */
  @Sse("events")
  allEvents(@CurrentUser() user: AuthedUser): Observable<MessageEvent> {
    const updates = this.pipeline.events$.pipe(
      filter(({ event }) => event.type === "run" && event.run.userId === user.id),
      map(({ event }): MessageEvent => ({ data: event })),
    );
    return merge(updates, keepAlive());
  }

  @Get("runs/:id")
  get(@CurrentUser() user: AuthedUser, @Param("id", ParseIntPipe) id: number) {
    return this.runs.get(id, user.id);
  }

  /** Tiến độ realtime của một run: sự kiện đầu là "snapshot" (toàn bộ run), sau đó là các thay đổi. */
  @Sse("runs/:id/events")
  events(@CurrentUser() user: AuthedUser, @Param("id", ParseIntPipe) id: number): Observable<MessageEvent> {
    const allowed = defer(async () => {
      if (!(await this.runs.canSee(id, user.id))) throw new NotFoundException(`Không tìm thấy run ${id}`);
      return true;
    });
    return allowed.pipe(mergeMap(() => this.runStream(user, id)));
  }

  private runStream(user: AuthedUser, id: number): Observable<MessageEvent> {
    const snapshot = defer(async (): Promise<MessageEvent> => ({
      data: { type: "snapshot", run: await this.runs.get(id, user.id) } satisfies RunEvent,
    }));
    const updates = this.pipeline.events$.pipe(
      filter((e) => e.runId === id),
      map(({ event }): MessageEvent => ({ data: event })),
    );
    // đăng ký nhận cập nhật trước khi đọc snapshot để không lỡ sự kiện ở giữa
    return merge(updates, keepAlive(), concat(snapshot));
  }

  @Get("runs/:id/steps/:key/log")
  @Header("content-type", "text/plain; charset=utf-8")
  stepLog(@CurrentUser() user: AuthedUser, @Param("id", ParseIntPipe) id: number, @Param("key") key: string) {
    return this.runs.stepLog(id, key, user.id);
  }

  /** Video final / stats.txt (hỗ trợ Range để tua video). `?download=1` để tải về. */
  @Get("runs/:id/files/:name")
  async file(
    @CurrentUser() user: AuthedUser,
    @Param("id", ParseIntPipe) id: number,
    @Param("name") name: string,
    @Query("download") download: string | undefined,
    @Res() res: Response,
  ) {
    const file = await this.runs.finalFile(id, name, user.id);
    if (download === "1") res.attachment(name);
    res.sendFile(file, { headers: { "cache-control": "no-cache" } });
  }

  @Get("runs/:id/queue")
  async queue(@CurrentUser() user: AuthedUser, @Param("id", ParseIntPipe) id: number) {
    return { queue: await this.runs.queue(id, user.id) };
  }

  @Post("runs/:id/cancel")
  @HttpCode(200)
  cancel(@CurrentUser() user: AuthedUser, @Param("id", ParseIntPipe) id: number) {
    return this.runs.cancel(id, user.id);
  }

  /** Chạy tiếp từ bước lỗi (hoặc từ `fromStep`), dùng lại kết quả các bước trước. */
  @Post("runs/:id/resume")
  resume(@CurrentUser() user: AuthedUser, @Param("id", ParseIntPipe) id: number, @Body() body: unknown) {
    return this.runs.resume(id, body, user.id);
  }

  /** Chạy lại từ đầu với cùng link (và tham số cũ, trừ khi gửi `params`). */
  @Post("runs/:id/rerun")
  rerun(@CurrentUser() user: AuthedUser, @Param("id", ParseIntPipe) id: number, @Body() body: unknown) {
    return this.runs.rerun(id, body, user.id);
  }

  /** Dung lượng thư mục job và các run dùng chung (cho hộp thoại xoá). */
  @Get("runs/:id/storage")
  storage(@CurrentUser() user: AuthedUser, @Param("id", ParseIntPipe) id: number) {
    return this.runs.storage(id, user.id);
  }

  /** Video thành phẩm kèm tiêu đề, lời thoại, cảnh báo (từ stats.txt). */
  @Get("runs/:id/videos")
  videos(@CurrentUser() user: AuthedUser, @Param("id", ParseIntPipe) id: number) {
    return this.runs.videos(id, user.id);
  }

  /** Phản hồi của người dùng về lần chạy / một video (đánh giá sao, vấn đề, lời nhắn). */
  @Post("runs/:id/feedback")
  sendFeedback(@CurrentUser() user: AuthedUser, @Param("id", ParseIntPipe) id: number, @Body() body: unknown) {
    return this.feedback.create(id, user.id, body);
  }

  /** Cấu hình người khác đã chạy cùng video thành công và được chấm cao (khác cấu hình của run này); null: chưa có. */
  @Get("runs/:id/suggestion")
  async suggestion(@CurrentUser() user: AuthedUser, @Param("id", ParseIntPipe) id: number) {
    return { suggestion: await this.videoInsights.suggestionForRun(id, user.id) };
  }

  @Get("runs/:id/feedback")
  listFeedback(@CurrentUser() user: AuthedUser, @Param("id", ParseIntPipe) id: number) {
    return this.feedback.list(id, user.id);
  }

  /** Dọn dữ liệu: chỉ giữ output/final và log. */
  @Post("runs/:id/clean")
  @HttpCode(200)
  clean(@CurrentUser() user: AuthedUser, @Param("id", ParseIntPipe) id: number) {
    return this.runs.clean(id, user.id);
  }

  /** Xoá hẳn: bản ghi + file (cả final, nếu không run nào khác dùng chung thư mục). */
  @Delete("runs/:id")
  remove(@CurrentUser() user: AuthedUser, @Param("id", ParseIntPipe) id: number) {
    return this.runs.remove(id, user.id);
  }
}
