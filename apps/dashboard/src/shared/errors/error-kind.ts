import { ApiError, NetworkError } from "../api-client/api-error.ts";

export type ClassifiedError =
  | { readonly kind: "network" }
  | { readonly kind: "api"; readonly error: ApiError }
  | { readonly kind: "unexpected" };

/**
 * Classifies any thrown value into network failure, typed API error, or unexpected client/shape error.
 * Never treats non-NetworkError exceptions as network errors.
 */
export function classifyError(error: unknown): ClassifiedError {
  if (error instanceof NetworkError) {
    return { kind: "network" };
  }
  if (error instanceof ApiError) {
    return { kind: "api", error };
  }
  return { kind: "unexpected" };
}
