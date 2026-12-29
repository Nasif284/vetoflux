import type { IIssuedSession } from "./issue-session.use-case.port.ts";
import type { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";

export interface ICompleteGoogleSignInInput {
  code: string;
  state: string;
  iss?: string | null;
  sealedState: string | null;
  ip: string | null;
  userAgent: string | null;
}

export interface ICompleteGoogleSignInResult {
  userId: UserId;
  session: IIssuedSession;
  returnTo: string;
}

export interface ICompleteGoogleSignIn {
  execute(input: ICompleteGoogleSignInInput): Promise<ICompleteGoogleSignInResult>;
}

export const COMPLETE_GOOGLE_SIGN_IN = Symbol("CompleteGoogleSignIn");
