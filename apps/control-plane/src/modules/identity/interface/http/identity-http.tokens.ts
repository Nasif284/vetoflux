// Dependency-injection tokens for the identity HTTP layer. Every injection names its token with
// @Inject(TOKEN): S4 has no emitDecoratorMetadata, so Nest never reads constructor types
// (spec s4-sign-in Q2).

export const SIGN_UP = Symbol("SIGN_UP");
export const SIGN_IN_WITH_PASSWORD = Symbol("SIGN_IN_WITH_PASSWORD");
export const REFRESH_SESSION = Symbol("REFRESH_SESSION");
export const SIGN_OUT = Symbol("SIGN_OUT");
export const VERIFY_EMAIL = Symbol("VERIFY_EMAIL");
export const RESEND_VERIFICATION_EMAIL = Symbol("RESEND_VERIFICATION_EMAIL");

/** Settings the auth routes need from config. */
export const AUTH_HTTP_CONFIG = Symbol("AUTH_HTTP_CONFIG");

export interface AuthHttpConfig {
  /** DASHBOARD_ORIGIN: the only Origin allowed on cookie-using routes, e.g. http://localhost:5173. */
  readonly dashboardOrigin: string;
}
