import { ApiProperty, ApiSchema } from "@nestjs/swagger";
import { TOOL_SCOPE_VALUES } from "../../../domain/enums/tool-scope.enum.ts";

export interface IGrantResponse {
  upstreamId: string;
  upstreamName: string;
  toolScope: string;
  allowedToolNames: string[];
  allowedModels: string[];
  maxOutputTokens: number | null;
  createdAt: string;
  updatedAt: string;
}

@ApiSchema({ name: "GrantResponse" })
export class GrantResponseDoc implements IGrantResponse {
  @ApiProperty({ type: String, pattern: "^up_[0-9a-f-]{36}$" })
  upstreamId!: string;

  @ApiProperty({ type: String })
  upstreamName!: string;

  @ApiProperty({ type: String, enum: TOOL_SCOPE_VALUES })
  toolScope!: string;

  @ApiProperty({ type: [String] })
  allowedToolNames!: string[];

  @ApiProperty({ type: [String] })
  allowedModels!: string[];

  @ApiProperty({ type: "integer", nullable: true, description: "Null: no cap." })
  maxOutputTokens!: number | null;

  @ApiProperty({ type: String, format: "date-time" })
  createdAt!: string;

  @ApiProperty({ type: String, format: "date-time" })
  updatedAt!: string;
}
