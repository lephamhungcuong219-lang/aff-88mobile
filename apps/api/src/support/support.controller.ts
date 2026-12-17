import { Body, Controller, Get, HttpCode, Param, ParseIntPipe, Patch, Post, Query, Req, UseGuards } from "@nestjs/common";
import type { Request } from "express";
import { CurrentUser, UserGuard } from "../auth/auth.guard.js";
import type { AuthedUser } from "../auth/auth.service.js";
import { AdminGuard } from "../admin/admin.guard.js";
import { AdminService } from "../admin/admin.service.js";
import { clientIp, intOrNull, obj } from "../common/http.js";
import { SupportService } from "./support.service.js";

/** Hộp thư hỗ trợ của người dùng (nút chuông ở góc phải dưới). */
@Controller("api/support")
@UseGuards(UserGuard)
export class SupportController {
  constructor(private readonly support: SupportService) {}

  @Get("threads")
  list(@CurrentUser() user: AuthedUser) {
    return this.support.list(user.id);
  }

  /** Mở chủ đề: đánh dấu đã đọc mọi tin của Acme trong đó. */
  @Get("threads/:id")
  get(@CurrentUser() user: AuthedUser, @Param("id", ParseIntPipe) id: number) {
    return this.support.get(user.id, id);
  }

  /** Body: { body, subject? }: chủ đề mới (liên hệ Acme không qua phản hồi). */
  @Post("threads")
  create(@CurrentUser() user: AuthedUser, @Body() body: unknown) {
    return this.support.create(user.id, body);
  }

  /** Body: { body }. */
  @Post("threads/:id/messages")
  @HttpCode(200)
  send(@CurrentUser() user: AuthedUser, @Param("id", ParseIntPipe) id: number, @Body() body: unknown) {
    return this.support.send(user.id, id, body);
  }
}

/** Tab Tin nhắn của trang admin: mọi chủ đề, trả lời trong cùng chủ đề, đóng / mở lại. */
@Controller("api/acmeemca/kratos/support")
@UseGuards(AdminGuard)
export class SupportAdminController {
  constructor(
    private readonly support: SupportService,
    private readonly admin: AdminService,
  ) {}

  /** Query: status=open|closed (trống: tất cả), userId. */
  @Get("threads")
  list(@Query() q: { status?: string; userId?: string }) {
    return this.support.adminList({ status: q.status || undefined, userId: intOrNull(q.userId) });
  }

  @Get("unread")
  async unread() {
    return { unread: await this.support.adminUnread() };
  }

  @Get("threads/:id")
  get(@Param("id", ParseIntPipe) id: number) {
    return this.support.adminGet(id);
  }

  @Post("threads/:id/messages")
  @HttpCode(200)
  async send(@Param("id", ParseIntPipe) id: number, @Body() body: unknown, @Req() req: Request) {
    const out = await this.support.adminSend(id, body);
    const text = obj(body).body;
    await this.admin.audit("support.reply", `support:${id}`, { body: typeof text === "string" ? text.slice(0, 200) : null }, clientIp(req));
    return out;
  }

  /** Body: { status: "open" | "closed" }. */
  @Patch("threads/:id")
  async setStatus(@Param("id", ParseIntPipe) id: number, @Body() body: unknown, @Req() req: Request) {
    const out = await this.support.adminSetStatus(id, body);
    await this.admin.audit("support.status", `support:${id}`, { status: obj(body).status ?? null }, clientIp(req));
    return out;
  }
}
