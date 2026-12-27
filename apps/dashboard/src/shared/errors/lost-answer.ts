import type { DisplayError } from "./error-copy.ts";
import { classifyError } from "./error-kind.ts";

/** True when nobody can tell whether the server did what was asked. */
export function isLostAnswer(error: unknown): boolean {
  const classified = classifyError(error);
  return classified.kind !== "api" || classified.error.status >= 500;
}

/** For a write: a lost answer never claims failure, because the change may be saved. */
export function lostAnswerCopy(message: string): DisplayError {
  return { tone: "held", title: "We lost the answer", message };
}
