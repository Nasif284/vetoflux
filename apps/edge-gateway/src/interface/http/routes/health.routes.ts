import type { FastifyInstance } from "fastify";
import type { ICheckReadiness } from "../../../application/ports/use-cases/check-readiness.use-case.port.ts";
import { LivenessStatuses } from "../../../domain/enums/liveness-status.enum.ts";
import { ReadinessStatuses } from "../../../domain/enums/readiness-status.enum.ts";
import { HttpStatus } from "../http-status.ts";
import type { RequestDrain } from "../request-drain.ts";
import { traceOf } from "../request-trace.ts";

export function registerHealthRoutes(
  app: FastifyInstance,
  deps: { checkReadiness: ICheckReadiness; drain: RequestDrain },
): void {
  app.get("/healthz", (request, reply) => {
    if (!deps.drain.isDraining) {
      return reply.send({ status: LivenessStatuses.OK });
    }
    traceOf(request).outcome = LivenessStatuses.DRAINING;
    return reply.status(HttpStatus.SERVICE_UNAVAILABLE).send({ status: LivenessStatuses.DRAINING });
  });

  app.get("/readyz", async (request, reply) => {
    const { ready, checks } = await deps.checkReadiness.execute();
    if (ready && !deps.drain.isDraining) {
      return reply.send({ status: ReadinessStatuses.READY, checks });
    }
    traceOf(request).outcome = ReadinessStatuses.NOT_READY;
    return reply
      .status(HttpStatus.SERVICE_UNAVAILABLE)
      .send({ status: ReadinessStatuses.NOT_READY, checks });
  });
}
