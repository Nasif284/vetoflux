import type { IIdentityRepositories } from "../services/identity-transaction.port.ts";
import type { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";

export interface IIssueSessionInput {
  userId: UserId;
  ip: string | null;
  userAgent: string | null;
  repositories: IIdentityRepositories;
}

export interface IIssuedSession {
  familyId: string;
  refreshToken: { value: string; expiresAt: Date };
  accessToken: { token: string; expiresAt: Date };
}

export interface IIssueSession {
  execute(input: IIssueSessionInput): Promise<IIssuedSession>;
}

export const ISSUE_SESSION = Symbol("IssueSession");
