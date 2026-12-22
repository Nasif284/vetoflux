import type { components } from "../../../shared/api-client/schema.gen.ts";

export type CompleteSignUpRequest = components["schemas"]["CompleteSignUpRequest"];
export type ForgotPasswordRequest = components["schemas"]["ForgotPasswordRequest"];
export type InviteSignUpRequest = components["schemas"]["InviteSignUpRequest"];
export type ResetPasswordRequest = components["schemas"]["ResetPasswordRequest"];
export type SessionResponse = components["schemas"]["SessionResponse"];
export type SignInRequest = components["schemas"]["SignInRequest"];
export type StartSignUpRequest = components["schemas"]["StartSignUpRequest"];

export interface SignedInUser {
  readonly id: string;
  readonly email: string;
  readonly displayName: string;
  readonly emailVerifiedAt: string;
}

export interface SessionData {
  readonly accessToken: string;
  readonly expiresIn: number;
  readonly user: SignedInUser;
}

export type UnauthenticatedReason = "none" | "signed-out" | "session-ended";

export type SessionState =
  | { readonly status: "unknown" }
  | { readonly status: "booting" }
  | { readonly status: "authenticated"; readonly session: SessionData }
  | { readonly status: "unauthenticated"; readonly reason: UnauthenticatedReason }
  | { readonly status: "boot-failed" };
