import { z } from "zod";
import { CALL_LIMIT_RANGES } from "../constants/agent-limits.ts";
import { AGENT_FIELD_COPY } from "../messages/agent-field.messages.ts";
import {
  budgetSchema,
  descriptionSchema,
  environmentSchema,
  optionalWholeNumberSchema,
} from "./agent-fields.schema.ts";

export const createAgentSchema = z.object({
  name: z.string().regex(/^[a-z0-9-]{2,50}$/, AGENT_FIELD_COPY.name),
  description: descriptionSchema,
  environment: environmentSchema,
  dailyBudgetMicros: budgetSchema(AGENT_FIELD_COPY.budgetShort),
  maxCallsPerDay: optionalWholeNumberSchema(CALL_LIMIT_RANGES.maxCallsPerDay),
});

/** What the inputs hold; once parsed they are a `ICreateAgentInput`. */
export type CreateAgentFormValues = z.input<typeof createAgentSchema>;
export type CreateAgentField = keyof CreateAgentFormValues;
