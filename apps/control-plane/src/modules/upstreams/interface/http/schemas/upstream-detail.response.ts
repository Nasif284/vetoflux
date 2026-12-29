import { ApiProperty, ApiSchema } from "@nestjs/swagger";
import { type IUpstreamResponse, UpstreamResponseDoc } from "./upstream.response.ts";

export interface IGrantedAgentResponse {
  agentId: string;
  agentName: string;
}

export interface IUpstreamDetailResponse extends IUpstreamResponse {
  grantedAgents: IGrantedAgentResponse[];
}

@ApiSchema({ name: "GrantedAgentResponse" })
export class GrantedAgentResponseDoc implements IGrantedAgentResponse {
  @ApiProperty({ type: String, pattern: "^agt_[0-9a-f-]{36}$" })
  agentId!: string;

  @ApiProperty({ type: String })
  agentName!: string;
}

@ApiSchema({ name: "UpstreamDetailResponse" })
export class UpstreamDetailResponseDoc
  extends UpstreamResponseDoc
  implements IUpstreamDetailResponse
{
  @ApiProperty({
    type: [GrantedAgentResponseDoc],
    description: "Agents that are not archived and have a grant to this upstream.",
  })
  grantedAgents!: GrantedAgentResponseDoc[];
}
