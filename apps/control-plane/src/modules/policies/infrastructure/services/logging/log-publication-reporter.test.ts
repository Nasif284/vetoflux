import { ErrorCodes } from "@vetoflux/errors";
import { createLogger } from "@vetoflux/logger";
import { describe, expect, it } from "vitest";
import type {
  IPublicationReport,
  IPublicationReporter,
} from "../../../application/ports/services/publication-reporter.port.ts";
import { LogPublicationReporter } from "./log-publication-reporter.ts";

const INFO = 30;
const MESSAGE = "policy publish finished";
const REPORT: IPublicationReport = {
  requestId: "req-1",
  workspaceId: "ws-1",
  versionNo: 3,
  ruleCount: 4,
  durationMs: 120,
  errorCode: null,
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
  const reporter: IPublicationReporter = new LogPublicationReporter(logger);
  return { lines, logger, reporter };
}

describe("LogPublicationReporter", () => {
  it("writes one info line with the counts of a published draft", () => {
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
      duration_ms: 120,
      result: "ok",
    });
  });

  it.each([ErrorCodes.DRAFT_NOT_VALIDATED, ErrorCodes.VERSION_CONFLICT, ErrorCodes.INTERNAL])(
    "writes %s as the result, still at info",
    (errorCode) => {
      const { lines, reporter } = aSetup();

      reporter.report({ ...REPORT, errorCode });

      expect(lines).toHaveLength(1);
      expect(lines[0]).toMatchObject({ level: INFO, result: errorCode });
    },
  );

  it("writes null when the publish ended before the draft was read", () => {
    const { lines, reporter } = aSetup();

    reporter.report({ ...REPORT, versionNo: null, ruleCount: null });

    expect(lines[0]).toMatchObject({ version_no: null, rule_count: null });
  });

  it("writes no other field, also when the report carries one", () => {
    const { lines, logger, reporter } = aSetup();
    logger.info("base");
    const withTexts = { ...REPORT, expression: "planted-expression", changeNote: "planted-note" };

    reporter.report(withTexts);

    const base = Object.keys(lines[0] ?? {});
    const added = Object.keys(lines[1] ?? {}).filter((name) => !base.includes(name));
    expect(added.sort()).toEqual([
      "duration_ms",
      "request_id",
      "result",
      "rule_count",
      "version_no",
      "workspace_id",
    ]);
    expect(JSON.stringify(lines)).not.toContain("planted");
  });
});
