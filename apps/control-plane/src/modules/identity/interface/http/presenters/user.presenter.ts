import type { User } from "../../../domain/entities/user.entity.ts";
import type { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";
import type { UserResponse } from "../schemas/session.response.ts";

// `usr_` + the UUID's 32 hex digits, lowercase and without dashes (spec §12 Q14).
export function toPublicUserId(id: UserId): string {
  return `usr_${id.value.replaceAll("-", "").toLowerCase()}`;
}

// Security: fields are listed one by one, so a new field on User never reaches a response
// by accident (password hash, security stamp, lock counters).
export function toUserResponse(user: User): UserResponse {
  return {
    id: toPublicUserId(user.id),
    email: user.email.value,
    display_name: user.displayName.value,
    email_verified_at: user.emailVerifiedAt.toISOString(),
  };
}
