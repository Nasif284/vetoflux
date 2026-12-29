import { ApiProperty, ApiSchema } from "@nestjs/swagger";
import { TOOL_FINGERPRINT_STATUS_VALUES } from "../../../domain/enums/tool-fingerprint-status.enum.ts";

export interface IToolFingerprintResponse {
  id: string;
  toolId: string;
  descriptionHash: string;
  schemaHash: string;
  definition: Record<string, unknown>;
  scanFindings: null;
  status: string;
  reviewedBy: string | null;
  reviewedAt: string | null;
  createdAt: string;
  isCurrent: boolean;
  isApproved: boolean;
}

@ApiSchema({ name: "ToolFingerprintResponse" })
export class ToolFingerprintResponseDoc implements IToolFingerprintResponse {
  @ApiProperty({ type: String, pattern: "^fp_[0-9a-f-]{36}$" })
  id!: string;

  @ApiProperty({ type: String, pattern: "^tool_[0-9a-f-]{36}$" })
  toolId!: string;

  @ApiProperty({
    type: String,
    pattern: "^[0-9a-f]{64}$",
    description: "SHA-256 of the title and description.",
  })
  descriptionHash!: string;

  @ApiProperty({
    type: String,
    pattern: "^[0-9a-f]{64}$",
    description: "SHA-256 of the schemas and annotations.",
  })
  schemaHash!: string;

  @ApiProperty({
    type: "object",
    additionalProperties: true,
    description: "Untrusted JSON as the upstream sent it. Show its text as plain text only.",
  })
  definition!: Record<string, unknown>;

  @ApiProperty({
    type: "array",
    items: { type: "object", additionalProperties: true },
    nullable: true,
    description: "Always null for now: definitions are not scanned yet, so null is not a pass.",
  })
  scanFindings!: null;

  @ApiProperty({ type: String, enum: TOOL_FINGERPRINT_STATUS_VALUES })
  status!: string;

  @ApiProperty({
    type: String,
    pattern: "^usr_[0-9a-f]{32}$",
    nullable: true,
    description: "Null until a person approves or rejects this definition.",
  })
  reviewedBy!: string | null;

  @ApiProperty({ type: String, format: "date-time", nullable: true })
  reviewedAt!: string | null;

  @ApiProperty({ type: String, format: "date-time" })
  createdAt!: string;

  @ApiProperty({ type: Boolean, description: "The upstream served this definition last." })
  isCurrent!: boolean;

  @ApiProperty({ type: Boolean, description: "Calls are checked against this definition." })
  isApproved!: boolean;
}
