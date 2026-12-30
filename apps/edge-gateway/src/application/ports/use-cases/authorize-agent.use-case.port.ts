import type { WorkspaceConfig } from "../../../domain/entities/workspace-config.entity.ts";
import type { IAccess } from "../../../domain/services/access-rules.ts";

export interface IAuthorizeAgentInput {
  /** The key as the agent sent it; null when it sent none. */
  readonly presentedKey: string | null;
  /** The upstream name as it stands in the URL. */
  readonly upstreamName: string;
}

export interface IAuthorizedAgent extends IAccess {
  /** The config the decision was made with; the rest of the request must use the same one. */
  readonly config: WorkspaceConfig;
}

export interface IAuthorizeAgent {
  /** Throws KEY_INVALID, UPSTREAM_NOT_GRANTED or GATEWAY_UNAVAILABLE. */
  execute(input: IAuthorizeAgentInput): Promise<IAuthorizedAgent>;
}

export const AUTHORIZE_AGENT = Symbol("AuthorizeAgent");
