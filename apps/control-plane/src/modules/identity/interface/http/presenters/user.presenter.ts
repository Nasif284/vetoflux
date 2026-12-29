import type { User } from "../../../domain/entities/user.entity.ts";
import type { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";
import type { IUserResponse } from "../../../../../shared/interface/http/responses/session.response.ts";

export function toPublicUserId(id: UserId): string {
  return `usr_${id.value.replaceAll("-", "").toLowerCase()}`;
}

export function toUserResponse(user: User): IUserResponse {
  return {
    id: toPublicUserId(user.id),
    email: user.email.value,
    displayName: user.displayName.value,
    emailVerifiedAt: user.emailVerifiedAt.toISOString(),
  };
}
