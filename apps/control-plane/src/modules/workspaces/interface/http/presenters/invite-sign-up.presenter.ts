import type { SessionResponse } from "../../../../../shared/interface/http/responses/session.response.ts";
import type { SignUpWithInviteResult } from "../../../application/ports/use-cases/invites/sign-up-with-invite.use-case.port.ts";
import { toPublicUserId } from "./member.presenter.ts";

export function toInviteSignUpResponse(result: SignUpWithInviteResult, now: Date): SessionResponse {
  const { user, session } = result;
  const remainingMs = session.accessToken.expiresAt.getTime() - now.getTime();
  return {
    user: {
      id: toPublicUserId(user.userId),
      email: user.email,
      displayName: user.displayName,
      emailVerifiedAt: user.emailVerifiedAt.toISOString(),
    },
    accessToken: session.accessToken.token,
    tokenType: "Bearer",
    expiresIn: Math.max(0, Math.floor(remainingMs / 1000)),
  };
}
