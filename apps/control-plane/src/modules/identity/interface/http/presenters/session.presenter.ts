import type { IIssuedSession } from "../../../application/ports/use-cases/issue-session.use-case.port.ts";
import type { User } from "../../../domain/entities/user.entity.ts";
import type { ISessionResponse } from "../../../../../shared/interface/http/responses/session.response.ts";
import { toUserResponse } from "./user.presenter.ts";

export function toSessionResponse(
  user: User,
  session: IIssuedSession,
  now: Date,
): ISessionResponse {
  const remainingMs = session.accessToken.expiresAt.getTime() - now.getTime();
  return {
    user: toUserResponse(user),
    accessToken: session.accessToken.token,
    tokenType: "Bearer",
    expiresIn: Math.max(0, Math.floor(remainingMs / 1000)),
  };
}
