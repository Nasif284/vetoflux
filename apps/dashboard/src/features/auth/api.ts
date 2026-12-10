import { ApiError } from "../../shared/api-client/api-error.ts";
import type { HttpClient } from "../../shared/api-client/http-client.ts";
import type { components } from "../../shared/api-client/schema.gen.ts";
import { cleanReturnPath } from "../../shared/lib/return-path.ts";
import { getSignInErrorCopy, type DisplayError } from "./error-messages.ts";
import type { SessionData } from "./model.ts";
import type { SignInFormValues } from "./schemas/sign-in.schema.ts";
import { toSessionData } from "./session/refresh-coordinator.ts";

type SessionResponse = components["schemas"]["SessionResponse"];
type SignInRequest = components["schemas"]["SignInRequest"];

export async function signInWithPassword(
  httpClient: HttpClient,
  values: SignInFormValues,
): Promise<SessionData> {
  const body: SignInRequest = {
    email: values.email.trim(),
    password: values.password,
  };
  const response = await httpClient.request<SessionResponse>("/api/v1/auth/login", {
    method: "POST",
    body,
  });
  return toSessionData(response);
}

export function buildGoogleStartUrl(apiBaseUrl: string, returnTo: string): string {
  const cleanTarget = cleanReturnPath(returnTo);
  return `${apiBaseUrl}/api/v1/auth/google/start?return_to=${encodeURIComponent(cleanTarget)}`;
}

export function mapSignInError(error: unknown): DisplayError {
  if (error instanceof ApiError) {
    return getSignInErrorCopy(error.code, error.retryAfterSeconds, error.requestId);
  }
  return { title: "Can't reach Vetoflux", message: "Check your connection, then try again." };
}
