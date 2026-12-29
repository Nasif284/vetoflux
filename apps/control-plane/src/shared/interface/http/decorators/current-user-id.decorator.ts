import { createParamDecorator, type ExecutionContext } from "@nestjs/common";
import { UserId } from "../../../domain/value-objects/user-id.value-object.ts";
import type { IPrincipal } from "../guards/authentication.guard.ts";

export function currentUserIdOf(request: { principal?: IPrincipal }): UserId {
  if (request.principal === undefined) {
    throw new Error("@CurrentUserId used on a route without an authenticated principal");
  }
  return UserId.create(request.principal.userId);
}

export const CurrentUserId = createParamDecorator(
  (_data: unknown, context: ExecutionContext): UserId =>
    currentUserIdOf(context.switchToHttp().getRequest<{ principal?: IPrincipal }>()),
);
