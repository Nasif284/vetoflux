import { applyDecorators } from "@nestjs/common";
import { ApiResponse } from "@nestjs/swagger";
import { ERROR_CODES, ErrorCodes, type ErrorCode } from "@vetoflux/errors";
import { ErrorResponse } from "../schemas/error.response.ts";

/** The catalog codes that have an HTTP status (the rest are JSON-RPC only). */
export type HttpErrorCode = {
  [Code in ErrorCode]: (typeof ERROR_CODES)[Code]["httpStatus"] extends number ? Code : never;
}[ErrorCode];

/** Documents a route's error codes by HTTP status from the catalog; VF_INTERNAL is always added. */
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
