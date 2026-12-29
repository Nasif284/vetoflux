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

export interface ILivenessResponse {
  status: LivenessStatus;
}

export interface IReadinessResponse {
  status: ReadinessStatus;
  checks: Record<string, CheckStatus>;
}

@ApiSchema({ name: "LivenessResponse" })
export class LivenessResponseDoc implements ILivenessResponse {
  @ApiProperty({ type: String, enum: LIVENESS_STATUS_VALUES })
  status!: LivenessStatus;
}

@ApiSchema({ name: "ReadinessResponse" })
export class ReadinessResponseDoc implements IReadinessResponse {
  @ApiProperty({ type: String, enum: READINESS_STATUS_VALUES })
  status!: ReadinessStatus;

  @ApiProperty({
    type: "object",
    additionalProperties: { type: "string", enum: [...CHECK_STATUS_VALUES] },
    description: "Check name → status.",
  })
  checks!: Record<string, CheckStatus>;
}
