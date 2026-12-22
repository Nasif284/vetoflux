import { ApiError, NetworkError } from "../api-client/api-error.ts";

export type ClassifiedError =
  | { readonly kind: "network" }
  | { readonly kind: "api"; readonly error: ApiError }
  | { readonly kind: "unexpected" };

export function classifyError(error: unknown): ClassifiedError {
  if (error instanceof NetworkError) {
    return { kind: "network" };
  }
  if (error instanceof ApiError) {
    return { kind: "api", error };
  }
  return { kind: "unexpected" };
}
