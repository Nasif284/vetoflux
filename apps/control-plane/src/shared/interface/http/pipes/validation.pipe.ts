import { type Type, ValidationPipe, type ValidationError } from "@nestjs/common";
import type { IErrorDetail } from "@vetoflux/errors";
import { SharedErrors } from "../../../domain/errors/shared.errors.ts";

const MAX_DETAILS = 20;

export function createValidationPipe(options: { expectedType?: Type } = {}): ValidationPipe {
  return new ValidationPipe({
    expectedType: options.expectedType,
    whitelist: true,
    forbidNonWhitelisted: true,
    forbidUnknownValues: true,
    transform: true,
    transformOptions: { enableImplicitConversion: false },
    stopAtFirstError: false,
    validationError: { target: false, value: false },
    exceptionFactory: (errors) =>
      SharedErrors.requestValidationFailed(toErrorDetails(errors).slice(0, MAX_DETAILS)),
  });
}

function toErrorDetails(errors: readonly ValidationError[], parentPath = ""): IErrorDetail[] {
  return errors.flatMap((error) => {
    const field = parentPath === "" ? error.property : `${parentPath}.${error.property}`;
    const own = Object.keys(error.constraints ?? {}).map((rule) => ({ field, rule }));
    return [...own, ...toErrorDetails(error.children ?? [], field)];
  });
}
