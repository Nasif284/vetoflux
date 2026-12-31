import type { IVerdictClient } from "../../../application/ports/services/verdict-client.port.ts";
import { EdgeGatewayErrors } from "../../../domain/errors/edge-gateway.errors.ts";

class NoPolicyEngineError extends Error {
  override readonly name = "NoPolicyEngineError";
}

/** Security: stands in until the policy engine is connected, and refuses every call. */
export class UnavailableVerdictClient implements IVerdictClient {
  evaluate(): Promise<never> {
    return Promise.reject(EdgeGatewayErrors.gatewayUnavailable(new NoPolicyEngineError()));
  }
}
