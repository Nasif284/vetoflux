import type { IHttpClient } from "../../../shared/api-client/http-client.ts";
import { cleanReturnPath } from "../../../shared/lib/return-path.ts";
import type {
  CompleteSignUpRequest,
  ForgotPasswordRequest,
  InviteSignUpRequest,
  ResetPasswordRequest,
  ISessionData,
  SessionResponse,
  SignInRequest,
  StartSignUpRequest,
} from "../interfaces/auth.interfaces.ts";
import type { CompleteSignUpFormValues } from "../validators/complete-sign-up.schema.ts";
import type { ForgotPasswordFormValues } from "../validators/forgot-password.schema.ts";
import type { InviteSignUpFormValues } from "../validators/invite-sign-up.schema.ts";
import type { ResetPasswordFormValues } from "../validators/reset-password.schema.ts";
import type { SignInFormValues } from "../validators/sign-in.schema.ts";
import type { SignUpFormValues } from "../validators/sign-up.schema.ts";

export function toSessionData(response: SessionResponse): ISessionData {
  return {
    accessToken: response.accessToken,
    expiresIn: response.expiresIn,
    user: {
      id: response.user.id,
      email: response.user.email,
      displayName: response.user.displayName,
      emailVerifiedAt: response.user.emailVerifiedAt,
    },
  };
}

export function buildGoogleStartUrl(apiBaseUrl: string, returnTo: string): string {
  const cleanTarget = cleanReturnPath(returnTo);
  return `${apiBaseUrl}/api/v1/auth/google/start?returnTo=${encodeURIComponent(cleanTarget)}`;
}

export function createAuthService(http: IHttpClient) {
  return {
    async signIn(values: SignInFormValues): Promise<ISessionData> {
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

    async forgotPassword(values: ForgotPasswordFormValues): Promise<string> {
      // forgotPasswordSchema has already trimmed the email.
      const email = values.email;
      const body: ForgotPasswordRequest = { email };
      await http.request<undefined>("/api/v1/auth/password/forgot", {
        method: "POST",
        body,
      });
      return email;
    },

    async resetPassword(token: string, values: ResetPasswordFormValues): Promise<void> {
      const body: ResetPasswordRequest = { token, password: values.password };
      await http.request<undefined>("/api/v1/auth/password/reset", {
        method: "POST",
        body,
      });
    },

    async completeSignUp(token: string, values: CompleteSignUpFormValues): Promise<ISessionData> {
      const body: CompleteSignUpRequest = {
        token,
        password: values.password,
        displayName: values.displayName.trim(),
      };
      const response = await http.request<SessionResponse>("/api/v1/auth/signup/complete", {
        method: "POST",
        body,
      });
      return toSessionData(response);
    },

    async inviteSignUp(token: string, values: InviteSignUpFormValues): Promise<ISessionData> {
      const body: InviteSignUpRequest = {
        token,
        password: values.password,
        displayName: values.displayName.trim(),
      };
      const response = await http.request<SessionResponse>("/api/v1/auth/invite-signup", {
        method: "POST",
        body,
      });
      return toSessionData(response);
    },
  };
}

export type AuthService = ReturnType<typeof createAuthService>;
