import { parseStrictJson } from "@vetoflux/mcp-transport";
import type { FastifyRequest } from "fastify";
import { EdgeGatewayErrors } from "../../../domain/errors/edge-gateway.errors.ts";
import { containsText } from "../../../domain/services/text-search.ts";
import { bearerTokenOf } from "../bearer-token.ts";

/** Refuses bad UTF-8, bad JSON, duplicate keys, too many values, and a body with the agent's key. */
export function parseMcpBody(request: FastifyRequest, body: Buffer): unknown {
  const value = parseBody(body);
  const key = bearerTokenOf(request.headers.authorization);
  // Security: the body goes to the upstream, which must never see the key.
  if (key !== null && containsText(value, key)) {
    throw EdgeGatewayErrors.requestInvalid();
  }
  return value;
}

function parseBody(body: Buffer): unknown {
  try {
    return parseStrictJson(new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(body));
  } catch {
    throw EdgeGatewayErrors.requestInvalid();
  }
}
