import { createParamDecorator, type ExecutionContext } from "@nestjs/common";
import type { Principal } from "../guards/authentication.guard.ts";

/** The principal AuthenticationGuard set; throws (500) if none, which means a @Public route bug. */
export const CurrentPrincipal = createParamDecorator(
  (_data: unknown, context: ExecutionContext): Principal => {
    const request = context.switchToHttp().getRequest<{ principal?: Principal }>();
    if (request.principal === undefined) {
      throw new Error("@CurrentPrincipal used on a route without an authenticated principal");
    }
    return request.principal;
  },
);
