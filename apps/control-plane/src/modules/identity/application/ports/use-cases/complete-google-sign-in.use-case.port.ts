import type { IssuedSession } from "./issue-session.use-case.port.ts";
import type { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";

export interface CompleteGoogleSignInInput {
  code: string;
  state: string;
  iss?: string | null;
  sealedState: string | null;
  ip: string | null;
  userAgent: string | null;
}

export interface CompleteGoogleSignInResult {
  userId: UserId;
  session: IssuedSession;
  returnTo: string;
}

export interface CompleteGoogleSignIn {
  execute(input: CompleteGoogleSignInInput): Promise<CompleteGoogleSignInResult>;
}

export const COMPLETE_GOOGLE_SIGN_IN = Symbol("CompleteGoogleSignIn");
