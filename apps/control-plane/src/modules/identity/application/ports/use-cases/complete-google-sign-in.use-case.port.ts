import type { IssuedSession } from "./issue-session.use-case.port.ts";
import type { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";

export interface CompleteGoogleSignInInput {
  /** The `code` query parameter of Google's redirect. */
  code: string;
  /** The `state` query parameter of Google's redirect. */
  state: string;
  /** The `iss` query parameter of Google's redirect (RFC 9207), or null when absent. */
  iss?: string | null;
  /** The state cookie, or null when the browser sent none. */
  sealedState: string | null;
  ip: string | null;
  userAgent: string | null;
}

export interface CompleteGoogleSignInResult {
  userId: UserId;
  session: IssuedSession;
  /** The dashboard path sealed at the start, already checked by `ReturnPath`. */
  returnTo: string;
}

export interface CompleteGoogleSignIn {
  execute(input: CompleteGoogleSignInInput): Promise<CompleteGoogleSignInResult>;
}

export const COMPLETE_GOOGLE_SIGN_IN = Symbol("CompleteGoogleSignIn");
