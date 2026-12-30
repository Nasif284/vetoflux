import { parseStrictJson } from "@vetoflux/mcp-transport";
import type { FastifyRequest } from "fastify";
import { EdgeGatewayErrors } from "../../../domain/errors/edge-gateway.errors.ts";
import { containsText } from "../../../domain/services/text-search.ts";
import { bearerTokenOf } from "../bearer-token.ts";

// Security: parsing blocks every other request, so an agent gets far less than an upstream.
const MAX_VALUES = 10_000;

/** Refuses JSON that is bad, ambiguous or too large, and a body that holds the agent's key. */
export function parseMcpBody(request: FastifyRequest, body: Buffer): unknown {
  const value = parseBody(body);
  const key = bearerTokenOf(request.headers.authorization);
  // Security: rounded or infinite here, so the number checked would not be the number sent on.
  if (hasInexactNumber(value)) {
    throw EdgeGatewayErrors.requestInvalid();
  }
  // Security: the body goes to the upstream, which must never see the key.
  if (key !== null && containsText(value, key)) {
    throw EdgeGatewayErrors.requestInvalid();
  }
  return value;
}

function parseBody(body: Buffer): unknown {
  try {
    return parseStrictJson(
      new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(body),
      {
        maxValues: MAX_VALUES,
      },
    );
  } catch {
    throw EdgeGatewayErrors.requestInvalid();
  }
}

function hasInexactNumber(value: unknown): boolean {
  const open: unknown[] = [value];
  while (open.length > 0) {
    const next = open.pop();
    if (typeof next === "number") {
      const isRounded = Number.isInteger(next) && !Number.isSafeInteger(next);
      if (isRounded || !Number.isFinite(next)) {
        return true;
      }
    } else if (typeof next === "object" && next !== null) {
      const members: unknown[] = Object.values(next);
      open.push(...members);
    }
  }
  return false;
}
