import { ApiProperty, ApiSchema } from "@nestjs/swagger";
import {} from "../../../domain/entities/workspace.entity.ts";
import { WORKSPACE_STATUS_VALUES } from "../../../domain/enums/workspace-status.enum.ts";
import { FAIL_MODE_VALUES } from "../../../domain/enums/fail-mode.enum.ts";
import { AUDIT_RETENTION_CLASS_VALUES } from "../../../domain/enums/audit-retention-class.enum.ts";
import { ROLE_VALUES } from "../../../domain/enums/role.enum.ts";
// A workspace with the caller's role in it (spec §3.7, Q25).
export interface WorkspaceResponse {
  // `ws_` + the dashed lowercase UUID.
  id: string;
  slug: string;
  name: string;
  status: string;
  timeZone: string;
  failModeWriteTools: string;
  failModeReadTools: string;
  auditRetentionClass: string;
  // A decimal string, because JSON numbers lose precision past 2^53; null means no daily cap.
  dailyBudgetMicros: string | null;
  restoreLlmReplies: boolean;
  configVersion: number;
  // ISO 8601 UTC.
  createdAt: string;
  version: number;
  myRole: string;
}

// The OpenAPI description of the shape above; `implements` keeps the two in step.
@ApiSchema({ name: "WorkspaceResponse" })
export class WorkspaceResponseDoc implements WorkspaceResponse {
  @ApiProperty({ type: String, pattern: "^ws_[0-9a-f-]{36}$" })
  id!: string;

  @ApiProperty({ type: String })
  slug!: string;

  @ApiProperty({ type: String })
  name!: string;

  @ApiProperty({ type: String, enum: WORKSPACE_STATUS_VALUES })
  status!: string;

  @ApiProperty({ type: String, description: "IANA time zone, for example `Asia/Kolkata`." })
  timeZone!: string;

  @ApiProperty({ type: String, enum: FAIL_MODE_VALUES })
  failModeWriteTools!: string;

  @ApiProperty({ type: String, enum: FAIL_MODE_VALUES })
  failModeReadTools!: string;

  @ApiProperty({ type: String, enum: AUDIT_RETENTION_CLASS_VALUES })
  auditRetentionClass!: string;

  @ApiProperty({ type: String, nullable: true, pattern: "^[0-9]+$" })
  dailyBudgetMicros!: string | null;

  @ApiProperty({ type: Boolean })
  restoreLlmReplies!: boolean;

  @ApiProperty({ type: "integer" })
  configVersion!: number;

  @ApiProperty({ type: String, format: "date-time" })
  createdAt!: string;

  @ApiProperty({ type: "integer", minimum: 1 })
  version!: number;

  @ApiProperty({ type: String, enum: ROLE_VALUES })
  myRole!: string;
}
