import { ApiPropertyOptional } from "@nestjs/swagger";
import { IsIn, IsOptional, IsString, Matches } from "class-validator";
import { PageRequest } from "../../../../../shared/interface/http/schemas/page.request.ts";
import {
  TOOL_LIST_FILTER_VALUES,
  type ToolListFilter,
} from "../../../domain/enums/tool-list-filter.enum.ts";
import { UPSTREAM_ID_PATTERN } from "../ids/upstream-id.ts";

export class ListToolsRequest extends PageRequest {
  @ApiPropertyOptional({ type: String, pattern: "^up_[0-9a-f-]{36}$" })
  @IsOptional()
  @IsString()
  @Matches(UPSTREAM_ID_PATTERN)
  upstreamId?: string;

  @ApiPropertyOptional({
    type: String,
    enum: TOOL_LIST_FILTER_VALUES,
    description: "Archived tools are never listed.",
  })
  @IsOptional()
  @IsIn(TOOL_LIST_FILTER_VALUES)
  status?: ToolListFilter;
}
