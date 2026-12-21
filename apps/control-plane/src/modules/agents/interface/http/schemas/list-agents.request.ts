import { ApiPropertyOptional } from "@nestjs/swagger";
import { IsIn, IsOptional } from "class-validator";
import { PageRequest } from "../../../../../shared/interface/http/schemas/page.request.ts";
import {
  AGENT_LIST_FILTER_VALUES,
  type AgentListFilter,
} from "../../../domain/enums/agent-list-filter.enum.ts";

export class ListAgentsRequest extends PageRequest {
  @ApiPropertyOptional({
    type: String,
    enum: AGENT_LIST_FILTER_VALUES,
    description: "Without it, active and paused agents are listed.",
  })
  @IsOptional()
  @IsIn(AGENT_LIST_FILTER_VALUES)
  status?: AgentListFilter;
}
