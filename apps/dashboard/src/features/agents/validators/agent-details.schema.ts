import { z } from "zod";
import { descriptionSchema, environmentSchema } from "./agent-fields.schema.ts";

export const agentDetailsSchema = z.object({
  description: descriptionSchema,
  environment: environmentSchema,
});

export type AgentDetailsFormValues = z.infer<typeof agentDetailsSchema>;
export type AgentDetailsField = keyof AgentDetailsFormValues;
