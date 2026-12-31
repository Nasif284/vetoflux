import {
  ERROR_CODES,
  isDomainError,
  VetofluxError,
  type DomainError,
  type IVetofluxErrorJSON,
} from "@vetoflux/errors";
import { EdgeGatewayErrors } from "../../../domain/errors/edge-gateway.errors.ts";
import { HttpStatus } from "../http-status.ts";

export interface IErrorAnswer {
  readonly status: number;
  readonly body: { readonly error: IVetofluxErrorJSON };
}

/** The one place that turns an error into an HTTP answer; anything unknown is a 503. */
export function toErrorAnswer(error: unknown, requestId: string): IErrorAnswer {
  const { code, message, retryable } = toDomainError(error);
  const options = { requestId, ...(retryable === undefined ? {} : { retryable }) };
  return {
    status: ERROR_CODES[code].httpStatus ?? HttpStatus.SERVICE_UNAVAILABLE,
    body: { error: new VetofluxError(code, message, options).toJSON() },
  };
}

// Security: fail closed; only errors known to be the caller's fault get a 4xx answer.
function toDomainError(error: unknown): DomainError {
  if (isDomainError(error)) {
    const hasHttpStatus = ERROR_CODES[error.code].httpStatus !== null;
    return hasHttpStatus ? error : EdgeGatewayErrors.gatewayUnavailable();
  }
  if (isFastifyRequestError(error)) {
    return error.code === "FST_ERR_CTP_BODY_TOO_LARGE"
      ? EdgeGatewayErrors.payloadTooLarge()
      : EdgeGatewayErrors.requestInvalid();
  }
  return EdgeGatewayErrors.gatewayUnavailable();
}

function isFastifyRequestError(error: unknown): error is Error & { code: string } {
  if (!(error instanceof Error) || !("code" in error) || !("statusCode" in error)) {
    return false;
  }
  const { code, statusCode } = error;
  return (
    typeof code === "string" &&
    code.startsWith("FST_") &&
    typeof statusCode === "number" &&
    statusCode >= 400 &&
    statusCode < 500
  );
}
