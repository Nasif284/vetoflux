import { z } from "zod";
import { AuthTypes } from "../constants/auth-types.ts";
import type { IUpstreamAuthInput } from "../interfaces/upstreams.interfaces.ts";
import {
  credentialFieldsSchema,
  credentialProblems,
  headerNameProblems,
  toAuthInput,
} from "./upstream-fields.schema.ts";

const formSchema = credentialFieldsSchema.extend({
  authType: z.enum(AuthTypes),
  authHeaderName: z.string(),
});

/** What the inputs hold; once parsed they are an `IUpstreamAuthInput`. */
export type RotateCredentialFormValues = z.infer<typeof formSchema>;
export type RotateCredentialField = keyof RotateCredentialFormValues;

export const rotateCredentialSchema = formSchema
  .superRefine((values, ctx) => {
    const problems = [
      ...headerNameProblems(values.authType, values.authHeaderName),
      ...credentialProblems(values.authType, values),
    ];
    for (const { field, message } of problems) {
      ctx.addIssue({ code: "custom", path: [field], message });
    }
  })
  .transform((values): IUpstreamAuthInput =>
    toAuthInput(values.authType, values.authHeaderName, values),
  );
