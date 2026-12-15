import { ApiOkResponse, ApiServiceUnavailableResponse, ApiTags } from "@nestjs/swagger";
import {
  type BeforeApplicationShutdown,
  Controller,
  Get,
  HttpStatus,
  Inject,
  Res,
} from "@nestjs/common";
import { ErrorCodes } from "@vetoflux/errors";
import { HealthErrors } from "../../../domain/errors/health.errors.ts";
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
import { LivenessStatuses } from "../../../domain/enums/liveness-status.enum.ts";
import { ReadinessStatuses } from "../../../domain/enums/readiness-status.enum.ts";
import { CheckStatuses } from "../../../domain/enums/check-status.enum.ts";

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
      reply.status(HttpStatus.SERVICE_UNAVAILABLE);
      return { status: LivenessStatuses.DRAINING };
    }
    return { status: LivenessStatuses.OK };
  }

  @Get("readyz")
  @ApiOkResponse({ type: ReadinessResponseDoc })
  @ApiErrors(ErrorCodes.DEPENDENCY_UNAVAILABLE)
  async readiness(): Promise<ReadinessResponse> {
    if (this.#draining) {
      throw HealthErrors.draining();
    }
    const result = await this.#checkReadiness.execute();
    if (!result.ready) {
      const failed = Object.entries(result.checks)
        .filter(([, status]) => status !== CheckStatuses.OK)
        .map(([name]) => name);
      throw HealthErrors.checksFailed(failed);
    }
    return { status: ReadinessStatuses.READY, checks: result.checks };
  }
}
