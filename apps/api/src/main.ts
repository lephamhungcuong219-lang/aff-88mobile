import "reflect-metadata";
import { Logger } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { loadConfig, loadDotEnv } from "./config/config.js";

loadDotEnv();

const { AppModule } = await import("./app.module.js");
const config = loadConfig();
const app = await NestFactory.create(AppModule, { bufferLogs: false });
if (config.corsOrigins.length) app.enableCors({ origin: config.corsOrigins });
app.enableShutdownHooks();
// lỗi lọt ra ngoài mọi try/catch: ghi sự kiện hệ thống + cảnh báo thay vì im lặng
{
  const { AlertsService } = await import("./system/alerts.service.js");
  const alerts = app.get(AlertsService);
  process.on("unhandledRejection", (reason) => {
    const err = reason instanceof Error ? reason : new Error(String(reason));
    void alerts.record("error", "process.unhandled", `Promise lỗi không được xử lý: ${err.message}`,
      { stack: err.stack?.split("\n").slice(0, 8).join("\n") ?? null }, { fingerprint: `process.unhandled:${err.message.slice(0, 80)}` });
  });
}
await app.listen(config.port, config.host);

const logger = new Logger("main");
logger.log(`API: http://localhost:${config.port}/api`);
logger.log(`post_process: ${config.pythonBin} -m post_process.* (cwd ${config.postProcessRoot})`);
logger.log(`media: ${config.mediaRoot}`);
if (config.stagingTools) logger.warn("STAGING_TOOLS=1: đăng nhập dev, OTP hiện mã, mô phỏng thanh toán đang BẬT (không dùng cho production)");
logger.log(config.adminToken ? "Admin: /api/acmeemca/kratos (header x-admin-token hoặc đăng nhập ở /acmeemca/kratos)" : "Admin: TẮT (chưa đặt ADMIN_TOKEN)");
if (!config.appSecret) logger.warn("Chưa có APP_SECRET trong .env: không lưu / đọc được key API của profile");
