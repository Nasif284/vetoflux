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
  time_zone: string;
  fail_mode_write_tools: string;
  fail_mode_read_tools: string;
  audit_retention_class: string;
  // A decimal string, because JSON numbers lose precision past 2^53; null means no daily cap.
  daily_budget_micros: string | null;
  restore_llm_replies: boolean;
  config_version: number;
  // ISO 8601 UTC.
  created_at: string;
  version: number;
  my_role: string;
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
  time_zone!: string;

  @ApiProperty({ type: String, enum: FAIL_MODE_VALUES })
  fail_mode_write_tools!: string;

  @ApiProperty({ type: String, enum: FAIL_MODE_VALUES })
  fail_mode_read_tools!: string;

  @ApiProperty({ type: String, enum: AUDIT_RETENTION_CLASS_VALUES })
  audit_retention_class!: string;

  @ApiProperty({ type: String, nullable: true, pattern: "^[0-9]+$" })
  daily_budget_micros!: string | null;

  @ApiProperty({ type: Boolean })
  restore_llm_replies!: boolean;

  @ApiProperty({ type: "integer" })
  config_version!: number;

  @ApiProperty({ type: String, format: "date-time" })
  created_at!: string;

  @ApiProperty({ type: "integer", minimum: 1 })
  version!: number;

  @ApiProperty({ type: String, enum: ROLE_VALUES })
  my_role!: string;
}
