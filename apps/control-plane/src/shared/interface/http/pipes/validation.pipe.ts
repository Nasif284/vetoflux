import { type Type, ValidationPipe, type ValidationError } from "@nestjs/common";
import { DomainError, type ErrorDetail } from "@vetoflux/errors";

const MAX_DETAILS = 20;

/** Validates a DTO and refuses undeclared fields; `expectedType` names it (no type metadata). */
export function createValidationPipe(options: { expectedType?: Type } = {}): ValidationPipe {
  return new ValidationPipe({
    expectedType: options.expectedType,
    // Security: undeclared fields are refused, not dropped, so a stray `isAdmin` is never read.
    whitelist: true,
    forbidNonWhitelisted: true,
    forbidUnknownValues: true,
    transform: true,
    // Security: no implicit conversion. "42" stays a string and fails an @IsInt check.
    transformOptions: { enableImplicitConversion: false },
    stopAtFirstError: false,
    // Security: the submitted value never enters the error, so secrets cannot reach a response.
    validationError: { target: false, value: false },
    exceptionFactory: (errors) =>
      new DomainError("VF_VALIDATION_FAILED", "Request validation failed", {
        // Security: caps the response, so many unknown keys cannot make it larger than the request.
        details: toErrorDetails(errors).slice(0, MAX_DETAILS),
      }),
  });
}

// Flattens class-validator's tree into one entry per failed rule with a dotted path.
function toErrorDetails(errors: readonly ValidationError[], parentPath = ""): ErrorDetail[] {
  return errors.flatMap((error) => {
    const field = parentPath === "" ? error.property : `${parentPath}.${error.property}`;
    const own = Object.keys(error.constraints ?? {}).map((rule) => ({ field, rule }));
    return [...own, ...toErrorDetails(error.children ?? [], field)];
  });
}
