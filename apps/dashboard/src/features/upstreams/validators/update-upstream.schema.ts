import { z } from "zod";
import { RemoteTransports } from "../constants/transports.ts";
import { UpstreamKinds } from "../constants/upstream-kinds.ts";
import type { IUpstreamChanges, IUpstreamSummary } from "../interfaces/upstreams.interfaces.ts";
import {
  baseUrlProblems,
  credentialFieldsSchema,
  credentialProblems,
  EMPTY_CREDENTIAL,
  toAuthInput,
} from "./upstream-fields.schema.ts";

const formSchema = credentialFieldsSchema.extend({
  transport: z.enum(RemoteTransports),
  baseUrl: z.string(),
});

/** What the inputs hold; once parsed they are the `IUpstreamChanges`, maybe none. */
export type UpdateUpstreamFormValues = z.infer<typeof formSchema>;
export type UpdateUpstreamField = keyof UpdateUpstreamFormValues;

export function toUpdateUpstreamFormValues(upstream: IUpstreamSummary): UpdateUpstreamFormValues {
  return {
    ...EMPTY_CREDENTIAL,
    transport:
      upstream.transport === RemoteTransports.SSE
        ? RemoteTransports.SSE
        : RemoteTransports.STREAMABLE_HTTP,
    baseUrl: upstream.baseUrl ?? "",
  };
}

export function isUrlChanged(upstream: IUpstreamSummary, baseUrl: string): boolean {
  return baseUrl.trim() !== (upstream.baseUrl ?? "");
}

export function updateUpstreamSchema(upstream: IUpstreamSummary) {
  return formSchema
    .superRefine((values, ctx) => {
      if (!isUrlChanged(upstream, values.baseUrl)) {
        return;
      }
      // Security: a saved credential never goes to a new address, so it is asked for again.
      const problems = [
        ...baseUrlProblems(values.baseUrl),
        ...credentialProblems(upstream.authType, values),
      ];
      for (const { field, message } of problems) {
        ctx.addIssue({ code: "custom", path: [field], message });
      }
    })
    .transform((values): IUpstreamChanges => {
      const transportChanged =
        upstream.kind === UpstreamKinds.MCP_REMOTE && values.transport !== upstream.transport;
      const { credential } = toAuthInput(upstream.authType, "", values);
      return {
        ...(transportChanged ? { transport: values.transport } : {}),
        ...(isUrlChanged(upstream, values.baseUrl)
          ? {
              baseUrl: values.baseUrl.trim(),
              ...(credential !== undefined ? { credential } : {}),
            }
          : {}),
      };
    });
}
