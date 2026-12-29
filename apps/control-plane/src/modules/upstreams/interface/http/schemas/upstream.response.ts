import { ApiProperty, ApiSchema } from "@nestjs/swagger";
import { AUTH_TYPE_VALUES } from "../../../domain/enums/auth-type.enum.ts";
import { LLM_PROVIDER_VALUES } from "../../../domain/enums/llm-provider.enum.ts";
import { UPSTREAM_KIND_VALUES } from "../../../domain/enums/upstream-kind.enum.ts";
import { UPSTREAM_STATUS_VALUES } from "../../../domain/enums/upstream-status.enum.ts";
import { UPSTREAM_TRANSPORT_VALUES } from "../../../domain/enums/upstream-transport.enum.ts";

export interface IUpstreamResponse {
  id: string;
  name: string;
  kind: string;
  provider: string | null;
  baseUrl: string | null;
  transport: string | null;
  authType: string;
  authHeaderName: string | null;
  status: string;
  lastSyncedAt: string | null;
  credentialVersion: number | null;
  credentialHint: string | null;
  createdAt: string;
  updatedAt: string;
  version: number;
}

// Security: no field carries the credential, its ciphertext, nonce, wrapped key or KEK id.
@ApiSchema({ name: "UpstreamResponse" })
export class UpstreamResponseDoc implements IUpstreamResponse {
  @ApiProperty({ type: String, pattern: "^up_[0-9a-f-]{36}$" })
  id!: string;

  @ApiProperty({ type: String, pattern: "^[a-z0-9_-]{2,50}$" })
  name!: string;

  @ApiProperty({ type: String, enum: UPSTREAM_KIND_VALUES })
  kind!: string;

  @ApiProperty({ type: String, enum: LLM_PROVIDER_VALUES, nullable: true })
  provider!: string | null;

  @ApiProperty({ type: String, format: "uri", nullable: true })
  baseUrl!: string | null;

  @ApiProperty({ type: String, enum: UPSTREAM_TRANSPORT_VALUES, nullable: true })
  transport!: string | null;

  @ApiProperty({ type: String, enum: AUTH_TYPE_VALUES })
  authType!: string;

  @ApiProperty({ type: String, nullable: true })
  authHeaderName!: string | null;

  @ApiProperty({ type: String, enum: UPSTREAM_STATUS_VALUES })
  status!: string;

  @ApiProperty({ type: String, format: "date-time", nullable: true })
  lastSyncedAt!: string | null;

  @ApiProperty({
    type: "integer",
    minimum: 1,
    nullable: true,
    description: "Null when the auth type is none.",
  })
  credentialVersion!: number | null;

  @ApiProperty({
    type: String,
    nullable: true,
    description: "The last 4 characters of a secret of 16 or more characters; otherwise empty.",
  })
  credentialHint!: string | null;

  @ApiProperty({ type: String, format: "date-time" })
  createdAt!: string;

  @ApiProperty({ type: String, format: "date-time" })
  updatedAt!: string;

  @ApiProperty({ type: "integer", minimum: 1 })
  version!: number;
}
