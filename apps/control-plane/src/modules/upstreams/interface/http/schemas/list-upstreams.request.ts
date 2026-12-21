import { ApiPropertyOptional } from "@nestjs/swagger";
import { IsIn, IsOptional } from "class-validator";
import { PageRequest } from "../../../../../shared/interface/http/schemas/page.request.ts";
import {
  UPSTREAM_KIND_VALUES,
  type UpstreamKind,
} from "../../../domain/enums/upstream-kind.enum.ts";

export class ListUpstreamsRequest extends PageRequest {
  @ApiPropertyOptional({ type: String, enum: UPSTREAM_KIND_VALUES })
  @IsOptional()
  @IsIn(UPSTREAM_KIND_VALUES)
  kind?: UpstreamKind;
}
