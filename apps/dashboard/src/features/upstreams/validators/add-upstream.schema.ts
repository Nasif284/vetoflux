import { z } from "zod";
import { AuthTypes } from "../constants/auth-types.ts";
import { PROVIDER_DEFAULTS, Providers } from "../constants/providers.ts";
import { RemoteTransports, STDIO } from "../constants/transports.ts";
import { UpstreamKinds } from "../constants/upstream-kinds.ts";
import type {
  IAddUpstreamInput,
  ITestConnectionInput,
  IUpstreamAuthInput,
  UpstreamKind,
} from "../interfaces/upstreams.interfaces.ts";
import { UPSTREAM_FIELD_COPY } from "../messages/upstream-field.messages.ts";
import {
  baseUrlProblems,
  credentialFieldsSchema,
  credentialProblems,
  EMPTY_CREDENTIAL,
  type IFieldProblem,
  headerNameProblems,
  toAuthInput,
} from "./upstream-fields.schema.ts";

export const UPSTREAM_NAME_PATTERN = /^[a-z0-9_-]{2,50}$/;

const formSchema = credentialFieldsSchema.extend({
  kind: z.enum(UpstreamKinds),
  name: z.string().regex(UPSTREAM_NAME_PATTERN, UPSTREAM_FIELD_COPY.name),
  provider: z.enum(Providers),
  transport: z.enum(RemoteTransports),
  baseUrl: z.string(),
  authType: z.enum(AuthTypes),
  authHeaderName: z.string(),
});

/** What the inputs hold, for every kind; once parsed they are an `IAddUpstreamInput`. */
export type AddUpstreamFormValues = z.infer<typeof formSchema>;
export type AddUpstreamField = keyof AddUpstreamFormValues;

/** Fresh values for one kind: a credential typed for another kind never moves along. */
export function emptyAddUpstreamForm(kind: UpstreamKind, name = ""): AddUpstreamFormValues {
  const provider = Providers.OPENAI;
  return {
    ...EMPTY_CREDENTIAL,
    kind,
    name,
    provider,
    transport: RemoteTransports.STREAMABLE_HTTP,
    baseUrl: kind === UpstreamKinds.LLM_PROVIDER ? PROVIDER_DEFAULTS[provider].baseUrl : "",
    authType: AuthTypes.BEARER,
    authHeaderName: "",
  };
}

function authInputOf(values: AddUpstreamFormValues): IUpstreamAuthInput {
  if (values.kind === UpstreamKinds.LLM_PROVIDER) {
    const { authType, authHeaderName = "" } = PROVIDER_DEFAULTS[values.provider];
    return toAuthInput(authType, authHeaderName, values);
  }
  return toAuthInput(values.authType, values.authHeaderName, values);
}

function problemsOf(values: AddUpstreamFormValues): IFieldProblem<AddUpstreamField>[] {
  switch (values.kind) {
    case UpstreamKinds.MCP_LOCAL:
      return [];
    case UpstreamKinds.LLM_PROVIDER:
      return [
        ...baseUrlProblems(values.baseUrl),
        ...credentialProblems(PROVIDER_DEFAULTS[values.provider].authType, values),
      ];
    case UpstreamKinds.MCP_REMOTE:
      return [
        ...baseUrlProblems(values.baseUrl),
        ...headerNameProblems(values.authType, values.authHeaderName),
        ...credentialProblems(values.authType, values),
      ];
  }
}

export function toTestConnectionInput(values: AddUpstreamFormValues): ITestConnectionInput {
  return {
    baseUrl: values.baseUrl.trim(),
    transport: values.transport,
    ...authInputOf(values),
  };
}

function toAddUpstreamInput(values: AddUpstreamFormValues): IAddUpstreamInput {
  const { kind, name } = values;
  switch (kind) {
    case UpstreamKinds.MCP_LOCAL:
      return { name, kind, transport: STDIO, authType: AuthTypes.NONE };
    case UpstreamKinds.LLM_PROVIDER:
      return {
        name,
        kind,
        provider: values.provider,
        baseUrl: values.baseUrl.trim(),
        ...authInputOf(values),
      };
    case UpstreamKinds.MCP_REMOTE:
      return { name, kind, ...toTestConnectionInput(values) };
  }
}

export const addUpstreamSchema = formSchema
  .superRefine((values, ctx) => {
    for (const { field, message } of problemsOf(values)) {
      ctx.addIssue({ code: "custom", path: [field], message });
    }
  })
  .transform(toAddUpstreamInput);
