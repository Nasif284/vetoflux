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
  /** Counts more memory for the body; false when none is left, or before the access check. */
  takeBodyBytes: (bytes: number) => boolean;
  /** Called once the whole answer is in memory, with its size. */
  answerCompleted: (bytes: number) => void;
  /** Closes the connection after an error, so the rest of the body is not read. */
  closesAfterError: boolean;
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
    takeBodyBytes: () => false,
    answerCompleted: () => undefined,
    closesAfterError: false,
    mcpMethod: null,
    toolId: null,
  };
}

export function traceOf(request: FastifyRequest): IRequestTrace {
  return request.getDecorator<IRequestTrace>(REQUEST_TRACE);
}

/** Whom the limits of this process count a request for. */
export function limitOwnerOf({ config, agent }: IAuthorizedAgent) {
  return { workspaceId: config.workspaceId.value, agentId: agent.id };
}
