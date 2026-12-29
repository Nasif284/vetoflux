export interface IConfigProblem {
  readonly variable: string;
  readonly rule: string;
}

export class ConfigError extends Error {
  override readonly name = "ConfigError";
  readonly problems: readonly IConfigProblem[];

  constructor(problems: readonly IConfigProblem[]) {
    const lines = problems.map((problem) => `  ${problem.variable}: ${problem.rule}`);
    super(`Invalid configuration:\n${lines.join("\n")}`);
    this.problems = Object.freeze([...problems]);
  }
}
