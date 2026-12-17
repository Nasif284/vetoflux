import { applyDecorators } from "@nestjs/common";
import { ApiResponse } from "@nestjs/swagger";
import { ERROR_CODES, ErrorCodes, type ErrorCode } from "@vetoflux/errors";
import { ErrorResponse } from "../responses/error.response.ts";

export type HttpErrorCode = {
  [Code in ErrorCode]: (typeof ERROR_CODES)[Code]["httpStatus"] extends number ? Code : never;
}[ErrorCode];

export function ApiErrors(...codes: readonly HttpErrorCode[]): MethodDecorator & ClassDecorator {
  const byStatus = new Map<number, HttpErrorCode[]>();
  for (const code of new Set<HttpErrorCode>([...codes, ErrorCodes.INTERNAL])) {
    const status = ERROR_CODES[code].httpStatus;
    byStatus.set(status, [...(byStatus.get(status) ?? []), code]);
  }
  return applyDecorators(
    ...[...byStatus].map(([status, statusCodes]) =>
      ApiResponse({ status, type: ErrorResponse, description: statusCodes.join(", ") }),
    ),
  );
}
