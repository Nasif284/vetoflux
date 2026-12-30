import type { FastifyRequest } from "fastify";
import type { IAuthorizedAgent } from "../../application/ports/use-cases/authorize-agent.use-case.port.ts";
import type { McpMethod } from "../../domain/enums/mcp-method.enum.ts";

export const REQUEST_TRACE = "trace";

/** What the hooks and handlers of one request tell each other and the log line. */
export interface IRequestTrace {
  readonly startedAt: number;
  /** An error code, or a short word for an answer that is not an error. */
  outcome: string;
  failure: unknown;
  access: IAuthorizedAgent | null;
  /** The size of the body that was read, or null before that. */
  bodyBytes: number | null;
  /** Null until the message has passed every check. */
  mcpMethod: McpMethod | null;
  /** Null when the config does not know the called tool. */
  toolId: string | null;
}

export function newRequestTrace(): IRequestTrace {
  return {
    startedAt: performance.now(),
    outcome: "ok",
    failure: null,
    access: null,
    bodyBytes: null,
    mcpMethod: null,
    toolId: null,
  };
}

export function traceOf(request: FastifyRequest): IRequestTrace {
  return request.getDecorator<IRequestTrace>(REQUEST_TRACE);
}
