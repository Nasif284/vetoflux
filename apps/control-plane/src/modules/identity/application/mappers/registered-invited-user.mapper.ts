import type { User } from "../../domain/entities/user.entity.ts";
import type { RegisteredInvitedUser } from "../ports/use-cases/register-invited-user.use-case.port.ts";

export function toRegisteredInvitedUser(user: User): RegisteredInvitedUser {
  return {
    userId: user.id.value,
    email: user.email.value,
    displayName: user.displayName.value,
    emailVerifiedAt: user.emailVerifiedAt,
  };
}
