import { EdgeGatewayErrors } from "../../../domain/errors/edge-gateway.errors.ts";

/** Runs a Redis command; any failure becomes GATEWAY_UNAVAILABLE. */
export async function redisAnswer<Reply>(command: () => Promise<Reply>): Promise<Reply> {
  try {
    return await command();
  } catch (error) {
    // Security: only the message is kept, because ioredis errors carry the command's arguments.
    const message = error instanceof Error ? error.message : "unknown Redis error";
    throw EdgeGatewayErrors.gatewayUnavailable(new Error(message));
  }
}
