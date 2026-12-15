import { Controller, Get, ServiceUnavailableException } from "@nestjs/common";
import { DbService } from "./db/db.service.js";
import { PipelineService } from "./pipeline/pipeline.service.js";

/**
 * Cho dịch vụ theo dõi bên ngoài (UptimeRobot, Better Stack...) và healthcheck của Docker: 200 khi API và database
 * đều chạy, 503 khi database không trả lời.
 */
@Controller("api/health")
export class HealthController {
  constructor(
    private readonly db: DbService,
    private readonly pipeline: PipelineService,
  ) {}

  @Get()
  async health() {
    try {
      await this.db.sql`select 1`;
    } catch {
      throw new ServiceUnavailableException({ ok: false, db: false });
    }
    return { ok: true, db: true, queueLeader: this.pipeline.leader };
  }
}
