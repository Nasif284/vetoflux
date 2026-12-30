import { randomUUID } from "node:crypto";
import { hmacSha256 } from "@vetoflux/crypto";
import type { IMcpSession } from "../../../application/ports/services/session-token.port.ts";
import type { McpRequestId } from "../../../application/ports/services/upstream-mcp.port.ts";

/**
 * The id an upstream sees for an agent's request: the same on every pod, so a cancellation finds it.
 */
export function upstreamIdOf({ idKey }: IMcpSession, requestId: McpRequestId): string {
  // Security: the agent's own id is free text no verdict sees, and could name another agent's call.
  const mac = hmacSha256(idKey, JSON.stringify(requestId));
  return `vf-${Buffer.from(mac).toString("base64url")}`;
}

/** An id for the gateway's own request; its prefix keeps it apart from every agent's. */
export function newGatewayRequestId(): string {
  return `vfg-${randomUUID()}`;
}

export function newProgressToken(): string {
  return randomUUID();
}
