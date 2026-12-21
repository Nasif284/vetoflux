import { ApiPropertyOptional } from "@nestjs/swagger";
import { IsInt, IsOptional } from "class-validator";
import { IsOptionalNotNull } from "../../../../../shared/interface/http/decorators/is-optional-not-null.decorator.ts";

/** The limit fields both agent bodies share; the domain checks the ranges. */
export class AgentLimitsRequest {
  @ApiPropertyOptional({
    type: "integer",
    minimum: 0,
    nullable: true,
    description: "Micros per day; null means no cap.",
  })
  @IsOptional()
  @IsInt()
  dailyBudgetMicros?: number | null;

  @ApiPropertyOptional({
    type: "integer",
    minimum: 0,
    nullable: true,
    description: "Micros per session; null means no cap.",
  })
  @IsOptional()
  @IsInt()
  sessionBudgetMicros?: number | null;

  @ApiPropertyOptional({ type: "integer", minimum: 2, maximum: 20 })
  @IsOptionalNotNull()
  @IsInt()
  maxIdenticalCalls?: number;

  @ApiPropertyOptional({ type: "integer", minimum: 10, maximum: 3600 })
  @IsOptionalNotNull()
  @IsInt()
  loopWindowSeconds?: number;

  @ApiPropertyOptional({ type: "integer", minimum: 1, maximum: 100000 })
  @IsOptionalNotNull()
  @IsInt()
  maxCallsPerMinute?: number;

  @ApiPropertyOptional({
    type: "integer",
    minimum: 1,
    maximum: 10000000,
    nullable: true,
    description: "Null means no cap.",
  })
  @IsOptional()
  @IsInt()
  maxCallsPerDay?: number | null;
}
