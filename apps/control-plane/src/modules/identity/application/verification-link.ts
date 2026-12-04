/**
 * The emailed link `{DASHBOARD_ORIGIN}/verify-email?token=…` (spec Q12). `URL` encodes the
 * token safely. The dashboard sends the token back in a POST body, so it never reaches S4 in
 * a query string that could be logged.
 */
export function verificationUrl(dashboardOrigin: string, token: string): string {
  const url = new URL("/verify-email", dashboardOrigin);
  url.searchParams.set("token", token);
  return url.toString();
}
