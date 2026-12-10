import { applyDecorators } from "@nestjs/common";
import { ApiResponse } from "@nestjs/swagger";
import { ERROR_CODES, type ErrorCode } from "@vetoflux/errors";
import { ErrorResponse } from "../schemas/error.response.ts";

/** The catalog codes that have an HTTP status (the rest are JSON-RPC only). */
export type HttpErrorCode = {
  [Code in ErrorCode]: (typeof ERROR_CODES)[Code]["httpStatus"] extends number ? Code : never;
}[ErrorCode];

/**
 * Documents the error codes a route can return, grouped by their HTTP status from the error
 * catalog. Every route can also fail with VF_INTERNAL, so it is always added.
 */
export function ApiErrors(...codes: readonly HttpErrorCode[]): MethodDecorator & ClassDecorator {
  const byStatus = new Map<number, HttpErrorCode[]>();
  for (const code of new Set<HttpErrorCode>([...codes, "VF_INTERNAL"])) {
    const status = ERROR_CODES[code].httpStatus;
    byStatus.set(status, [...(byStatus.get(status) ?? []), code]);
  }
  return applyDecorators(
    ...[...byStatus].map(([status, statusCodes]) =>
      ApiResponse({ status, type: ErrorResponse, description: statusCodes.join(", ") }),
    ),
  );
}
