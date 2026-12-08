import { createParamDecorator, type ExecutionContext } from "@nestjs/common";
import type { Principal } from "../guards/authentication.guard.ts";

/**
 * The signed-in principal that AuthenticationGuard set. Throws (a 500) if there is none: that
 * means the decorator is on a @Public route, a bug, and must never reach a handler as undefined.
 */
export const CurrentPrincipal = createParamDecorator(
  (_data: unknown, context: ExecutionContext): Principal => {
    const request = context.switchToHttp().getRequest<{ principal?: Principal }>();
    if (request.principal === undefined) {
      throw new Error("@CurrentPrincipal used on a route without an authenticated principal");
    }
    return request.principal;
  },
);
