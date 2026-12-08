import { type Type, ValidationPipe, type ValidationError } from "@nestjs/common";
import { DomainError, type ErrorDetail } from "@vetoflux/errors";

const MAX_DETAILS = 20;

/**
 * Validates a request DTO and refuses anything not declared. `expectedType` names the DTO
 * class: without emitDecoratorMetadata Nest cannot see it, and the pipe would let the raw value
 * through. Routes use `@ValidBody(Dto)` / `@ValidQuery(Dto)`, which pass it.
 */
export function createValidationPipe(options: { expectedType?: Type } = {}): ValidationPipe {
  return new ValidationPipe({
    expectedType: options.expectedType,
    // Security: undeclared fields are refused, not silently dropped, so a client sending
    // `isAdmin` or `workspaceId` finds out at once instead of us ever reading it by mistake.
    whitelist: true,
    forbidNonWhitelisted: true,
    forbidUnknownValues: true,
    transform: true,
    // Security: no implicit conversion. "42" stays a string and fails an @IsInt check.
    transformOptions: { enableImplicitConversion: false },
    stopAtFirstError: false,
    // Security: the submitted value is never copied into the error, so a password or token in
    // a bad request cannot reach a response or a log.
    validationError: { target: false, value: false },
    exceptionFactory: (errors) =>
      new DomainError("VF_VALIDATION_FAILED", "Request validation failed", {
        // Security: a body of many unknown keys would otherwise produce a response several
        // times its own size.
        details: toErrorDetails(errors).slice(0, MAX_DETAILS),
      }),
  });
}

// class-validator returns a tree (nested objects and array items are children); the API
// returns one flat entry per failed rule with a dotted path such as "items.0.name".
function toErrorDetails(errors: readonly ValidationError[], parentPath = ""): ErrorDetail[] {
  return errors.flatMap((error) => {
    const field = parentPath === "" ? error.property : `${parentPath}.${error.property}`;
    const own = Object.keys(error.constraints ?? {}).map((rule) => ({ field, rule }));
    return [...own, ...toErrorDetails(error.children ?? [], field)];
  });
}
