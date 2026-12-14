import type { IssuedSession } from "./issue-session.use-case.port.ts";
import type { User } from "../../../domain/entities/user.entity.ts";
import type { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";

export interface RefreshSessionInput {
  /** The refresh cookie's value; null when the request had no cookie. */
  refreshToken: string | null;
  ip: string | null;
  userAgent: string | null;
}

export interface RefreshSessionResult {
  userId: UserId;
  /** The user's current state, read during this rotation. */
  user: User;
  /** The same family as before, with a new refresh token and a new access token. */
  session: IssuedSession;
}

export interface RefreshSession {
  execute(input: RefreshSessionInput): Promise<RefreshSessionResult>;
}

export const REFRESH_SESSION = Symbol("RefreshSession");
