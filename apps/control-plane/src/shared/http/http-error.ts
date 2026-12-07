import {
  ERROR_CODES,
  VetofluxError,
  isDomainError,
  type ErrorCode,
  type VetofluxErrorJSON,
} from "@vetoflux/errors";
import type { Logger } from "@vetoflux/logger";
import { HttpException, HttpStatus } from "@nestjs/common";

/**
 * An HTTP-level refusal that has no domain meaning, such as a wrong content type (415). Domain
 * outcomes use DomainError; this is only for rules of the HTTP edge itself.
 */
export class HttpRefusal extends Error {
  override readonly name = "HttpRefusal";
  readonly status: number;
  readonly code: ErrorCode;

  constructor(status: number, code: ErrorCode, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

/** What goes back to the client: a status and the api.md error body. */
export interface ErrorResponse {
  readonly status: number;
  readonly body: VetofluxErrorJSON;
}

// Said instead of the real reason for every 500: the cause may hold internals or secrets
// (a query, a connection string). It goes to the log, never to the client.
const INTERNAL_MESSAGE = "An unexpected error occurred.";
const INVALID_REQUEST_MESSAGE = "The request is not valid.";
const UNAVAILABLE_MESSAGE = "A service this request needs is unavailable. Try again shortly.";

/**
 * Turns anything thrown while handling a request into the api.md error shape. Unknown errors
 * become 500 VF_INTERNAL_ERROR with a fixed message, and only those are logged with their cause.
 */
export function toErrorResponse(error: unknown, requestId: string, logger: Logger): ErrorResponse {
  const known = classify(error);
  if (known.status >= 500) {
    // The cause is logged for operators. The request body is never logged here, so a password
    // in it cannot reach the log.
    logger.error({ err: error, request_id: requestId }, "request failed");
    // A known 5xx code (VF_DEPENDENCY_UNAVAILABLE) is kept, so the client sees `retryable`.
    // The message is always a fixed one: the domain message may name a host or a query.
    const code = isDomainError(error) ? known.code : "VF_INTERNAL_ERROR";
    const message = code === "VF_DEPENDENCY_UNAVAILABLE" ? UNAVAILABLE_MESSAGE : INTERNAL_MESSAGE;
    return build(known.status, code, message, requestId);
  }
  return build(known.status, known.code, known.message, requestId);
}

interface Classified {
  status: number;
  code: ErrorCode;
  message: string;
}

function classify(error: unknown): Classified {
  if (isDomainError(error)) {
    return {
      status: ERROR_CODES[error.code].httpStatus ?? HttpStatus.INTERNAL_SERVER_ERROR,
      code: error.code,
      message: error.message,
    };
  }
  if (error instanceof HttpRefusal) {
    return { status: error.status, code: error.code, message: error.message };
  }
  // Nest's own exceptions: ValidationPipe's 400, an unknown route's 404, and so on. Their
  // messages can list field rules, so a fixed message is sent instead.
  if (error instanceof HttpException) {
    return fromStatus(error.getStatus());
  }
  // Fastify's errors before a route runs: body too large (413), unsupported content type
  // (415), malformed JSON (400). They carry a numeric statusCode.
  const status = fastifyStatus(error);
  if (status !== null) {
    return fromStatus(status);
  }
  return { status: HttpStatus.INTERNAL_SERVER_ERROR, code: "VF_INTERNAL_ERROR", message: "" };
}

function fromStatus(status: number): Classified {
  if (status >= 500) {
    return { status, code: "VF_INTERNAL_ERROR", message: "" };
  }
  if (status === 404) {
    return { status, code: "VF_NOT_FOUND", message: "Not found." };
  }
  return { status, code: "VF_VALIDATION_FAILED", message: INVALID_REQUEST_MESSAGE };
}

function fastifyStatus(error: unknown): number | null {
  if (
    error instanceof Error &&
    "statusCode" in error &&
    typeof error.statusCode === "number" &&
    error.statusCode >= 400 &&
    error.statusCode < 600
  ) {
    return error.statusCode;
  }
  return null;
}

function build(status: number, code: ErrorCode, message: string, requestId: string): ErrorResponse {
  return { status, body: new VetofluxError(code, message, { requestId }).toJSON() };
}
