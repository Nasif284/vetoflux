import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import { Type } from "class-transformer";
import { IsIn, IsObject, IsString, MaxLength, ValidateNested } from "class-validator";
import { AUTH_TYPE_VALUES, type AuthType } from "../../../domain/enums/auth-type.enum.ts";
import { LLM_PROVIDER_VALUES, type LlmProvider } from "../../../domain/enums/llm-provider.enum.ts";
import {
  UPSTREAM_KIND_VALUES,
  type UpstreamKind,
} from "../../../domain/enums/upstream-kind.enum.ts";
import {
  UPSTREAM_TRANSPORT_VALUES,
  type UpstreamTransport,
} from "../../../domain/enums/upstream-transport.enum.ts";
import { CredentialRequest } from "./credential.request.ts";
import { IsOptionalNotNull } from "../../../../../shared/interface/http/decorators/is-optional-not-null.decorator.ts";

export class AddUpstreamRequest {
  @ApiProperty({
    type: String,
    pattern: "^[a-z0-9_-]{2,50}$",
    description: "Cannot be changed later.",
  })
  @IsString()
  @MaxLength(50)
  name!: string;

  @ApiProperty({ type: String, enum: UPSTREAM_KIND_VALUES })
  @IsIn(UPSTREAM_KIND_VALUES)
  kind!: UpstreamKind;

  @ApiPropertyOptional({
    type: String,
    enum: LLM_PROVIDER_VALUES,
    description: "Only for llm_provider.",
  })
  @IsOptionalNotNull()
  @IsIn(LLM_PROVIDER_VALUES)
  provider?: LlmProvider;

  @ApiPropertyOptional({
    type: String,
    format: "uri",
    maxLength: 2048,
    description: "Public https URL without credentials, query or fragment; not for mcp_local.",
  })
  @IsOptionalNotNull()
  @IsString()
  @MaxLength(2048)
  baseUrl?: string;

  @ApiPropertyOptional({ type: String, enum: UPSTREAM_TRANSPORT_VALUES })
  @IsOptionalNotNull()
  @IsIn(UPSTREAM_TRANSPORT_VALUES)
  transport?: UpstreamTransport;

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
    description: "Required unless authType is none.",
  })
  @IsOptionalNotNull()
  @IsObject()
  @ValidateNested()
  @Type(() => CredentialRequest)
  credential?: CredentialRequest;
}
