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
