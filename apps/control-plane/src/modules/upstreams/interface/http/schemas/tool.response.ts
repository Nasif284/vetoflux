import { ApiProperty, ApiSchema } from "@nestjs/swagger";
import { LABEL_SOURCE_VALUES } from "../../../domain/enums/label-source.enum.ts";
import { TOOL_HELD_REASON_VALUES } from "../../../domain/enums/tool-held-reason.enum.ts";
import { TOOL_STATUS_VALUES } from "../../../domain/enums/tool-status.enum.ts";

export interface IToolLabelsResponse {
  readsPrivate: boolean;
  readsUntrusted: boolean;
  sendsExternal: boolean;
  writesData: boolean;
  canReceivePii: boolean;
}

export interface IToolResponse {
  id: string;
  upstreamId: string;
  name: string;
  title: string | null;
  status: string;
  heldReason: string | null;
  labels: IToolLabelsResponse;
  labelSource: string;
  currentFingerprintId: string;
  approvedFingerprintId: string | null;
  firstSeenAt: string;
  lastSeenAt: string;
  createdAt: string;
  updatedAt: string;
  version: number;
}

@ApiSchema({ name: "ToolLabelsResponse" })
export class ToolLabelsResponseDoc implements IToolLabelsResponse {
  @ApiProperty({ type: Boolean })
  readsPrivate!: boolean;

  @ApiProperty({ type: Boolean })
  readsUntrusted!: boolean;

  @ApiProperty({ type: Boolean })
  sendsExternal!: boolean;

  @ApiProperty({ type: Boolean })
  writesData!: boolean;

  @ApiProperty({ type: Boolean })
  canReceivePii!: boolean;
}

@ApiSchema({ name: "ToolResponse" })
export class ToolResponseDoc implements IToolResponse {
  @ApiProperty({ type: String, pattern: "^tool_[0-9a-f-]{36}$" })
  id!: string;

  @ApiProperty({ type: String, pattern: "^up_[0-9a-f-]{36}$" })
  upstreamId!: string;

  @ApiProperty({ type: String })
  name!: string;

  @ApiProperty({
    type: String,
    nullable: true,
    description: "Untrusted text from the upstream. Show it as plain text only.",
  })
  title!: string | null;

  @ApiProperty({ type: String, enum: TOOL_STATUS_VALUES })
  status!: string;

  @ApiProperty({
    type: String,
    enum: TOOL_HELD_REASON_VALUES,
    nullable: true,
    description: "Null unless the status is held.",
  })
  heldReason!: string | null;

  @ApiProperty({ type: ToolLabelsResponseDoc })
  labels!: ToolLabelsResponseDoc;

  @ApiProperty({
    type: String,
    enum: LABEL_SOURCE_VALUES,
    description: "`confirmed` once a person has set a label.",
  })
  labelSource!: string;

  @ApiProperty({ type: String, pattern: "^fp_[0-9a-f-]{36}$" })
  currentFingerprintId!: string;

  @ApiProperty({
    type: String,
    pattern: "^fp_[0-9a-f-]{36}$",
    nullable: true,
    description: "Null until a definition is approved.",
  })
  approvedFingerprintId!: string | null;

  @ApiProperty({ type: String, format: "date-time" })
  firstSeenAt!: string;

  @ApiProperty({ type: String, format: "date-time" })
  lastSeenAt!: string;

  @ApiProperty({ type: String, format: "date-time" })
  createdAt!: string;

  @ApiProperty({ type: String, format: "date-time" })
  updatedAt!: string;

  @ApiProperty({ type: "integer", minimum: 1 })
  version!: number;
}
