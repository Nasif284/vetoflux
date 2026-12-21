import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import { Type } from "class-transformer";
import { IsIn, IsObject, IsString, MaxLength, ValidateNested } from "class-validator";
import { AUTH_TYPE_VALUES, type AuthType } from "../../../domain/enums/auth-type.enum.ts";
import { CredentialRequest } from "./credential.request.ts";
import { IsOptionalNotNull } from "../../../../../shared/interface/http/decorators/is-optional-not-null.decorator.ts";

export class RotateUpstreamCredentialRequest {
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
