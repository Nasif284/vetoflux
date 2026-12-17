import { DomainError } from "@vetoflux/errors";

export function errorCodeOf(error: unknown): string {
  if (error instanceof DomainError) {
    return error.code;
  }
  return error instanceof Error ? error.constructor.name : "unknown";
}
