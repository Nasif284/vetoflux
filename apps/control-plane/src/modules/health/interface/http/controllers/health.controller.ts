import { ApiOkResponse, ApiServiceUnavailableResponse, ApiTags } from "@nestjs/swagger";
import { type BeforeApplicationShutdown, Controller, Get, Inject, Res } from "@nestjs/common";
import { DomainError } from "@vetoflux/errors";
import { ApiErrors } from "../../../../../shared/interface/http/decorators/api-errors.decorator.ts";
import { Public } from "../../../../../shared/interface/http/decorators/public.decorator.ts";
import {
  CHECK_READINESS,
  type CheckReadiness,
} from "../../../application/ports/use-cases/check-readiness.use-case.port.ts";
import {
  type LivenessResponse,
  LivenessResponseDoc,
  type ReadinessResponse,
  ReadinessResponseDoc,
} from "../schemas/readiness.response.ts";

// Structural type, so the controller does not depend on Fastify directly.
interface StatusReply {
  status(code: number): unknown;
}

/** `/healthz` and `/readyz`, outside `/api/v1` (F9). Both report 503 once shutdown starts. */
@ApiTags("health")
@Public()
@Controller()
export class HealthController implements BeforeApplicationShutdown {
  readonly #checkReadiness: CheckReadiness;
  #draining = false;

  constructor(@Inject(CHECK_READINESS) checkReadiness: CheckReadiness) {
    this.#checkReadiness = checkReadiness;
  }

  // Readiness turns 503 at once so traffic stops while requests in flight finish (spec §4.12).
  beforeApplicationShutdown(): void {
    this.#draining = true;
  }

  @Get("healthz")
  @ApiOkResponse({ type: LivenessResponseDoc })
  @ApiServiceUnavailableResponse({ type: LivenessResponseDoc, description: "Shutting down." })
  @ApiErrors()
  liveness(@Res({ passthrough: true }) reply: StatusReply): LivenessResponse {
    if (this.#draining) {
      reply.status(503);
      return { status: "draining" };
    }
    return { status: "ok" };
  }

  @Get("readyz")
  @ApiOkResponse({ type: ReadinessResponseDoc })
  @ApiErrors("VF_DEPENDENCY_UNAVAILABLE")
  async readiness(): Promise<ReadinessResponse> {
    if (this.#draining) {
      throw new DomainError("VF_DEPENDENCY_UNAVAILABLE", "Not ready");
    }
    const result = await this.#checkReadiness.execute();
    if (!result.ready) {
      // Security: check names only; the probe's error text may hold hosts or login names.
      const details = Object.entries(result.checks)
        .filter(([, status]) => status !== "ok")
        .map(([name]) => ({ field: name, rule: "unavailable" }));
      throw new DomainError("VF_DEPENDENCY_UNAVAILABLE", "Not ready", { details });
    }
    return { status: "ready", checks: result.checks };
  }
}
