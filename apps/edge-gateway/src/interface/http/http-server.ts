import { randomUUID } from "node:crypto";
import type { IncomingMessage } from "node:http";
import type { Logger } from "@vetoflux/logger";
import { fastify, type FastifyInstance, type FastifyReply, type FastifyRequest } from "fastify";
import type { IAnswerBytes } from "../../application/ports/services/answer-bytes.port.ts";
import type { IRequestLimits } from "../../application/ports/services/request-limits.port.ts";
import type { IAuthorizeAgent } from "../../application/ports/use-cases/authorize-agent.use-case.port.ts";
import type { ICallTool } from "../../application/ports/use-cases/call-tool.use-case.port.ts";
import type { ICancelCall } from "../../application/ports/use-cases/cancel-call.use-case.port.ts";
import type { ICheckMcpSession } from "../../application/ports/use-cases/check-mcp-session.use-case.port.ts";
import type { ICheckReadiness } from "../../application/ports/use-cases/check-readiness.use-case.port.ts";
import type { IListTools } from "../../application/ports/use-cases/list-tools.use-case.port.ts";
import type { IOpenMcpSession } from "../../application/ports/use-cases/open-mcp-session.use-case.port.ts";
import { McpMethods } from "../../domain/enums/mcp-method.enum.ts";
import { EdgeGatewayErrors } from "../../domain/errors/edge-gateway.errors.ts";
import { logCompletedRequest } from "../logging/completed-request.ts";
import { toErrorAnswer } from "./presenters/error-mapper.ts";
import type { RequestDrain } from "./request-drain.ts";
import { bodyTimeMs, readBody } from "./request-body.ts";
import { onRequestEnd } from "./request-end.ts";
import {
  limitOwnerOf,
  newRequestTrace,
  REQUEST_TRACE,
  traceOf,
  type IRequestTrace,
} from "./request-trace.ts";
import { registerHealthRoutes } from "./routes/health.routes.ts";
import { registerMcpRoutes } from "./routes/mcp.routes.ts";
import { parseMcpBody } from "./schemas/strict-json.parser.ts";
import { startSendDeadline, type ISendLimits } from "./send-deadline.ts";

const MAX_BODY_BYTES = 4 * 1024 * 1024;
const RECEIVE_LIMITS: IReceiveLimits = {
  headersMs: 10_000,
  requestMs: 30_000,
  checkEveryMs: 5_000,
};
const SEND_LIMITS: ISendLimits = { baseMs: 30_000, bytesPerMs: 128 * 1.024 };
const REQUEST_ID_HEADER = "x-request-id";

export interface IReceiveLimits {
  readonly headersMs: number;
  /** Headers and body together. */
  readonly requestMs: number;
  /** How often Node looks for requests that are over a limit. */
  readonly checkEveryMs: number;
}

export interface IHttpServerDeps {
  readonly authorizeAgent: IAuthorizeAgent;
  readonly checkReadiness: ICheckReadiness;
  readonly openMcpSession: IOpenMcpSession;
  readonly checkMcpSession: ICheckMcpSession;
  readonly listTools: IListTools;
  readonly callTool: ICallTool;
  readonly cancelCall: ICancelCall;
  readonly drain: RequestDrain;
  readonly requestLimits: IRequestLimits;
  readonly answerBytes: IAnswerBytes;
  readonly logger: Logger;
  readonly receiveLimits?: IReceiveLimits;
  readonly sendLimits?: ISendLimits;
}

