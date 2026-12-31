import { isDomainError, ErrorCodes } from "@vetoflux/errors";
import type { FastifyReply, FastifyRequest } from "fastify";
import type { McpRequestId } from "../../../application/ports/services/upstream-mcp.port.ts";
import type {
  IAuthorizeAgent,
  IAuthorizedAgent,
} from "../../../application/ports/use-cases/authorize-agent.use-case.port.ts";
import type { ICallTool } from "../../../application/ports/use-cases/call-tool.use-case.port.ts";
import type { ICancelCall } from "../../../application/ports/use-cases/cancel-call.use-case.port.ts";
import type { ICheckMcpSession } from "../../../application/ports/use-cases/check-mcp-session.use-case.port.ts";
import type { IListTools } from "../../../application/ports/use-cases/list-tools.use-case.port.ts";
import type { IOpenMcpSession } from "../../../application/ports/use-cases/open-mcp-session.use-case.port.ts";
import {
  MCP_METHOD_VALUES,
  McpMethods,
  type McpMethod,
} from "../../../domain/enums/mcp-method.enum.ts";
import { EdgeGatewayErrors } from "../../../domain/errors/edge-gateway.errors.ts";
import { ProtocolNegotiation } from "../../../domain/services/protocol-negotiation.ts";
import { SessionLabel } from "../../../domain/value-objects/session-label.value-object.ts";
import { EventStream } from "../event-stream.ts";
import { authorizeRequest } from "../hooks/authorize-agent.hook.ts";
import { HttpStatus } from "../http-status.ts";
import {
  isMcpDecision,
  toCallMessage,
  toFailureMessage,
  toInitializeResult,
  toMethodNotFoundMessage,
  toProgressMessage,
  toResultMessage,
  toToolsListResult,
} from "../presenters/mcp.presenter.ts";
import { onRequestEnd } from "../request-end.ts";
import { traceOf } from "../request-trace.ts";
import {
  MCP_PARAMS_SCHEMAS,
  type ICancelledParams,
  type IInitializeParams,
  type IMcpMessage,
  type IToolsCallParams,
  type IToolsListParams,
} from "../schemas/mcp.request.ts";

const NOTIFICATION_PREFIX = "notifications/";
const SESSION_HEADER = "mcp-session-id";

export interface IMcpUseCases {
  readonly authorizeAgent: IAuthorizeAgent;
  readonly openMcpSession: IOpenMcpSession;
  readonly checkMcpSession: ICheckMcpSession;
  readonly listTools: IListTools;
  readonly callTool: ICallTool;
  readonly cancelCall: ICancelCall;
}

interface IExchange {
  readonly request: FastifyRequest;
  readonly reply: FastifyReply;
  readonly stream: EventStream;
  readonly access: IAuthorizedAgent;
  readonly recheckAccess: () => Promise<IAuthorizedAgent>;
  readonly sessionToken: string | null;
  /** Aborts when the agent disconnects before its answer is complete. */
  readonly signal: AbortSignal;
}

/** Answers one JSON-RPC message from an authorized agent. */
export function createMcpMessageHandler(
  useCases: IMcpUseCases,
): (request: FastifyRequest, reply: FastifyReply) => Promise<unknown> {
  return async (request, reply) => {
    const message = request.body as IMcpMessage;
    const isNotification = message.method.startsWith(NOTIFICATION_PREFIX);
    if (isNotification !== (message.id === undefined)) {
      throw EdgeGatewayErrors.requestInvalid();
    }
    const method = MCP_METHOD_VALUES.find((known) => known === message.method);
    if (method === undefined) {
      return answerUnknownMethod(request, reply, message.id);
    }
    checkParams(request, method, message);
    checkProtocolVersion(request, method);
    const trace = traceOf(request);
    trace.mcpMethod = method;
    const exchange = openExchange(useCases.authorizeAgent, request, reply);
    try {
      await runMethod(useCases, method, message, exchange);
    } catch (error) {
      answerFailure(error, message.id, exchange);
    }
    return reply;
  };
}

function answerUnknownMethod(
  request: FastifyRequest,
  reply: FastifyReply,
  id: McpRequestId | undefined,
): unknown {
  if (id === undefined) {
    return reply.status(HttpStatus.ACCEPTED).send();
  }
  traceOf(request).outcome = "method_not_found";
  return reply.status(HttpStatus.OK).send(toMethodNotFoundMessage(id));
}

function checkParams(request: FastifyRequest, method: McpMethod, { params }: IMcpMessage): void {
  if (!request.validateInput(params ?? {}, MCP_PARAMS_SCHEMAS[method])) {
    throw EdgeGatewayErrors.requestInvalid();
  }
}

