import type { McpRequestId } from "../services/upstream-mcp.port.ts";
import type { IAuthorizedAgent } from "./authorize-agent.use-case.port.ts";

export interface ICancelCallInput {
  readonly access: IAuthorizedAgent;
  readonly sessionToken: string | null;
  readonly requestId: McpRequestId;
  readonly signal: AbortSignal;
}

export interface ICancelCall {
  execute(input: ICancelCallInput): Promise<void>;
}

export const CANCEL_CALL = Symbol("CancelCall");
