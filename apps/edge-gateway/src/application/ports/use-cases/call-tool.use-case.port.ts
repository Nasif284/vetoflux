import type {
  ICallListener,
  IUpstreamCall,
  UpstreamAnswer,
} from "../services/upstream-mcp.port.ts";
import type { IAuthorizedAgent } from "./authorize-agent.use-case.port.ts";

export interface ICallToolInput {
  readonly access: IAuthorizedAgent;
  readonly sessionToken: string | null;
  readonly call: IUpstreamCall;
  readonly sessionLabel: string | null;
  readonly listener: ICallListener;
  readonly signal: AbortSignal;
}

export interface ICallTool {
  /** Forwards at most once, and only after an allow verdict. */
  execute(input: ICallToolInput): Promise<UpstreamAnswer>;
}

export const CALL_TOOL = Symbol("CallTool");
