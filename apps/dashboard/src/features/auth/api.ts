import { ApiError } from "../../shared/api-client/api-error.ts";
import type { HttpClient } from "../../shared/api-client/http-client.ts";
import type { components } from "../../shared/api-client/schema.gen.ts";
import { cleanReturnPath } from "../../shared/lib/return-path.ts";
import { getSignInErrorCopy, getSignUpErrorCopy, type DisplayError } from "./error-messages.ts";
import type { SessionData } from "./model.ts";
import type { SignInFormValues } from "./schemas/sign-in.schema.ts";
import type { SignUpFormValues } from "./schemas/sign-up.schema.ts";
import { toSessionData } from "./session/refresh-coordinator.ts";

type SessionResponse = components["schemas"]["SessionResponse"];
type SignInRequest = components["schemas"]["SignInRequest"];
type StartSignUpRequest = components["schemas"]["StartSignUpRequest"];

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

export async function startSignUp(
  httpClient: HttpClient,
  values: SignUpFormValues,
): Promise<string> {
  const email = values.email.trim();
  const body: StartSignUpRequest = { email };
  await httpClient.request<undefined>("/api/v1/auth/signup/start", {
    method: "POST",
    body,
  });
  return email;
}

export interface SignUpErrorResult {
  readonly emailError?: string;
  readonly bannerError?: DisplayError;
}

export function mapSignUpError(error: unknown): SignUpErrorResult {
  if (error instanceof ApiError) {
    if (
      error.code === "VF_VALIDATION_FAILED" &&
      error.details.some((detail) => detail.field === "email")
    ) {
      return { emailError: "Enter a valid work email." };
    }
    return {
      bannerError: getSignUpErrorCopy(error.code, error.retryAfterSeconds, error.requestId),
    };
  }
  return {
    bannerError: {
      title: "Can't reach Vetoflux",
      message: "Check your connection, then try again.",
    },
  };
}
