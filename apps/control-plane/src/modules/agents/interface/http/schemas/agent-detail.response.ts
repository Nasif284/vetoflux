import { ApiProperty, ApiSchema } from "@nestjs/swagger";
import { type IAgentResponse, AgentResponseDoc } from "./agent.response.ts";
import { type IGrantResponse, GrantResponseDoc } from "./grant.response.ts";

export interface IAgentDetailResponse extends IAgentResponse {
  grants: IGrantResponse[];
}

@ApiSchema({ name: "AgentDetailResponse" })
export class AgentDetailResponseDoc extends AgentResponseDoc implements IAgentDetailResponse {
  @ApiProperty({ type: [GrantResponseDoc], description: "Ordered by upstream name." })
  grants!: GrantResponseDoc[];
}
