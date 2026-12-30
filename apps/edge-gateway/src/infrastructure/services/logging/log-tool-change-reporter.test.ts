import { createLogger } from "@vetoflux/logger";
import { describe, expect, it } from "vitest";
import type { IToolChange } from "../../../application/ports/services/tool-change-reporter.port.ts";
import { LogToolChangeReporter } from "./log-tool-change-reporter.ts";

const WARN = 40;
const CHANGE: IToolChange = {
  workspaceId: "ws-1",
  upstreamId: "up-1",
  toolId: "tool-1",
  configVersion: "7",
};

function aSetup(maxRemembered = 100) {
  const lines: Record<string, unknown>[] = [];
  const logger = createLogger({
    service: "edge-gateway",
    level: "trace",
    destination: {
      write: (line: string) => {
        lines.push(JSON.parse(line) as Record<string, unknown>);
      },
    },
  });
  return { lines, reporter: new LogToolChangeReporter({ logger, maxRemembered }) };
}

describe("LogToolChangeReporter", () => {
  it("writes one warn line that names the workspace, upstream, tool and config version", () => {
    const { lines, reporter } = aSetup();

    reporter.report(CHANGE);

    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({
      level: WARN,
      workspace_id: "ws-1",
      upstream_id: "up-1",
      tool_id: "tool-1",
      config_version: "7",
    });
  });

  it("stays silent on repeated sightings", () => {
    const { lines, reporter } = aSetup();

    reporter.report(CHANGE);
    reporter.report({ ...CHANGE });
    reporter.report(CHANGE);

    expect(lines).toHaveLength(1);
  });

  it.each([
    ["workspace", { workspaceId: "ws-2" }],
    ["upstream", { upstreamId: "up-2" }],
    ["tool", { toolId: "tool-2" }],
    ["config version", { configVersion: "8" }],
  ])("logs again for another %s", (_name, change) => {
    const { lines, reporter } = aSetup();

    reporter.report(CHANGE);
    reporter.report({ ...CHANGE, ...change });

    expect(lines).toHaveLength(2);
  });

  it("remembers only the latest changes", () => {
    const { lines, reporter } = aSetup(2);
    for (const toolId of ["a", "b", "c"]) {
      reporter.report({ ...CHANGE, toolId });
    }

    reporter.report({ ...CHANGE, toolId: "c" });
    expect(lines).toHaveLength(3);
    reporter.report({ ...CHANGE, toolId: "a" });
    expect(lines).toHaveLength(4);
  });
});
