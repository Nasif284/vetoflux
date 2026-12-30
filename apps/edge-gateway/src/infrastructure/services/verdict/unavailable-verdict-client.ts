import type { IVerdictClient } from "../../../application/ports/services/verdict-client.port.ts";
import { EdgeGatewayErrors } from "../../../domain/errors/edge-gateway.errors.ts";

/** Security: stands in until the policy engine is connected, and refuses every call. */
export class UnavailableVerdictClient implements IVerdictClient {
  evaluate(): Promise<never> {
    return Promise.reject(
      EdgeGatewayErrors.gatewayUnavailable(new Error("No policy engine is connected")),
    );
  }
}
