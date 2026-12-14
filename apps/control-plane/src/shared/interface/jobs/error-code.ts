import { DomainError } from "@vetoflux/errors";

/** What a job logs about a failure: the code or class name, never the message (it may hold SQL). */
export function errorCodeOf(error: unknown): string {
  if (error instanceof DomainError) {
    return error.code;
  }
  // The class name, not `error.name`, which any library may set to any text.
  return error instanceof Error ? error.constructor.name : "unknown";
}
