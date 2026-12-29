import { z } from "zod";
import { AuthTypes } from "../constants/auth-types.ts";
import type { AuthType, IUpstreamAuthInput } from "../interfaces/upstreams.interfaces.ts";
import { UPSTREAM_FIELD_COPY, urlCopy } from "../messages/upstream-field.messages.ts";

const HEADER_NAME_PATTERN = /^[!#$%&'*+.^_`|~0-9A-Za-z-]{1,64}$/;

/** What the credential inputs hold; the forms empty them when they hide them. */
export const credentialFieldsSchema = z.object({
  secret: z.string(),
  username: z.string(),
  password: z.string(),
});

export type CredentialFormValues = z.infer<typeof credentialFieldsSchema>;
export type CredentialField = keyof CredentialFormValues;

export const EMPTY_CREDENTIAL: CredentialFormValues = { secret: "", username: "", password: "" };

/** The credential inputs that an auth type shows. */
export function credentialFieldsOf(authType: AuthType): readonly CredentialField[] {
  switch (authType) {
    case AuthTypes.NONE:
      return [];
    case AuthTypes.BASIC:
      return ["username", "password"];
    case AuthTypes.BEARER:
    case AuthTypes.CUSTOM_HEADER:
      return ["secret"];
  }
}

export interface IFieldProblem<TField extends string> {
  readonly field: TField;
  readonly message: string;
}

export function credentialProblems(
  authType: AuthType,
  values: CredentialFormValues,
): IFieldProblem<CredentialField>[] {
  return credentialFieldsOf(authType)
    .filter((field) => values[field] === "")
    .map((field) => ({ field, message: UPSTREAM_FIELD_COPY.credentialRequired }));
}

export function headerNameProblems(
  authType: AuthType,
  authHeaderName: string,
): IFieldProblem<"authHeaderName">[] {
  return authType === AuthTypes.CUSTOM_HEADER && !HEADER_NAME_PATTERN.test(authHeaderName.trim())
    ? [{ field: "authHeaderName", message: UPSTREAM_FIELD_COPY.headerName }]
    : [];
}

/** The checks a browser can do; the server also refuses private addresses. */
export function baseUrlProblems(raw: string): IFieldProblem<"baseUrl">[] {
  const text = raw.trim();
  const rule = baseUrlRule(text);
  return rule === null ? [] : [{ field: "baseUrl", message: urlCopy(rule) }];
}

function baseUrlRule(text: string): string | null {
  if (!/^https:\/\//i.test(text)) {
    return "https_only";
  }
  if (!URL.canParse(text)) {
    return "format";
  }
  const url = new URL(text);
  const hasExtras =
    url.username !== "" || url.password !== "" || text.includes("?") || text.includes("#");
  return hasExtras ? "not_allowed" : null;
}

export function toAuthInput(
  authType: AuthType,
  authHeaderName: string,
  values: CredentialFormValues,
): IUpstreamAuthInput {
  switch (authType) {
    case AuthTypes.NONE:
      return { authType };
    case AuthTypes.BASIC:
      return { authType, credential: { username: values.username, password: values.password } };
    case AuthTypes.BEARER:
      return { authType, credential: { secret: values.secret } };
    case AuthTypes.CUSTOM_HEADER:
      return {
        authType,
        authHeaderName: authHeaderName.trim(),
        credential: { secret: values.secret },
      };
  }
}
