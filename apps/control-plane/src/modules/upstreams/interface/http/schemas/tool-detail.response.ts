import { ApiProperty, ApiSchema } from "@nestjs/swagger";
import { type ToolResponse, ToolResponseDoc } from "./tool.response.ts";

export interface ToolDetailResponse extends ToolResponse {
  currentDefinition: Record<string, unknown>;
}

@ApiSchema({ name: "ToolDetailResponse" })
export class ToolDetailResponseDoc extends ToolResponseDoc implements ToolDetailResponse {
  @ApiProperty({
    type: "object",
    additionalProperties: true,
    description: "Untrusted JSON as the upstream sent it. Show its text as plain text only.",
  })
  currentDefinition!: Record<string, unknown>;
}
