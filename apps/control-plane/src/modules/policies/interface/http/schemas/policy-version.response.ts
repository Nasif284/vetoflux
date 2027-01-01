import { ApiProperty, ApiSchema } from "@nestjs/swagger";
import { POLICY_STATUS_VALUES } from "../../../domain/enums/policy-status.enum.ts";
import { RULE_ACTION_VALUES } from "../../../domain/enums/rule-action.enum.ts";

export interface IPolicyRuleResponse {
  ruleKey: string;
  name: string;
  description: string | null;
  priority: number;
  expression: string;
  action: string;
  approvalRoute: string | null;
  agentMessage: string | null;
  templateId: string | null;
  isEnabled: boolean;
}

export interface IPolicyVersionSummaryResponse {
  id: string;
  versionNo: number;
  status: string;
  version: number;
  basedOnVersionNo: number | null;
  changeNote: string | null;
  validatedAt: string | null;
  publishedAt: string | null;
  publishedBy: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface IPolicyVersionResponse extends IPolicyVersionSummaryResponse {
  rules: IPolicyRuleResponse[];
}

@ApiSchema({ name: "PolicyRuleResponse" })
export class PolicyRuleResponseDoc implements IPolicyRuleResponse {
  @ApiProperty({ type: String })
  ruleKey!: string;

  @ApiProperty({ type: String })
  name!: string;

  @ApiProperty({ type: String, nullable: true })
  description!: string | null;

  @ApiProperty({ type: "integer" })
  priority!: number;

  @ApiProperty({ type: String })
  expression!: string;

  @ApiProperty({ type: String, enum: RULE_ACTION_VALUES })
  action!: string;

  @ApiProperty({ type: String, nullable: true })
  approvalRoute!: string | null;

  @ApiProperty({ type: String, nullable: true })
  agentMessage!: string | null;

  @ApiProperty({ type: String, nullable: true, pattern: "^tpl_[0-9a-f-]{36}$" })
  templateId!: string | null;

  @ApiProperty({ type: Boolean })
  isEnabled!: boolean;
}

@ApiSchema({ name: "PolicyVersionSummaryResponse" })
export class PolicyVersionSummaryResponseDoc implements IPolicyVersionSummaryResponse {
  @ApiProperty({ type: String, pattern: "^pol_[0-9a-f-]{36}$" })
  id!: string;

  @ApiProperty({ type: "integer", description: "Numbers the versions of the workspace." })
  versionNo!: number;

  @ApiProperty({ type: String, enum: POLICY_STATUS_VALUES })
  status!: string;

  @ApiProperty({ type: "integer", description: "Counts the edits; send it with the next one." })
  version!: number;

  @ApiProperty({ type: "integer", nullable: true })
  basedOnVersionNo!: number | null;

  @ApiProperty({ type: String, nullable: true })
  changeNote!: string | null;

  @ApiProperty({
    type: String,
    format: "date-time",
    nullable: true,
    description: "Null: not validated since the last edit.",
  })
  validatedAt!: string | null;

  @ApiProperty({ type: String, format: "date-time", nullable: true })
  publishedAt!: string | null;

  @ApiProperty({ type: String, nullable: true, pattern: "^usr_[0-9a-f]{32}$" })
  publishedBy!: string | null;

  @ApiProperty({ type: String, format: "date-time" })
  createdAt!: string;

  @ApiProperty({ type: String, format: "date-time" })
  updatedAt!: string;
}

@ApiSchema({ name: "PolicyVersionResponse" })
export class PolicyVersionResponseDoc
  extends PolicyVersionSummaryResponseDoc
  implements IPolicyVersionResponse
{
  @ApiProperty({ type: [PolicyRuleResponseDoc], description: "By priority, then key." })
  rules!: PolicyRuleResponseDoc[];
}
