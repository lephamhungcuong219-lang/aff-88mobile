import { Module } from "@nestjs/common";
import { APP_FILTER, APP_GUARD } from "@nestjs/core";
import { AdminController, AdminSessionController } from "./admin/admin.controller.js";
import { AdminGuard, AdminSessions } from "./admin/admin.guard.js";
import { AdminService } from "./admin/admin.service.js";
import { MetricsService } from "./admin/metrics.service.js";
import { ApifyService } from "./apify/apify.service.js";
import { AuthController } from "./auth/auth.controller.js";
import { UserGuard } from "./auth/auth.guard.js";
import { AuthService } from "./auth/auth.service.js";
import { BillingController, PaymentsController } from "./billing/billing.controller.js";
import { BillingService } from "./billing/billing.service.js";
import { SettingsService } from "./billing/settings.service.js";
import { GeminiUsageService } from "./billing/gemini-usage.service.js";
import { StorageService } from "./billing/storage.service.js";
import { APP_CONFIG, loadConfig } from "./config/config.js";
import { DbService } from "./db/db.service.js";
import { HealthController } from "./health.controller.js";
import { ProfilesController } from "./profiles/profiles.controller.js";
import { AcmeKeysService } from "./profiles/acme-keys.service.js";
import { ProfilesService } from "./profiles/profiles.service.js";
import { PipelineService } from "./pipeline/pipeline.service.js";
import { RetentionService } from "./retention/retention.service.js";
import { ParamsController, RunsController } from "./runs/runs.controller.js";
import { FeedbackService } from "./runs/feedback.service.js";
import { RunsRepository } from "./runs/runs.repository.js";
import { RunsService } from "./runs/runs.service.js";
import { AlertsService } from "./system/alerts.service.js";
import { AlertingExceptionFilter } from "./system/exception.filter.js";
import { MonitorService } from "./system/monitor.service.js";
import { RateLimitGuard } from "./system/rate-limit.guard.js";
import { SupportAdminController, SupportController } from "./support/support.controller.js";
import { SupportService } from "./support/support.service.js";
import { VideoLibraryService } from "./videos/library.service.js";
import { StepCacheService } from "./videos/step-cache.service.js";
import { VideosService } from "./videos/videos.service.js";

@Module({
  controllers: [
    ParamsController,
    RunsController,
    ProfilesController,
    AuthController,
    BillingController,
    PaymentsController,
    AdminSessionController,
    AdminController,
    SupportController,
    SupportAdminController,
    HealthController,
  ],
  providers: [
    { provide: APP_CONFIG, useFactory: () => loadConfig() },
    DbService,
    RunsRepository,
    ProfilesService,
    AcmeKeysService,
    ApifyService,
    SettingsService,
    GeminiUsageService,
    SupportService,
    StorageService,
    BillingService,
    AuthService,
    UserGuard,
    AdminSessions,
    AdminGuard,
    MetricsService,
    PipelineService,
    RunsService,
    FeedbackService,
    RetentionService,
    AdminService,
    AlertsService,
    MonitorService,
    VideoLibraryService,
    StepCacheService,
    VideosService,
    { provide: APP_GUARD, useClass: RateLimitGuard },
    { provide: APP_FILTER, useClass: AlertingExceptionFilter },
  ],
})
export class AppModule {}
