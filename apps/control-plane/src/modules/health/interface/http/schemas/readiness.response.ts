import { ApiProperty, ApiSchema } from "@nestjs/swagger";
import type { CheckStatus } from "../../../application/ports/use-cases/check-readiness.use-case.port.ts";

export interface LivenessResponse {
  status: "ok" | "draining";
}

export interface ReadinessResponse {
  status: "ready";
  /** Check name → status; names only, never error text, hosts or versions. */
  checks: Record<string, CheckStatus>;
}

// The OpenAPI descriptions of the shapes above; `implements` keeps each in step with its shape.
@ApiSchema({ name: "LivenessResponse" })
export class LivenessResponseDoc implements LivenessResponse {
  @ApiProperty({ type: String, enum: ["ok", "draining"] })
  status!: "ok" | "draining";
}

@ApiSchema({ name: "ReadinessResponse" })
export class ReadinessResponseDoc implements ReadinessResponse {
  @ApiProperty({ type: String, enum: ["ready"] })
  status!: "ready";

  @ApiProperty({
    type: "object",
    additionalProperties: { type: "string", enum: ["ok", "failed"] },
    description: "Check name → status.",
  })
  checks!: Record<string, CheckStatus>;
}
