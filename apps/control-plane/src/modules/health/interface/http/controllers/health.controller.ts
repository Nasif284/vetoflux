import { ApiTags } from "@nestjs/swagger";
import {
  type BeforeApplicationShutdown,
  Controller,
  Get,
  HttpStatus,
  Inject,
  Res,
} from "@nestjs/common";
import { HealthErrors } from "../../../domain/errors/health.errors.ts";
import { Endpoint } from "../../../../../shared/interface/http/decorators/endpoint.decorator.ts";
import { Public } from "../../../../../shared/interface/http/decorators/public.decorator.ts";
import {
  CHECK_READINESS,
  type ICheckReadiness,
} from "../../../application/ports/use-cases/check-readiness.use-case.port.ts";
import { HealthEndpoints } from "../endpoints/health.endpoints.ts";
import type { ILivenessResponse, IReadinessResponse } from "../schemas/readiness.response.ts";
import { LivenessStatuses } from "../../../domain/enums/liveness-status.enum.ts";
import { ReadinessStatuses } from "../../../domain/enums/readiness-status.enum.ts";
import { CheckStatuses } from "../../../domain/enums/check-status.enum.ts";

interface IStatusReply {
  status(code: number): unknown;
}

@ApiTags("health")
@Public()
@Controller()
export class HealthController implements BeforeApplicationShutdown {
  readonly #checkReadiness: ICheckReadiness;
  #draining = false;

  constructor(@Inject(CHECK_READINESS) checkReadiness: ICheckReadiness) {
    this.#checkReadiness = checkReadiness;
  }

  beforeApplicationShutdown(): void {
    this.#draining = true;
  }

  @Get("healthz")
  @Endpoint(HealthEndpoints.liveness)
  liveness(@Res({ passthrough: true }) reply: IStatusReply): ILivenessResponse {
    if (this.#draining) {
      reply.status(HttpStatus.SERVICE_UNAVAILABLE);
      return { status: LivenessStatuses.DRAINING };
    }
    return { status: LivenessStatuses.OK };
  }

  @Get("readyz")
  @Endpoint(HealthEndpoints.readiness)
  async readiness(): Promise<IReadinessResponse> {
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