/** Not listening yet. */
export function createHttpServer(deps: IHttpServerDeps): FastifyInstance {
  const { headersMs, requestMs, checkEveryMs } = deps.receiveLimits ?? RECEIVE_LIMITS;
  const app = fastify({
    // Security: Fastify's own request log would hold the raw URL.
    logger: false,
    genReqId: () => randomUUID(),
    requestIdHeader: false,
    bodyLimit: MAX_BODY_BYTES,
    requestTimeout: requestMs,
    // Security: Node swaps the two limits when the one for headers is larger, as its default is.
    http: { headersTimeout: headersMs, connectionsCheckingInterval: checkEveryMs },
    exposeHeadRoutes: false,
    // Security: a checked body is forwarded as it is, so checking must not change it.
    ajv: { customOptions: { coerceTypes: false, removeAdditional: false, useDefaults: false } },
    // Stops the requests that are still open when the time to drain has passed.
    forceCloseConnections: true,
    // For a URL the router cannot read: no hook runs, and the default answer repeats the path.
    frameworkErrors: (error, request, reply) => {
      const trace = newRequestTrace();
      reply.header(REQUEST_ID_HEADER, request.id);
      trace.closesAfterError = true;
      sendError(error, request, reply, trace);
      logCompletedRequest(deps.logger, request, reply, trace);
    },
  });
  // Security: the default JSON parser keeps the last of two equal keys, so it is replaced.
  app.removeAllContentTypeParsers();
  app.addContentTypeParser(
    "application/json",
    async (request: FastifyRequest, payload: IncomingMessage) =>
      parseMcpBody(request, await readRequestBody(request, payload)),
  );

  app.decorateRequest(REQUEST_TRACE, null);
  app.addHook("onRequest", (request, reply) => {
    const trace = newRequestTrace();
    request.setDecorator<IRequestTrace>(REQUEST_TRACE, trace);
    let isCutOff = false;
    trace.answerCompleted = (bytes) => {
      if (trace.access !== null) {
        onRequestEnd(reply, deps.answerBytes.hold(limitOwnerOf(trace.access), bytes));
      }
      startSendDeadline(reply, bytes, deps.sendLimits ?? SEND_LIMITS, () => {
        // Node reports an answer that is cut off after its last write as sent.
        isCutOff = true;
      });
    };
    onRequestEnd(reply, (wasAnswered) => {
      if (!wasAnswered || isCutOff) {
        // The upstream may or may not have run the call.
        const isCall = trace.mcpMethod === McpMethods.TOOLS_CALL;
        trace.outcome = isCall ? "unknown" : "client_disconnected";
      }
      logCompletedRequest(deps.logger, request, reply, trace);
    });
    reply.header(REQUEST_ID_HEADER, request.id);
    // Security: refused here, because Fastify reads the body before its not-found handler runs.
    if (hasUnknownLength(request)) {
      trace.closesAfterError = true;
      return Promise.reject(EdgeGatewayErrors.lengthRequired());
    }
    return request.is404 ? Promise.reject(EdgeGatewayErrors.routeNotFound()) : Promise.resolve();
  });
  app.addHook("onSend", (request, _reply, payload) => {
    // An event stream reports its own end.
    if (payload === null || payload === undefined || typeof payload === "string") {
      traceOf(request).answerCompleted(Buffer.byteLength(payload ?? ""));
    }
    return Promise.resolve(payload);
  });
  app.setErrorHandler((error, request, reply) => {
    sendError(error, request, reply, traceOf(request));
  });

  registerHealthRoutes(app, deps);
  registerMcpRoutes(app, deps);
  return app;
}

// Security: also refused where no body is expected, because reading tiny chunks costs much time.
function hasUnknownLength({ method, headers }: FastifyRequest): boolean {
  return (
    headers["transfer-encoding"] !== undefined ||
    (method === "POST" && headers["content-length"] === undefined)
  );
}

async function readRequestBody(request: FastifyRequest, payload: IncomingMessage): Promise<Buffer> {
  const trace = traceOf(request);
  const declaredBytes = Number(request.headers["content-length"]);
  // Security: written so that a length that is no number is refused too.
  if (!(declaredBytes <= MAX_BODY_BYTES)) {
    throw EdgeGatewayErrors.payloadTooLarge();
  }
  try {
    const maxMs = bodyTimeMs(declaredBytes);
    return await readBody(payload, { declaredBytes, maxMs, takeBytes: trace.takeBodyBytes });
  } catch (error) {
    trace.closesAfterError = true;
    throw error;
  }
}

function sendError(
  error: unknown,
  request: FastifyRequest,
  reply: FastifyReply,
  trace: IRequestTrace,
): void {
  const { status, body } = toErrorAnswer(error, request.id);
  trace.outcome = body.error.code;
  trace.failure = error;
  if (trace.closesAfterError) {
    reply.header("connection", "close");
    // Security: Node would first go on reading what has arrived, up to 2 MiB in tiny chunks.
    reply.raw.once("finish", () => {
      request.raw.destroy();
    });
  }
  void reply.status(status).send(body);
}
