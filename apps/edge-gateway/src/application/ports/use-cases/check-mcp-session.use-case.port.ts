import type { IAuthorizedAgent } from "./authorize-agent.use-case.port.ts";

export interface ICheckMcpSessionInput {
  readonly access: IAuthorizedAgent;
  /** Null when the agent sent none. */
  readonly sessionToken: string | null;
}

export interface ICheckMcpSession {
  /** Throws VALIDATION_FAILED without a token, and NOT_FOUND for one that does not open. */
  execute(input: ICheckMcpSessionInput): void;
}

export const CHECK_MCP_SESSION = Symbol("CheckMcpSession");