function checkProtocolVersion(request: FastifyRequest, method: McpMethod): void {
  const version = headerOf(request, "mcp-protocol-version");
  // The version is agreed on by initialize itself, so its header says nothing yet.
  if (method === McpMethods.INITIALIZE || version === null) {
    return;
  }
  if (ProtocolNegotiation.supported(version) === null) {
    throw EdgeGatewayErrors.requestInvalid();
  }
}

function openExchange(
  authorizeAgent: IAuthorizeAgent,
  request: FastifyRequest,
  reply: FastifyReply,
): IExchange {
  const { access, answerCompleted } = traceOf(request);
  if (access === null) {
    throw EdgeGatewayErrors.gatewayUnavailable(new Error("The access check did not run"));
  }
  const abort = new AbortController();
  onRequestEnd(reply, (wasAnswered) => {
    if (!wasAnswered) {
      abort.abort();
    }
  });
  return {
    request,
    reply,
    stream: new EventStream(reply, answerCompleted),
    access,
    recheckAccess: () => authorizeRequest(authorizeAgent, request),
    sessionToken: headerOf(request, SESSION_HEADER),
    signal: abort.signal,
  };
}

async function runMethod(
  useCases: IMcpUseCases,
  method: McpMethod,
  message: IMcpMessage,
  exchange: IExchange,
): Promise<void> {
  const { reply, access, sessionToken, signal } = exchange;
  // Checked against the method's schema above; a notification has no id and gets no message.
  const params: unknown = message.params ?? {};
  const id = message.id ?? 0;
  switch (method) {
    case McpMethods.INITIALIZE: {
      const { protocolVersion } = params as IInitializeParams;
      const opened = await useCases.openMcpSession.execute({ access, protocolVersion, signal });
      void reply
        .header(SESSION_HEADER, opened.sessionToken)
        .send(toResultMessage(id, toInitializeResult(opened.protocolVersion)));
      break;
    }
    case McpMethods.INITIALIZED:
      useCases.checkMcpSession.execute({ access, sessionToken });
      void reply.status(HttpStatus.ACCEPTED).send();
      break;
    case McpMethods.CANCELLED: {
      const { requestId } = params as ICancelledParams;
      await useCases.cancelCall.execute({ access, sessionToken, requestId });
      void reply.status(HttpStatus.ACCEPTED).send();
      break;
    }
    case McpMethods.PING:
      useCases.checkMcpSession.execute({ access, sessionToken });
      void reply.send(toResultMessage(id, {}));
      break;
    case McpMethods.TOOLS_LIST: {
      const { cursor = null } = params as IToolsListParams;
      const page = await useCases.listTools.execute({ access, sessionToken, cursor, signal });
      void reply.send(toResultMessage(id, toToolsListResult(page)));
      break;
    }
    case McpMethods.TOOLS_CALL:
      await runToolsCall(useCases.callTool, id, params as IToolsCallParams, exchange);
      break;
  }
}

async function runToolsCall(
  callTool: ICallTool,
  id: McpRequestId,
  params: IToolsCallParams,
  { request, reply, stream, access, recheckAccess, sessionToken, signal }: IExchange,
): Promise<void> {
  const trace = traceOf(request);
  trace.toolId = access.upstream.tool(params.name)?.id ?? null;
  const label = headerOf(request, "x-vetoflux-session");
  const progressToken = params._meta?.progressToken ?? null;
  const answer = await callTool.execute({
    requestId: request.id,
    access,
    recheckAccess,
    sessionToken,
    call: { requestId: id, name: params.name, arguments: params.arguments ?? null, progressToken },
    sessionLabel: label === null ? null : SessionLabel.create(label).value,
    listener: {
      streamStarted: () => {
        stream.start();
      },
      progressed: (progress) => {
        if (progressToken !== null) {
          stream.writeOptional(toProgressMessage(progressToken, progress));
        }
      },
    },
    signal,
  });
  if (answer.kind === "error") {
    trace.outcome = "upstream_error";
  }
  if (stream.hasStarted) {
    stream.end(toCallMessage(id, answer));
  } else {
    void reply.send(toCallMessage(id, answer));
  }
}

function answerFailure(
  error: unknown,
  id: McpRequestId | undefined,
  { request, reply, stream }: IExchange,
): void {
  // Before the answer has started, every other error is a plain HTTP error.
  if (!stream.hasStarted && !isMcpDecision(error)) {
    throw error;
  }
  const trace = traceOf(request);
  trace.outcome = isDomainError(error) ? error.code : ErrorCodes.GATEWAY_UNAVAILABLE;
  trace.failure = error;
  if (id === undefined) {
    void reply.status(HttpStatus.ACCEPTED).send();
  } else if (stream.hasStarted) {
    stream.end(toFailureMessage(id, error, request.id));
  } else {
    void reply.status(HttpStatus.OK).send(toFailureMessage(id, error, request.id));
  }
}

function headerOf(request: FastifyRequest, name: string): string | null {
  const value = request.headers[name];
  return typeof value === "string" ? value : null;
}
