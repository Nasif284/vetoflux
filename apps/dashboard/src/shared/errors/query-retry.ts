import { ApiError } from "../api-client/api-error.ts";

const MAX_RETRIES = 1;

/** For a query's `retry`: one retry, but none for a 4xx answer, which would only repeat. */
export function retryUnlessClientError(failureCount: number, error: unknown): boolean {
  const isClientError = error instanceof ApiError && error.status >= 400 && error.status < 500;
  return !isClientError && failureCount < MAX_RETRIES;
}
