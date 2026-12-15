import { HttpException, HttpStatus, NotFoundException } from "@nestjs/common";
import {
  ERROR_CODES,
  ErrorCodes,
  isDomainError,
  isVetofluxError,
  type ErrorCode,
  type ErrorDetail,
} from "@vetoflux/errors";
import type { ApiErrorResponse } from "../responses/api-response.ts";

export interface ErrorResponse {
  status: number;
  body: ApiErrorResponse;
  /** True when the error is a bug or an unknown failure: log it with its stack. */
  unexpected: boolean;
}

interface KnownError {
  code: ErrorCode;
  message: string;
  ruleId: string | null;
  retryable: boolean | undefined;
  details: readonly ErrorDetail[] | undefined;
}

// Security: allow-listed Fastify codes get our fixed messages; any other `statusCode` is ignored.
const FASTIFY_PARSER_ERRORS: Readonly<Record<string, { code: ErrorCode; message: string }>> = {
  FST_ERR_CTP_BODY_TOO_LARGE: {
    code: ErrorCodes.PAYLOAD_TOO_LARGE,
    message: "Request body is too large",
  },
  FST_ERR_CTP_INVALID_JSON_BODY: {
    code: ErrorCodes.VALIDATION_FAILED,
    message: "Body is not valid JSON",
  },
  FST_ERR_CTP_EMPTY_JSON_BODY: { code: ErrorCodes.VALIDATION_FAILED, message: "Body is empty" },
  FST_ERR_CTP_INVALID_CONTENT_LENGTH: {
    code: ErrorCodes.VALIDATION_FAILED,
    message: "Body length does not match Content-Length",
  },
  FST_ERR_CTP_INVALID_MEDIA_TYPE: {
    code: ErrorCodes.VALIDATION_FAILED,
    message: "Only application/json bodies are accepted",
  },
  FST_ERR_BAD_URL: { code: ErrorCodes.VALIDATION_FAILED, message: "Malformed URL" },
  // Path parameters are IDs; one this long names nothing that exists.
  FST_ERR_MAX_PARAM_LENGTH: { code: ErrorCodes.NOT_FOUND, message: "Not found" },
};

/** The single mapping from any thrown value to an HTTP status and the api.md error body. */
export function toErrorResponse(error: unknown, requestId: string): ErrorResponse {
  const known = toKnownError(error);
  const status = known === undefined ? null : ERROR_CODES[known.code].httpStatus;
  // Security: a code with no HTTP status is a bug here, so it becomes a 500, never a guess.
  if (known === undefined || status === null) {
    return {
      status: HttpStatus.INTERNAL_SERVER_ERROR,
      body: internalErrorBody(requestId),
      unexpected: true,
    };
  }

  const body: ApiErrorResponse = {
    statusCode: status,
    message: known.message,
    error: {
      code: known.code,
      ruleId: known.ruleId,
      // The current request's ID, so it always matches the x-request-id header.
      requestId,
      retryable: known.retryable ?? ERROR_CODES[known.code].retryable ?? false,
    },
  };
  if (known.details !== undefined) {
    body.error.details = known.details.map(({ field, rule }) => ({ field, rule }));
  }
  return { status, body, unexpected: false };
}

function toKnownError(error: unknown): KnownError | undefined {
  if (isDomainError(error)) {
    return {
      code: error.code,
      message: error.message,
      ruleId: null,
      retryable: undefined,
      details: error.details,
    };
  }
  if (isVetofluxError(error)) {
    return {
      code: error.code,
      message: error.message,
      ruleId: error.ruleId,
      retryable: error.retryable,
      details: error.details,
    };
  }
  // Nest raises this for an unknown route. Its message echoes the URL, so it is not used.
  if (error instanceof NotFoundException) {
    return fixed(ErrorCodes.NOT_FOUND, "Not found");
  }
  // Nest wraps Fastify's 4xx errors with the original as `cause`; only allow-listed codes count.
  const source = error instanceof HttpException ? error.cause : error;
  const parserError = source instanceof Error ? fastifyParserError(source) : undefined;
  if (parserError !== undefined) {
    return fixed(parserError.code, parserError.message);
  }
  // A client that drops mid-request is wrapped as a 400; a bare ECONNRESET stays a 500.
  if (error instanceof HttpException && isAbortedRequest(error.cause)) {
    return fixed(ErrorCodes.VALIDATION_FAILED, "Request was aborted");
  }
  return undefined;
}

function isAbortedRequest(cause: unknown): boolean {
  return (
    cause instanceof Error &&
    cause.message === "aborted" &&
    Reflect.get(cause, "code") === "ECONNRESET"
  );
}

function fastifyParserError(error: Error): { code: ErrorCode; message: string } | undefined {
  const code: unknown = "code" in error ? error.code : undefined;
  if (typeof code !== "string" || !Object.hasOwn(FASTIFY_PARSER_ERRORS, code)) {
    return undefined;
  }
  return FASTIFY_PARSER_ERRORS[code];
}

function fixed(code: ErrorCode, message: string): KnownError {
  return { code, message, ruleId: null, retryable: undefined, details: undefined };
}

function internalErrorBody(requestId: string): ApiErrorResponse {
  return {
    statusCode: HttpStatus.INTERNAL_SERVER_ERROR,
    message: "Internal error",
    error: { code: ErrorCodes.INTERNAL, ruleId: null, requestId, retryable: false },
  };
}
