import { z } from "zod";
import { cleanReturnPath } from "../../../shared/lib/return-path.ts";
import type { OAuthLoginErrorCode } from "../messages/auth.messages.ts";

const oauthErrorSchema = z.enum([
  "VF_OAUTH_STATE_INVALID",
  "VF_OAUTH_EMAIL_UNVERIFIED",
  "VF_DEPENDENCY_UNAVAILABLE",
  "VF_UNAUTHENTICATED",
]);

export interface LoginSearch {
  readonly returnTo: string;
  readonly oauthError: OAuthLoginErrorCode | undefined;
}

export function parseLoginSearch(searchParams: URLSearchParams): LoginSearch {
  const returnTo = cleanReturnPath(searchParams.get("return_to"));
  const rawError = searchParams.get("error");
  const parsedError = oauthErrorSchema.safeParse(rawError);

  return {
    returnTo,
    oauthError: parsedError.success ? parsedError.data : undefined,
  };
}
