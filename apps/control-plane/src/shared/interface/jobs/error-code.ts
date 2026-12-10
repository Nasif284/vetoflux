import { DomainError } from "@vetoflux/errors";

/**
 * What a background job logs about a failure: the DomainError code or the error's class name.
 * Security: never the message, which a driver may fill with SQL parameters (an address, a link).
 */
export function errorCodeOf(error: unknown): string {
  if (error instanceof DomainError) {
    return error.code;
  }
  // The class name, not `error.name`, which any library may set to any text.
  return error instanceof Error ? error.constructor.name : "unknown";
}
