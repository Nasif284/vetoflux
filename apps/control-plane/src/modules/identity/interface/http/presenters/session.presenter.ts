import type { IssuedSession } from "../../../application/ports/use-cases/issue-session.use-case.port.ts";
import type { User } from "../../../domain/entities/user.entity.ts";
import type { SessionResponse } from "../schemas/session.response.ts";
import { toUserResponse } from "./user.presenter.ts";

// The response body for signup, login and refresh. Leaves out the refresh token on purpose.
export function toSessionResponse(user: User, session: IssuedSession, now: Date): SessionResponse {
  const remainingMs = session.accessToken.expiresAt.getTime() - now.getTime();
  return {
    user: toUserResponse(user),
    accessToken: session.accessToken.token,
    tokenType: "Bearer",
    expiresIn: Math.max(0, Math.floor(remainingMs / 1000)),
  };
}
