import { ApiProperty, ApiSchema } from "@nestjs/swagger";
import { type AgentResponse, AgentResponseDoc } from "./agent.response.ts";
import { type GrantResponse, GrantResponseDoc } from "./grant.response.ts";

export interface AgentDetailResponse extends AgentResponse {
  grants: GrantResponse[];
}

@ApiSchema({ name: "AgentDetailResponse" })
export class AgentDetailResponseDoc extends AgentResponseDoc implements AgentDetailResponse {
  @ApiProperty({ type: [GrantResponseDoc], description: "Ordered by upstream name." })
  grants!: GrantResponseDoc[];
}
