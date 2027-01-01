import { ErrorCodes } from "@vetoflux/errors";
import { createLogger } from "@vetoflux/logger";
import { describe, expect, it } from "vitest";
import type { IValidationReport } from "../../../application/ports/services/validation-reporter.port.ts";
import { PolicyAnswerProblems } from "../../../domain/enums/policy-answer-problem.enum.ts";
import { LogValidationReporter } from "./log-validation-reporter.ts";

const INFO = 30;
const ERROR = 50;
const MESSAGE = "policy validation finished";
const REPORT: IValidationReport = {
  requestId: "req-1",
  workspaceId: "ws-1",
  versionNo: 3,
  ruleCount: 4,
  problemCount: 2,
  durationMs: 120,
  errorCode: null,
  answerProblem: null,
};

function aSetup() {
  const lines: Record<string, unknown>[] = [];
  const logger = createLogger({
    service: "control-plane",
    level: "trace",
    destination: {
      write: (line: string) => {
        lines.push(JSON.parse(line) as Record<string, unknown>);
      },
    },
  });
  return { lines, logger, reporter: new LogValidationReporter(logger) };
}

describe("LogValidationReporter", () => {
  it("writes one info line with the counts of a valid draft", () => {
    const { lines, reporter } = aSetup();

    reporter.report(REPORT);

    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({
      level: INFO,
      msg: MESSAGE,
      request_id: "req-1",
      workspace_id: "ws-1",
      version_no: 3,
      rule_count: 4,
      problem_count: 2,
      duration_ms: 120,
      result: "ok",
    });
    expect(lines[0]).not.toHaveProperty("answer_problem");
  });

  it.each([ErrorCodes.RULE_INVALID, ErrorCodes.RATE_LIMITED, ErrorCodes.INTERNAL])(
    "writes %s as the result, still at info",
    (errorCode) => {
      const { lines, reporter } = aSetup();

      reporter.report({ ...REPORT, errorCode });

      expect(lines).toHaveLength(1);
      expect(lines[0]).toMatchObject({ level: INFO, result: errorCode });
      expect(lines[0]).not.toHaveProperty("answer_problem");
    },
  );

  it("writes null when the validation ended before the draft was read", () => {
    const { lines, reporter } = aSetup();

    reporter.report({ ...REPORT, versionNo: null, ruleCount: null });

    expect(lines[0]).toMatchObject({ version_no: null, rule_count: null });
  });

  it("writes an untrusted answer of the policy engine at error, with its reason", () => {
    const { lines, reporter } = aSetup();

    reporter.report({
      ...REPORT,
      errorCode: ErrorCodes.DEPENDENCY_UNAVAILABLE,
      answerProblem: PolicyAnswerProblems.BUNDLE_HASH,
    });

    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({
      level: ERROR,
      msg: MESSAGE,
      result: ErrorCodes.DEPENDENCY_UNAVAILABLE,
      answer_problem: PolicyAnswerProblems.BUNDLE_HASH,
    });
  });

  it("writes no other field, also when the report carries one", () => {
    const { lines, logger, reporter } = aSetup();
    logger.info("base");
    const withRuleText = { ...REPORT, expression: "planted-expression" };

    reporter.report(withRuleText);

    const base = Object.keys(lines[0] ?? {});
    const added = Object.keys(lines[1] ?? {}).filter((name) => !base.includes(name));
    expect(added.sort()).toEqual([
      "duration_ms",
      "problem_count",
      "request_id",
      "result",
      "rule_count",
      "version_no",
      "workspace_id",
    ]);
    expect(JSON.stringify(lines)).not.toContain("planted-expression");
  });
});
