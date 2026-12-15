import { createParamDecorator, type ExecutionContext } from "@nestjs/common";
import { UserId } from "../../../domain/value-objects/user-id.value-object.ts";
import type { Principal } from "../guards/authentication.guard.ts";

/** The signed-in user's id; throws (500) if none, which means a public route asked for it. */
export function currentUserIdOf(request: { principal?: Principal }): UserId {
  if (request.principal === undefined) {
    throw new Error("@CurrentUserId used on a route without an authenticated principal");
  }
  return UserId.create(request.principal.userId);
}

/** The signed-in user's id as a `UserId`. */
export const CurrentUserId = createParamDecorator(
  (_data: unknown, context: ExecutionContext): UserId =>
    currentUserIdOf(context.switchToHttp().getRequest<{ principal?: Principal }>()),
);
