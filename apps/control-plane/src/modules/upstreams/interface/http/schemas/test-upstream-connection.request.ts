import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import { Type } from "class-transformer";
import { IsIn, IsObject, IsString, MaxLength, ValidateNested } from "class-validator";
import { IsOptionalNotNull } from "../../../../../shared/interface/http/decorators/is-optional-not-null.decorator.ts";
import { AUTH_TYPE_VALUES, type AuthType } from "../../../domain/enums/auth-type.enum.ts";
import { UpstreamKinds } from "../../../domain/enums/upstream-kind.enum.ts";
import {
  UPSTREAM_TRANSPORT_VALUES,
  type UpstreamTransport,
} from "../../../domain/enums/upstream-transport.enum.ts";
import { CredentialRequest } from "./credential.request.ts";

const TESTABLE_KINDS = [UpstreamKinds.MCP_REMOTE];

export class TestUpstreamConnectionRequest {
  @ApiProperty({ type: String, enum: TESTABLE_KINDS })
  @IsIn(TESTABLE_KINDS)
  kind!: typeof UpstreamKinds.MCP_REMOTE;

  @ApiProperty({
    type: String,
    format: "uri",
    maxLength: 2048,
    description: "Public https URL without credentials, query or fragment.",
  })
  @IsString()
  @MaxLength(2048)
  baseUrl!: string;

  @ApiProperty({ type: String, enum: UPSTREAM_TRANSPORT_VALUES })
  @IsIn(UPSTREAM_TRANSPORT_VALUES)
  transport!: UpstreamTransport;

  @ApiProperty({ type: String, enum: AUTH_TYPE_VALUES })
  @IsIn(AUTH_TYPE_VALUES)
  authType!: AuthType;

  @ApiPropertyOptional({ type: String, maxLength: 64, description: "Required for custom_header." })
  @IsOptionalNotNull()
  @IsString()
  @MaxLength(64)
  authHeaderName?: string;

  @ApiPropertyOptional({
    type: CredentialRequest,
    description: "Required unless authType is none. Dropped after the test.",
  })
  @IsOptionalNotNull()
  @IsObject()
  @ValidateNested()
  @Type(() => CredentialRequest)
  credential?: CredentialRequest;
}
