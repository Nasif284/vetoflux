import type { HttpClient } from "../../../shared/api-client/http-client.ts";
import { cleanReturnPath } from "../../../shared/lib/return-path.ts";
import type {
  CompleteSignUpRequest,
  SessionData,
  SessionResponse,
  SignInRequest,
  StartSignUpRequest,
} from "../interfaces/auth.interfaces.ts";
import type { CompleteSignUpFormValues } from "../validators/complete-sign-up.schema.ts";
import type { SignInFormValues } from "../validators/sign-in.schema.ts";
import type { SignUpFormValues } from "../validators/sign-up.schema.ts";

export function toSessionData(response: SessionResponse): SessionData {
  return {
    accessToken: response.access_token,
    expiresIn: response.expires_in,
    user: {
      id: response.user.id,
      email: response.user.email,
      displayName: response.user.display_name,
      emailVerifiedAt: response.user.email_verified_at,
    },
  };
}

export function buildGoogleStartUrl(apiBaseUrl: string, returnTo: string): string {
  const cleanTarget = cleanReturnPath(returnTo);
  return `${apiBaseUrl}/api/v1/auth/google/start?return_to=${encodeURIComponent(cleanTarget)}`;
}

export function createAuthService(http: HttpClient) {
  return {
    async signIn(values: SignInFormValues): Promise<SessionData> {
      const body: SignInRequest = {
        email: values.email.trim(),
        password: values.password,
      };
      const response = await http.request<SessionResponse>("/api/v1/auth/login", {
        method: "POST",
        body,
      });
      return toSessionData(response);
    },

    async startSignUp(values: SignUpFormValues): Promise<string> {
      const email = values.email.trim();
      const body: StartSignUpRequest = { email };
      await http.request<undefined>("/api/v1/auth/signup/start", {
        method: "POST",
        body,
      });
      return email;
    },

    async completeSignUp(token: string, values: CompleteSignUpFormValues): Promise<SessionData> {
      const body: CompleteSignUpRequest = {
        token,
        password: values.password,
        display_name: values.displayName.trim(),
      };
      const response = await http.request<SessionResponse>("/api/v1/auth/signup/complete", {
        method: "POST",
        body,
      });
      return toSessionData(response);
    },
  };
}

export type AuthService = ReturnType<typeof createAuthService>;
