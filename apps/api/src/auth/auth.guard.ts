import { createParamDecorator, Injectable, UnauthorizedException, type CanActivate, type ExecutionContext } from "@nestjs/common";
import type { Request } from "express";
import { AuthService, type AuthedUser } from "./auth.service.js";

type AuthedRequest = Request & { user?: AuthedUser };

/** Chỉ cho request đã đăng nhập; gắn người dùng vào req.user. */
@Injectable()
export class UserGuard implements CanActivate {
  constructor(private readonly auth: AuthService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<AuthedRequest>();
    const user = await this.auth.fromRequest(req);
    if (!user) throw new UnauthorizedException({ statusCode: 401, code: "E_SIGNED_OUT", message: "Chưa đăng nhập" });
    req.user = user;
    return true;
  }
}

/** Người dùng hiện tại (dùng sau UserGuard). */
export const CurrentUser = createParamDecorator((_: unknown, context: ExecutionContext): AuthedUser => {
  const user = context.switchToHttp().getRequest<AuthedRequest>().user;
  if (!user) throw new UnauthorizedException("Chưa đăng nhập");
  return user;
});
