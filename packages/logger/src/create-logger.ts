import { pino } from "pino";
import type { Logger } from "pino";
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

  const pinoOptions = {
    level: options.level,
    // pino adds `time` and `level` itself. `base` replaces its default pid/hostname fields,
    // so every line carries `service`.
    base: { service: options.service },
    redact: {
      // A new array: the built-in paths are always included, and pino gets its own copy.
      paths: [...REDACT_PATHS, ...(options.extraRedactPaths ?? [])],
      censor: CENSOR,
    },
  };

  return options.destination === undefined
    ? pino(pinoOptions)
    : pino(pinoOptions, options.destination);
}
