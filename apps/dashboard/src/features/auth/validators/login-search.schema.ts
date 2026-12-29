import { z } from "zod";
import { cleanReturnPath } from "../../../shared/lib/return-path.ts";
import { OAUTH_LOGIN_ERROR_CODES, type OAuthLoginErrorCode } from "../messages/auth.messages.ts";

const oauthErrorSchema = z.enum(OAUTH_LOGIN_ERROR_CODES);

export interface ILoginSearch {
  readonly returnTo: string;
  readonly oauthError: OAuthLoginErrorCode | undefined;
}

export function parseLoginSearch(searchParams: URLSearchParams): ILoginSearch {
  const returnTo = cleanReturnPath(searchParams.get("return_to"));
  const rawError = searchParams.get("error");
  const parsedError = oauthErrorSchema.safeParse(rawError);

  return {
    returnTo,
    oauthError: parsedError.success ? parsedError.data : undefined,
  };
}
