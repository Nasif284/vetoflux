import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import { Type } from "class-transformer";
import {
  IsIn,
  IsInt,
  IsObject,
  IsOptional,
  IsString,
  MaxLength,
  Min,
  ValidateNested,
} from "class-validator";
import { UpstreamStatuses } from "../../../domain/enums/upstream-status.enum.ts";
import {
  UPSTREAM_TRANSPORT_VALUES,
  type UpstreamTransport,
} from "../../../domain/enums/upstream-transport.enum.ts";
import { CredentialRequest } from "./credential.request.ts";

// Security: an admin may only switch an upstream on or off; `unreachable` is set by the system.
const SETTABLE_STATUSES = [UpstreamStatuses.ACTIVE, UpstreamStatuses.DISABLED] as const;
type SettableStatus = (typeof SETTABLE_STATUSES)[number];

/** No `name`: names appear in rules and gateway URLs, so they never change (spec Q10). */
export class UpdateUpstreamRequest {
  @ApiProperty({
    type: "integer",
    minimum: 1,
    description: "The upstream's `version` as last read.",
  })
  @IsInt()
  @Min(1)
  version!: number;

  @ApiPropertyOptional({
    type: String,
    format: "uri",
    maxLength: 2048,
    description: "A new origin needs `credential` in the same request.",
  })
  @IsOptional()
  @IsString()
  @MaxLength(2048)
  baseUrl?: string;

  @ApiPropertyOptional({ type: String, enum: UPSTREAM_TRANSPORT_VALUES })
  @IsOptional()
  @IsIn(UPSTREAM_TRANSPORT_VALUES)
  transport?: UpstreamTransport;

  @ApiPropertyOptional({ type: String, enum: SETTABLE_STATUSES })
  @IsOptional()
  @IsIn(SETTABLE_STATUSES)
  status?: SettableStatus;

  @ApiPropertyOptional({ type: CredentialRequest })
  @IsOptional()
  @IsObject()
  @ValidateNested()
  @Type(() => CredentialRequest)
  credential?: CredentialRequest;
}
