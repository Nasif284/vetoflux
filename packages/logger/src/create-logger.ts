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
    options.destination === undefined ? pino(pinoOptions) : pino(pinoOptions, options.destination);
  // pino's own child(), taken unbound on purpose: keepRedaction always calls it with an explicit
  // `this` (see callPinoChild), which is exactly what this lint rule asks to be checked.
  // eslint-disable-next-line @typescript-eslint/unbound-method
  return keepRedaction(logger, paths, logger.child);
}

// Security: pino's child(bindings, { redact }) REPLACES the parent's redact paths, so
// child({}, { redact: [] }) would log passwords and prompts in clear. This wraps `child` on
// every logger we hand out so a child's own paths are added to its parent's, never swapped in.
//
// `pinoChild` is pino's own child(), taken from the root logger before it is wrapped and handed
// down. It must not be read from `logger.child` on a child: pino makes a child with
// Object.create(parent), so a child "inherits" its parent's wrapper, and calling that would
// build every grandchild from the root, dropping the bindings and serializers added between
// (found in s4-sign-in step 25). Calling pino's child with `this` = the current logger keeps them.
type PinoChild = Logger["child"];

function keepRedaction<Levels extends string>(
  logger: Logger<Levels>,
  paths: readonly string[],
  pinoChild: PinoChild,
): Logger<Levels> {
  const child = <ChildLevels extends string = never>(
    bindings: Bindings,
    childOptions?: ChildLoggerOptions<ChildLevels>,
  ): Logger<Levels | ChildLevels> => {
    if (childOptions?.redact === undefined) {
      // No redact option: pino keeps the parent's redaction as it is.
      return keepRedaction(
        callPinoChild(pinoChild, logger, bindings, childOptions),
        paths,
        pinoChild,
      );
    }
    const requested = childOptions.redact;
    const childPaths = [...paths, ...(Array.isArray(requested) ? requested : requested.paths)];
    const safeOptions = { ...childOptions, redact: { paths: childPaths, censor: CENSOR } };
    return keepRedaction(
      callPinoChild(pinoChild, logger, bindings, safeOptions),
      childPaths,
      pinoChild,
    );
  };

  logger.child = child;
  return logger;
}

/** pino's child() run on `parent`, so the new logger inherits from `parent` itself. */
function callPinoChild<Levels extends string, ChildLevels extends string>(
  pinoChild: PinoChild,
  parent: Logger<Levels>,
  bindings: Bindings,
  options: ChildLoggerOptions<ChildLevels> | undefined,
): Logger<Levels | ChildLevels> {
  return pinoChild.call(parent, bindings, options) as Logger<Levels | ChildLevels>;
}
