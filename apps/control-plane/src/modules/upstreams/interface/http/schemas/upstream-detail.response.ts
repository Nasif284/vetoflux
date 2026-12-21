import { ApiProperty, ApiSchema } from "@nestjs/swagger";
import { type UpstreamResponse, UpstreamResponseDoc } from "./upstream.response.ts";

export interface GrantedAgentResponse {
  agentId: string;
  agentName: string;
}

export interface UpstreamDetailResponse extends UpstreamResponse {
  grantedAgents: GrantedAgentResponse[];
}

@ApiSchema({ name: "GrantedAgentResponse" })
export class GrantedAgentResponseDoc implements GrantedAgentResponse {
  @ApiProperty({ type: String, pattern: "^agt_[0-9a-f-]{36}$" })
  agentId!: string;

  @ApiProperty({ type: String })
  agentName!: string;
}

@ApiSchema({ name: "UpstreamDetailResponse" })
export class UpstreamDetailResponseDoc
  extends UpstreamResponseDoc
  implements UpstreamDetailResponse
{
  @ApiProperty({
    type: [GrantedAgentResponseDoc],
    description: "Agents that are not archived and have a grant to this upstream.",
  })
  grantedAgents!: GrantedAgentResponseDoc[];
}
