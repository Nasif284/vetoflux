import { ApiPropertyOptional, ApiSchema } from "@nestjs/swagger";
import { IsString, MaxLength } from "class-validator";
import { IsOptionalNotNull } from "../../../../../shared/interface/http/decorators/is-optional-not-null.decorator.ts";

@ApiSchema({ name: "CredentialRequest" })
export class CredentialRequest {
  @ApiPropertyOptional({
    type: String,
    maxLength: 4096,
    writeOnly: true,
    description: "For bearer and custom_header. Printable ASCII; never returned.",
  })
  @IsOptionalNotNull()
  @IsString()
  @MaxLength(4096)
  secret?: string;

  @ApiPropertyOptional({
    type: String,
    maxLength: 256,
    writeOnly: true,
    description: "For basic. Printable ASCII without ':'.",
  })
  @IsOptionalNotNull()
  @IsString()
  @MaxLength(256)
  username?: string;

  @ApiPropertyOptional({
    type: String,
    maxLength: 4096,
    writeOnly: true,
    description: "For basic. Printable ASCII; never returned.",
  })
  @IsOptionalNotNull()
  @IsString()
  @MaxLength(4096)
  password?: string;
}
