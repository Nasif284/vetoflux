import type { User } from "../../domain/entities/user.entity.ts";
import type { IRegisteredInvitedUser } from "../ports/use-cases/register-invited-user.use-case.port.ts";

export function toRegisteredInvitedUser(user: User): IRegisteredInvitedUser {
  return {
    userId: user.id.value,
    email: user.email.value,
    displayName: user.displayName.value,
    emailVerifiedAt: user.emailVerifiedAt,
  };
}
