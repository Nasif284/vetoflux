import type { FastifyRequest } from "fastify";
import type { IAuthorizedAgent } from "../../application/ports/use-cases/authorize-agent.use-case.port.ts";

export const REQUEST_TRACE = "trace";

/** What the hooks and handlers of one request tell each other and the log line. */
export interface IRequestTrace {
  readonly startedAt: number;
  /** An error code, or a short word for an answer that is not an error. */
  outcome: string;
  failure: unknown;
  access: IAuthorizedAgent | null;
}

export function newRequestTrace(): IRequestTrace {
  return { startedAt: performance.now(), outcome: "ok", failure: null, access: null };
}

export function traceOf(request: FastifyRequest): IRequestTrace {
  return request.getDecorator<IRequestTrace>(REQUEST_TRACE);
}
