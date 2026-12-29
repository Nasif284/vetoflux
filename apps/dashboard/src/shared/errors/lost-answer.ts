import type { IDisplayError } from "./error-copy.ts";
import { classifyError } from "./error-kind.ts";

/** True when nobody can tell whether the server did what was asked. */
export function isLostAnswer(error: unknown): boolean {
  const classified = classifyError(error);
  return classified.kind !== "api" || classified.error.status >= 500;
}

const PROXY_STATUSES: readonly number[] = [502, 503, 504];

/** True when no answer of our API arrived: none at all, or an error page of a proxy before it. */
export function hasNoApiAnswer(error: unknown): boolean {
  const classified = classifyError(error);
  return (
    classified.kind === "network" ||
    (classified.kind === "api" &&
      classified.error.code === "UNKNOWN_ERROR" &&
      PROXY_STATUSES.includes(classified.error.status))
  );
}

/** For a write: a lost answer never claims failure, because the change may be saved. */
export function lostAnswerCopy(message: string): IDisplayError {
  return { tone: "held", title: "We lost the answer", message };
}
