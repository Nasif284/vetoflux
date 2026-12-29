import type { IIssuedSession } from "./issue-session.use-case.port.ts";
import type { User } from "../../../domain/entities/user.entity.ts";
import type { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";

export interface IRefreshSessionInput {
  refreshToken: string | null;
  ip: string | null;
  userAgent: string | null;
}

export interface IRefreshSessionResult {
  userId: UserId;
  user: User;
  session: IIssuedSession;
}

export interface IRefreshSession {
  execute(input: IRefreshSessionInput): Promise<IRefreshSessionResult>;
}

export const REFRESH_SESSION = Symbol("RefreshSession");
