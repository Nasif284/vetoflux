import type { LoggerService } from "@nestjs/common";
import type { Logger } from "@vetoflux/logger";

type PinoLevel = "fatal" | "error" | "warn" | "info" | "debug" | "trace";

// Nest's ConsoleLogger treats a single string after an error message as a stack when it looks
// like one; otherwise it is the context.
const STACK_FORMAT = /^.*\n\s+at .+/;

/**
 * Nest's LoggerService over the redacting pino logger, so Nest's own messages (startup, routing,
 * unhandled errors) go through the same redaction as ours instead of the unredacted console.
 */
export class PinoNestLogger implements LoggerService {
  readonly #logger: Logger;

  constructor(logger: Logger) {
    this.#logger = logger;
  }

  log(message: unknown, ...optionalParams: unknown[]): void {
    this.#write("info", message, optionalParams);
  }

  error(message: unknown, ...optionalParams: unknown[]): void {
    this.#write("error", message, optionalParams);
  }

  warn(message: unknown, ...optionalParams: unknown[]): void {
    this.#write("warn", message, optionalParams);
  }

  debug(message: unknown, ...optionalParams: unknown[]): void {
    this.#write("debug", message, optionalParams);
  }

  verbose(message: unknown, ...optionalParams: unknown[]): void {
    this.#write("trace", message, optionalParams);
  }

  fatal(message: unknown, ...optionalParams: unknown[]): void {
    this.#write("fatal", message, optionalParams);
  }

  #write(level: PinoLevel, message: unknown, optionalParams: unknown[]): void {
    const fields: Record<string, unknown> = {};
    const { context, stack } = readNestParams(level, optionalParams);
    if (context !== undefined) fields["context"] = context;
    if (stack !== undefined) fields["stack"] = stack;

    if (message instanceof Error) {
      this.#logger[level]({ ...fields, err: message }, message.message);
    } else if (typeof message === "object" && message !== null) {
      // Security: an object's keys stay keys, so pino's redact paths apply to them. Turning it
      // into a string first would bypass redaction.
      this.#logger[level]({ ...message, ...fields });
    } else {
      this.#logger[level](fields, String(message));
    }
  }
}

// Nest passes the context as the last string parameter, and for error() a stack before it.
// Other extra parameters are dropped: they are not needed and could carry unredacted data.
function readNestParams(
  level: PinoLevel,
  params: readonly unknown[],
): { context: string | undefined; stack: string | undefined } {
  const strings = params.filter((param): param is string => typeof param === "string");
  if (level !== "error") {
    return { context: strings.at(-1), stack: undefined };
  }
  if (strings.length >= 2) {
    return { context: strings.at(-1), stack: strings.at(-2) };
  }
  const only = strings[0];
  if (only !== undefined && STACK_FORMAT.test(only)) {
    return { context: undefined, stack: only };
  }
  return { context: only, stack: undefined };
}
