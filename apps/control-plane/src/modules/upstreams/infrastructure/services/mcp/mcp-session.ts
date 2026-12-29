import type { JsonObject } from "./json-rpc-messages.ts";

/** One conversation with an MCP server; every method throws `UpstreamRequestError`. */
export interface IMcpSession {
  /** The protocol versions this transport can speak; the first one is asked for. */
  readonly protocolVersions: readonly [string, ...string[]];
  request(method: string, params: JsonObject): Promise<JsonObject>;
  notify(method: string): Promise<void>;
  /** Called with the version the server chose, before any further message. */
  useProtocolVersion(version: string): void;
  /** Tells the server that the session is over, where the transport has a way to. */
  end(): Promise<void>;
}
