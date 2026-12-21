import { ApiPropertyOptional } from "@nestjs/swagger";
import { IsIn } from "class-validator";
import {
  KEY_REVOKE_REASON_VALUES,
  KeyRevokeReasons,
  type KeyRevokeReason,
} from "../../../domain/enums/key-revoke-reason.enum.ts";
import { IsOptionalNotNull } from "../../../../../shared/interface/http/decorators/is-optional-not-null.decorator.ts";

export class RevokeAgentKeyRequest {
  @ApiPropertyOptional({
    type: String,
    enum: KEY_REVOKE_REASON_VALUES,
    default: KeyRevokeReasons.OTHER,
  })
  @IsOptionalNotNull()
  @IsIn(KEY_REVOKE_REASON_VALUES)
  reason?: KeyRevokeReason;
}
