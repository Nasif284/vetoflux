import type { User } from "../../domain/entities/user.entity.ts";
import type { GetUserProfileResult } from "../ports/use-cases/get-user-profile.use-case.port.ts";

export function toUserProfile(user: User): GetUserProfileResult {
  return {
    userId: user.id.value,
    email: user.email.value,
    displayName: user.displayName.value,
    version: user.version,
  };
}
