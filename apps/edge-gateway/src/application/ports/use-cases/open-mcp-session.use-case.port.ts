import type { ProtocolVersion } from "../../../domain/enums/protocol-version.enum.ts";
import type { IAuthorizedAgent } from "./authorize-agent.use-case.port.ts";

export interface IOpenMcpSessionInput {
  readonly access: IAuthorizedAgent;
  /** The version the agent asked for; any text. */
  readonly protocolVersion: string;
  readonly signal: AbortSignal;
}

export interface IOpenedMcpSession {
  readonly sessionToken: string;
  readonly protocolVersion: ProtocolVersion;
}

export interface IOpenMcpSession {
  execute(input: IOpenMcpSessionInput): Promise<IOpenedMcpSession>;
}

export const OPEN_MCP_SESSION = Symbol("OpenMcpSession");
