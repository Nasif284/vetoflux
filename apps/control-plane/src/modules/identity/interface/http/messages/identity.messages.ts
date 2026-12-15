// The `message` of each successful answer; errors carry theirs from identity.errors.ts.
export const IdentityMessages = Object.freeze({
  // Security: one wording whether or not the email has an account.
  SIGN_UP_STARTED: "If this email can be used, a sign-up link is on its way.",
  SIGN_UP_COMPLETED: "Account created.",
  SIGNED_IN: "Signed in.",
  SESSION_REFRESHED: "Session refreshed.",
  SIGNED_OUT: "Signed out.",
} as const);
