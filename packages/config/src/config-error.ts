export interface ConfigProblem {
  readonly variable: string;
  readonly rule: string;
}

export class ConfigError extends Error {
  override readonly name = "ConfigError";
  readonly problems: readonly ConfigProblem[];

  constructor(problems: readonly ConfigProblem[]) {
    const lines = problems.map((problem) => `  ${problem.variable}: ${problem.rule}`);
    super(`Invalid configuration:\n${lines.join("\n")}`);
    this.problems = Object.freeze([...problems]);
  }
}
