export interface ConfigProblem {
  /** The environment variable name, for example "PORT". */
  readonly variable: string;
  /** The rule it broke, for example "must be a whole number". Never the value itself. */
  readonly rule: string;
}

/**
 * Thrown when the configuration is not valid. The service must not start.
 * The message lists variable names and rules only: values can be secrets, so they
 * never appear in the message, the stack or `problems`.
 */
export class ConfigError extends Error {
  override readonly name = "ConfigError";
  readonly problems: readonly ConfigProblem[];

  constructor(problems: readonly ConfigProblem[]) {
    const lines = problems.map((problem) => `  ${problem.variable}: ${problem.rule}`);
    super(`Invalid configuration:\n${lines.join("\n")}`);
    this.problems = Object.freeze([...problems]);
  }
}
