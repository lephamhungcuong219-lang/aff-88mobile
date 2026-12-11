import { Controller, Get } from "@nestjs/common";
import { DbService } from "./db/db.service.js";

@Controller("api/health")
export class HealthController {
  constructor(private readonly db: DbService) {}

  @Get()
  async health() {
    await this.db.sql`select 1`;
    return { ok: true };
  }
}
