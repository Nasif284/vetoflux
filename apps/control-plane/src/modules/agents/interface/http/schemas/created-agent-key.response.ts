import { ApiProperty, ApiSchema } from "@nestjs/swagger";
import { type IAgentKeyResponse, AgentKeyResponseDoc } from "./agent-key.response.ts";

export interface ICreatedAgentKeyResponse extends IAgentKeyResponse {
  secret: string;
}

// Security: the only response that carries a key; it is never stored and never shown again.
@ApiSchema({ name: "CreatedAgentKeyResponse" })
export class CreatedAgentKeyResponseDoc
  extends AgentKeyResponseDoc
  implements ICreatedAgentKeyResponse
{
  @ApiProperty({ type: String, description: "The full key. Shown only in this response." })
  secret!: string;
}
