import { ApiProperty, ApiSchema } from "@nestjs/swagger";
import { POLICY_WARNING_VALUES } from "../../../domain/enums/policy-warning.enum.ts";

export interface IDraftWarningResponse {
  code: string;
  ruleKey: string | null;
  line: number | null;
  column: number | null;
}

export interface IDraftValidationResponse {
  versionNo: number;
  version: number;
  validatedAt: string;
  warnings: IDraftWarningResponse[];
}

@ApiSchema({ name: "DraftWarningResponse" })
export class DraftWarningResponseDoc implements IDraftWarningResponse {
  @ApiProperty({ type: String, enum: POLICY_WARNING_VALUES })
  code!: string;

  @ApiProperty({ type: String, nullable: true, description: "Null: about the whole policy." })
  ruleKey!: string | null;

  @ApiProperty({ type: "integer", minimum: 1, nullable: true })
  line!: number | null;

  @ApiProperty({ type: "integer", minimum: 1, nullable: true })
  column!: number | null;
}

@ApiSchema({ name: "DraftValidationResponse" })
export class DraftValidationResponseDoc implements IDraftValidationResponse {
  @ApiProperty({ type: "integer", description: "Numbers the versions of the workspace." })
  versionNo!: number;

  @ApiProperty({ type: "integer", description: "The edit that was validated; publish names it." })
  version!: number;

  @ApiProperty({ type: String, format: "date-time" })
  validatedAt!: string;

  @ApiProperty({ type: [DraftWarningResponseDoc] })
  warnings!: DraftWarningResponseDoc[];
}
