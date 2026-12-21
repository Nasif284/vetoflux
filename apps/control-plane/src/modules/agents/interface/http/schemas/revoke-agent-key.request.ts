import { ApiPropertyOptional } from "@nestjs/swagger";
import { IsIn, IsOptional } from "class-validator";
import {
  KEY_REVOKE_REASON_VALUES,
  KeyRevokeReasons,
  type KeyRevokeReason,
} from "../../../domain/enums/key-revoke-reason.enum.ts";

export class RevokeAgentKeyRequest {
  @ApiPropertyOptional({ type: String, enum: KEY_REVOKE_REASON_VALUES, default: KeyRevokeReasons.OTHER })
  @IsOptional()
  @IsIn(KEY_REVOKE_REASON_VALUES)
  reason?: KeyRevokeReason;
}
