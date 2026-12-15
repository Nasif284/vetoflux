import { ApiProperty, ApiSchema } from "@nestjs/swagger";
import { CHECK_STATUS_VALUES, type CheckStatus } from "../../../domain/enums/check-status.enum.ts";
import {
  LIVENESS_STATUS_VALUES,
  type LivenessStatus,
} from "../../../domain/enums/liveness-status.enum.ts";
import {
  READINESS_STATUS_VALUES,
  type ReadinessStatus,
} from "../../../domain/enums/readiness-status.enum.ts";

export interface LivenessResponse {
  status: LivenessStatus;
}

export interface ReadinessResponse {
  status: ReadinessStatus;
  /** Check name → status; names only, never error text, hosts or versions. */
  checks: Record<string, CheckStatus>;
}

// The OpenAPI descriptions of the shapes above; `implements` keeps each in step with its shape.
@ApiSchema({ name: "LivenessResponse" })
export class LivenessResponseDoc implements LivenessResponse {
  @ApiProperty({ type: String, enum: LIVENESS_STATUS_VALUES })
  status!: LivenessStatus;
}

@ApiSchema({ name: "ReadinessResponse" })
export class ReadinessResponseDoc implements ReadinessResponse {
  @ApiProperty({ type: String, enum: READINESS_STATUS_VALUES })
  status!: ReadinessStatus;

  @ApiProperty({
    type: "object",
    // A copy: the OpenAPI schema type wants a mutable array.
    additionalProperties: { type: "string", enum: [...CHECK_STATUS_VALUES] },
    description: "Check name → status.",
  })
  checks!: Record<string, CheckStatus>;
}
