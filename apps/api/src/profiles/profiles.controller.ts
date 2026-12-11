import { Body, Controller, Delete, Get, Param, Put, UseGuards } from "@nestjs/common";
import { CurrentUser, UserGuard } from "../auth/auth.guard.js";
import type { AuthedUser } from "../auth/auth.service.js";
import { ProfilesService } from "./profiles.service.js";

/** Key API của người dùng đang đăng nhập. Không endpoint nào trả key nguyên văn, chỉ trả 4 ký tự cuối. */
@Controller("api/profile")
@UseGuards(UserGuard)
export class ProfilesController {
  constructor(private readonly profiles: ProfilesService) {}

  @Get()
  get(@CurrentUser() user: AuthedUser) {
    return this.profiles.get(user.id);
  }

  /** Thêm / sửa key: body `{ value }`. */
  @Put("keys/:key")
  setKey(@CurrentUser() user: AuthedUser, @Param("key") key: string, @Body() body: unknown) {
    return this.profiles.setKey(user.id, key, body);
  }

  @Delete("keys/:key")
  deleteKey(@CurrentUser() user: AuthedUser, @Param("key") key: string) {
    return this.profiles.deleteKey(user.id, key);
  }
}
