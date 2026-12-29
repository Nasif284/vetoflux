import { pino } from "pino";
import type { Bindings, ChildLoggerOptions, Logger } from "pino";
import { CENSOR, REDACT_PATHS } from "./redact-paths.ts";

export type { Logger };

export const LOG_LEVELS = ["fatal", "error", "warn", "info", "debug", "trace"] as const;
export type LogLevel = (typeof LOG_LEVELS)[number];

export interface ICreateLoggerOptions {
  service: string;
  level: string;
  extraRedactPaths?: readonly string[];
  destination?: { write(line: string): void };
}

function isLogLevel(level: string): level is LogLevel {
  return (LOG_LEVELS as readonly string[]).includes(level);
}

export function createLogger(options: ICreateLoggerOptions): Logger {
  if (!isLogLevel(options.level)) {
    throw new Error(`Unknown log level. Allowed: ${LOG_LEVELS.join(", ")}`);
  }

  const paths = [...REDACT_PATHS, ...(options.extraRedactPaths ?? [])];
  const pinoOptions = {
    level: options.level,
    base: { service: options.service },
    redact: { paths, censor: CENSOR },
  };

  const logger =
    options.destination === undefined ? pino(pinoOptions) : pino(pinoOptions, options.destination);
  return keepRedaction(logger, paths);
}

// Security: pino's child() replaces the parent's redact paths; this adds to them instead.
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
