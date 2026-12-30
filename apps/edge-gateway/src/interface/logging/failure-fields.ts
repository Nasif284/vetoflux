import { isDomainError } from "@vetoflux/errors";

export interface IFailureFields {
  readonly reason: string;
  /** Only for an unexpected error: where it was thrown, without its message. */
  readonly stack?: string;
}

/** What may be logged about an error. */
export function failureFields(error: unknown): IFailureFields {
  if (isDomainError(error)) {
    return { reason: innermostCause(error)?.message ?? error.code };
  }
  if (!(error instanceof Error)) {
    return { reason: `unexpected ${typeof error}` };
  }
  // Security: the message of an unknown error may quote input, a key or a Redis command.
  return { reason: `unexpected ${error.name}`, stack: framesOf(error) };
}

function innermostCause(error: Error): Error | null {
  const seen = new Set<Error>();
  let innermost: Error | null = null;
  let { cause } = error;
  while (cause instanceof Error && !seen.has(cause)) {
    seen.add(cause);
    innermost = cause;
    cause = cause.cause;
  }
  return innermost;
}

function framesOf({ stack = "", message }: Error): string {
  const start = stack.indexOf(message);
  // Security: a message changed after the throw is not in the stack, which still holds the old one.
  if (start === -1) {
    return "";
  }
  const frames = stack.slice(start + message.length).split("\n");
  return frames.filter((line) => /^\s+at /.test(line)).join("\n");
}
