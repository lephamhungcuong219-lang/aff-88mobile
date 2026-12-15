import { Catch, HttpException, type ArgumentsHost } from "@nestjs/common";
import { BaseExceptionFilter } from "@nestjs/core";
import type { Request } from "express";
import { AlertsService } from "./alerts.service.js";

/**
 * Lỗi 5xx / lỗi không lường trước của API: ghi sự kiện hệ thống (trang admin → Hệ thống) và gửi cảnh báo,
 * rồi trả lời như mặc định của Nest. Lỗi 4xx (người dùng nhập sai, hết credit...) không tính.
 */
@Catch()
export class AlertingExceptionFilter extends BaseExceptionFilter {
  constructor(private readonly alerts: AlertsService) {
    super();
  }

  override catch(exception: unknown, host: ArgumentsHost): void {
    const status = exception instanceof HttpException ? exception.getStatus() : 500;
    if (status >= 500 && host.getType() === "http") {
      const req = host.switchToHttp().getRequest<Request>();
      const err = exception instanceof Error ? exception : new Error(String(exception));
      // gộp theo đường dẫn (bỏ số id) + loại lỗi, để cùng một lỗi lặp lại chỉ cảnh báo một lần
      const route = `${req.method} ${req.path.replace(/\/\d+(?=\/|$)/g, "/:id")}`;
      void this.alerts.record("error", "http.5xx", `${route} → ${status}: ${err.message}`.slice(0, 500),
        { route, status, stack: err.stack?.split("\n").slice(0, 8).join("\n") ?? null },
        { fingerprint: `http.5xx:${route}:${err.name}:${err.message.slice(0, 80)}` });
    }
    super.catch(exception, host);
  }
}
