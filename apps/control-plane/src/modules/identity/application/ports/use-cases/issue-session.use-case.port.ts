import type { IdentityRepositories } from "../services/identity-transaction.port.ts";
import type { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";

export interface IssueSessionInput {
  userId: UserId;
  ip: string | null;
  userAgent: string | null;
  /** The caller's open transaction, so the new token row commits or rolls back with its work. */
  repositories: IdentityRepositories;
}

export interface IssuedSession {
  familyId: string;
  refreshToken: { value: string; expiresAt: Date };
  accessToken: { token: string; expiresAt: Date };
}

export interface IssueSession {
  execute(input: IssueSessionInput): Promise<IssuedSession>;
}

export const ISSUE_SESSION = Symbol("IssueSession");
