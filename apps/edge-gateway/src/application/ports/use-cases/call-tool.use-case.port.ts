import type {
  ICallListener,
  IUpstreamCall,
  UpstreamAnswer,
} from "../services/upstream-mcp.port.ts";
import type { IAuthorizedAgent } from "./authorize-agent.use-case.port.ts";

export interface ICallToolInput {
  /** The gateway's own id of this request, a UUID; `call` holds the agent's. */
  readonly requestId: string;
  readonly access: IAuthorizedAgent;
  /** Checks the key and the config again; rejects as `IAuthorizeAgent` does. */
  readonly recheckAccess: () => Promise<IAuthorizedAgent>;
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
