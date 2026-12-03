import { pino } from "pino";
import type { Bindings, ChildLoggerOptions, Logger } from "pino";
import { CENSOR, REDACT_PATHS } from "./redact-paths.ts";

export type { Logger };

export const LOG_LEVELS = ["fatal", "error", "warn", "info", "debug", "trace"] as const;
export type LogLevel = (typeof LOG_LEVELS)[number];

export interface CreateLoggerOptions {
  /** Service name, written on every line. */
  service: string;
  /** One of LOG_LEVELS. Usually comes from config, so it is checked at runtime. */
  level: string;
  /** Extra paths to redact. They are added to the built-in paths and never replace them. */
  extraRedactPaths?: readonly string[];
  /** Where lines are written. Defaults to stdout. Tests pass a collector here. */
  destination?: { write(line: string): void };
}

function isLogLevel(level: string): level is LogLevel {
  return (LOG_LEVELS as readonly string[]).includes(level);
}

export function createLogger(options: CreateLoggerOptions): Logger {
  // Fail at startup on a typo such as "verbose", instead of logging at a level nobody chose.
  if (!isLogLevel(options.level)) {
    throw new Error(`Unknown log level. Allowed: ${LOG_LEVELS.join(", ")}`);
  }

  // A new array: the built-in paths are always included, and pino gets its own copy.
  const paths = [...REDACT_PATHS, ...(options.extraRedactPaths ?? [])];
  const pinoOptions = {
    level: options.level,
    // pino adds `time` and `level` itself. `base` replaces its default pid/hostname fields,
    // so every line carries `service`.
    base: { service: options.service },
    redact: { paths, censor: CENSOR },
  };

  const logger =
    options.destination === undefined
      ? pino(pinoOptions)
      : pino(pinoOptions, options.destination);
  return keepRedaction(logger, paths);
}

// Security: pino's child(bindings, { redact }) REPLACES the parent's redact paths, so
// child({}, { redact: [] }) would log passwords and prompts in clear. This wraps `child` on
// every logger we hand out so a child's own paths are added to its parent's, never swapped in.
function keepRedaction<Levels extends string>(
  logger: Logger<Levels>,
  paths: readonly string[],
): Logger<Levels> {
  const pinoChild = logger.child.bind(logger);

  const child = <ChildLevels extends string = never>(
    bindings: Bindings,
    childOptions?: ChildLoggerOptions<ChildLevels>,
  ): Logger<Levels | ChildLevels> => {
    if (childOptions?.redact === undefined) {
      // No redact option: pino keeps the parent's redaction as it is.
      return keepRedaction(pinoChild(bindings, childOptions), paths);
    }
    const requested = childOptions.redact;
    const childPaths = [...paths, ...(Array.isArray(requested) ? requested : requested.paths)];
    const safeOptions = { ...childOptions, redact: { paths: childPaths, censor: CENSOR } };
    return keepRedaction(pinoChild(bindings, safeOptions), childPaths);
  };

  logger.child = child;
  return logger;
}
