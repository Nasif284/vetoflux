import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import { IsBoolean, IsIn, IsInt, Min } from "class-validator";
import { IsOptionalNotNull } from "../../../../../shared/interface/http/decorators/is-optional-not-null.decorator.ts";
import { ToolStatuses } from "../../../domain/enums/tool-status.enum.ts";

// Security: only the review of a definition releases a held tool, so `held` cannot be set here.
const SETTABLE_STATUSES = [ToolStatuses.ACTIVE, ToolStatuses.DISABLED] as const;
type SettableStatus = (typeof SETTABLE_STATUSES)[number];

export class UpdateToolRequest {
  @ApiProperty({ type: "integer", minimum: 1, description: "The tool's `version` as last read." })
  @IsInt()
  @Min(1)
  version!: number;

  @ApiPropertyOptional({ type: Boolean })
  @IsOptionalNotNull()
  @IsBoolean()
  readsPrivate?: boolean;

  @ApiPropertyOptional({ type: Boolean })
  @IsOptionalNotNull()
  @IsBoolean()
  readsUntrusted?: boolean;

  @ApiPropertyOptional({ type: Boolean })
  @IsOptionalNotNull()
  @IsBoolean()
  sendsExternal?: boolean;

  @ApiPropertyOptional({ type: Boolean })
  @IsOptionalNotNull()
  @IsBoolean()
  writesData?: boolean;

  @ApiPropertyOptional({ type: Boolean })
  @IsOptionalNotNull()
  @IsBoolean()
  canReceivePii?: boolean;

  @ApiPropertyOptional({
    type: String,
    enum: SETTABLE_STATUSES,
    description: "`active` means not disabled: a tool that waits for a review answers `held`.",
  })
  @IsOptionalNotNull()
  @IsIn(SETTABLE_STATUSES)
  status?: SettableStatus;
}
